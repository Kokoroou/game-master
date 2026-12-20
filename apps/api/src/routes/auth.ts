import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { normalizeDisplayName, normalizeHandle, safeNextPath, suggestHandle } from "../account";
import { isBanned } from "../admin/bans";
import { pkceChallenge, randomToken, sha256Hex } from "../crypto";
import type { AuthMethod } from "../email-login";
import { ApiError } from "../errors";
import { PROVIDER_NAMES, type OAuthProvider, type ProviderName, type ProviderProfile, type ProviderRegistry } from "../oauth/types";
import { createSession, destroySession } from "../session";
import type { AppEnv } from "../types";

const STATE_COOKIE = "gm_oauth_state";
const VERIFIER_COOKIE = "gm_oauth_verifier";
const NEXT_COOKIE = "gm_oauth_next";
export const SIGNUP_COOKIE = "gm_signup";
const OAUTH_COOKIE_TTL_S = 600;
export const SIGNUP_TTL_MS = 30 * 60 * 1000;
const DEFAULT_NEXT = "/play";

const PROVIDER_LABEL: Record<ProviderName, string> = { google: "Google" };

function resolveProvider(registry: ProviderRegistry, env: AppEnv["Bindings"], name: string): { name: ProviderName; provider: OAuthProvider } {
  if (!(PROVIDER_NAMES as readonly string[]).includes(name)) {
    throw new ApiError(404, "not_found", "Không có nhà cung cấp này.");
  }
  const provider = registry(env)[name as ProviderName];
  if (!provider) throw new ApiError(503, "provider_not_configured", "Nhà cung cấp đăng nhập chưa được cấu hình.");
  return { name: name as ProviderName, provider };
}

/** Khi dev cục bộ, redirect_uri theo cổng Worker đang chạy (8787); production luôn theo APP_ORIGIN. */
function redirectUri(requestUrl: string, appOrigin: string, name: ProviderName): string {
  const base = appOrigin.startsWith("http://localhost") ? new URL(requestUrl).origin : appOrigin;
  return `${base}/api/auth/${name}/callback`;
}

function authCookieOptions(appOrigin: string, maxAge: number) {
  return {
    httpOnly: true,
    secure: !appOrigin.startsWith("http://localhost"),
    sameSite: "Lax" as const,
    path: "/api/auth",
    maxAge,
  };
}

function loginErrorUrl(appOrigin: string, code: string, next: string | null): string {
  const q = new URLSearchParams({ auth_error: code });
  if (next) q.set("next", next);
  return `${appOrigin}/login?${q}`;
}

const isUniqueError = (e: unknown, column: string) => e instanceof Error && e.message.includes("UNIQUE") && e.message.includes(column);

/**
 * Sau khi nhà cung cấp xác thực xong (OAuth, sau này cả email): tài khoản đã có → phiên; đang đăng nhập → liên kết thêm
 * nhà cung cấp; còn lại → hồ sơ chờ và chuyển sang bước tạo tài khoản. Không gộp tài khoản theo email.
 */
async function completeSignIn(
  c: Context<AppEnv>,
  name: ProviderName,
  profile: ProviderProfile,
  next: string | null,
): Promise<Response> {
  const db = c.env.DB;
  const origin = c.env.APP_ORIGIN;
  const now = Date.now();
  const current = c.get("auth");
  const existing = await db
    .prepare("SELECT user_id FROM game_master_oauth_accounts WHERE provider = ? AND provider_user_id = ?")
    .bind(name, profile.providerUserId)
    .first<{ user_id: string }>();

  if (existing) {
    if (current && current.id !== existing.user_id) return c.redirect(loginErrorUrl(origin, "account_already_linked", next), 302);
    await db
      .prepare("UPDATE game_master_oauth_accounts SET email = ?, email_verified = ? WHERE provider = ? AND provider_user_id = ?")
      .bind(profile.email, profile.emailVerified ? 1 : 0, name, profile.providerUserId)
      .run();
    if (await isBanned(db, existing.user_id)) return c.redirect(loginErrorUrl(origin, "account_locked", null), 302);
    if (!current) await createSession(c, existing.user_id);
    return c.redirect(`${origin}${next ?? DEFAULT_NEXT}`, 302);
  }

  if (current) {
    await db
      .prepare(
        "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(name, profile.providerUserId, current.id, profile.email, profile.emailVerified ? 1 : 0, now)
      .run();
    return c.redirect(`${origin}${next ?? "/account"}`, 302);
  }

  const token = randomToken(32);
  await db.batch([
    db.prepare("DELETE FROM game_master_pending_signups WHERE expires_at < ?").bind(now),
    db
      .prepare(
        `INSERT INTO game_master_pending_signups (id, provider, provider_user_id, email, email_verified, display_name, avatar_url, next_path, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        await sha256Hex(token),
        name,
        profile.providerUserId,
        profile.email,
        profile.emailVerified ? 1 : 0,
        profile.displayName,
        profile.avatarUrl,
        next,
        now + SIGNUP_TTL_MS,
        now,
      ),
  ]);
  setCookie(c, SIGNUP_COOKIE, token, authCookieOptions(origin, SIGNUP_TTL_MS / 1000));
  return c.redirect(`${origin}/login?step=signup`, 302);
}

interface PendingRow {
  id: string;
  provider: string;
  provider_user_id: string;
  email: string | null;
  email_verified: number;
  display_name: string;
  avatar_url: string | null;
  next_path: string | null;
  expires_at: number;
}

async function loadPending(c: Context<AppEnv>): Promise<PendingRow | null> {
  const token = getCookie(c, SIGNUP_COOKIE);
  if (!token) return null;
  const row = await c.env.DB.prepare("SELECT * FROM game_master_pending_signups WHERE id = ?").bind(await sha256Hex(token)).first<PendingRow>();
  if (!row || row.expires_at <= Date.now()) return null;
  return row;
}

function requirePending(row: PendingRow | null): PendingRow {
  if (!row) throw new ApiError(404, "no_pending_signup", "Phiên tạo tài khoản đã hết hạn. Hãy đăng nhập lại.");
  return row;
}

export function authRoutes(registry: ProviderRegistry): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  /** Các cách đăng nhập đang bật; trang /login dựng nút theo danh sách này. */
  app.get("/methods", (c) => {
    const configured = registry(c.env);
    const methods: AuthMethod[] = PROVIDER_NAMES.filter((n) => configured[n]).map((n) => ({
      id: n,
      kind: "oauth",
      label: PROVIDER_LABEL[n],
    }));
    return c.json({ methods });
  });

  app.get("/signup", async (c) => {
    const row = requirePending(await loadPending(c));
    let handle = suggestHandle(row.display_name, row.email);
    const taken = await c.env.DB.prepare("SELECT 1 AS x FROM game_master_users WHERE handle = ?").bind(handle).first();
    if (taken) handle = `${handle.slice(0, 16)}_${Math.floor(Math.random() * 900 + 100)}`;
    return c.json({
      signup: {
        provider: row.provider,
        displayName: row.display_name.slice(0, 40),
        avatarUrl: row.avatar_url,
        email: row.email,
        suggestedHandle: handle,
        expiresAt: row.expires_at,
      },
    });
  });

  /** Tạo tài khoản thật từ hồ sơ chờ: người dùng + liên kết nhà cung cấp + phiên, trong một batch. */
  app.post("/signup", async (c) => {
    const row = requirePending(await loadPending(c));
    let body: { displayName?: unknown; handle?: unknown };
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
    }
    const displayName = normalizeDisplayName(body.displayName);
    const handle = normalizeHandle(body.handle);
    const db = c.env.DB;
    if (handle && (await db.prepare("SELECT 1 AS x FROM game_master_users WHERE handle = ?").bind(handle).first())) {
      throw new ApiError(409, "handle_taken", "Handle này đã có người dùng.");
    }
    if (row.provider !== "google") throw new ApiError(400, "unsupported_provider", "Cách đăng nhập này chưa hỗ trợ tạo tài khoản.");
    const userId = crypto.randomUUID();
    const now = Date.now();
    try {
      await db.batch([
        db
          .prepare("INSERT INTO game_master_users (id, display_name, avatar_url, handle, created_at) VALUES (?, ?, ?, ?, ?)")
          .bind(userId, displayName, row.avatar_url, handle, now),
        db
          .prepare(
            "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .bind(row.provider, row.provider_user_id, userId, row.email, row.email_verified, now),
        db.prepare("DELETE FROM game_master_pending_signups WHERE id = ?").bind(row.id),
      ]);
    } catch (e) {
      if (isUniqueError(e, "game_master_users.handle")) throw new ApiError(409, "handle_taken", "Handle này đã có người dùng.");
      if (isUniqueError(e, "game_master_oauth_accounts")) {
        throw new ApiError(409, "already_registered", "Tài khoản này đã được tạo. Hãy đăng nhập lại.");
      }
      throw e;
    }
    deleteCookie(c, SIGNUP_COOKIE, { path: "/api/auth" });
    await createSession(c, userId);
    return c.json(
      {
        user: { id: userId, displayName, handle, avatarUrl: row.avatar_url, providers: [row.provider] },
        next: safeNextPath(row.next_path) ?? DEFAULT_NEXT,
      },
      201,
    );
  });

  /** Huỷ bước tạo tài khoản (không tạo gì). */
  app.delete("/signup", async (c) => {
    const token = getCookie(c, SIGNUP_COOKIE);
    if (token) await c.env.DB.prepare("DELETE FROM game_master_pending_signups WHERE id = ?").bind(await sha256Hex(token)).run();
    deleteCookie(c, SIGNUP_COOKIE, { path: "/api/auth" });
    return c.json({ ok: true });
  });

  app.get("/:provider/login", async (c) => {
    const { name, provider } = resolveProvider(registry, c.env, c.req.param("provider"));
    const state = randomToken(32);
    const verifier = randomToken(32);
    const opts = authCookieOptions(c.env.APP_ORIGIN, OAUTH_COOKIE_TTL_S);
    setCookie(c, STATE_COOKIE, state, opts);
    setCookie(c, VERIFIER_COOKIE, verifier, opts);
    const next = safeNextPath(c.req.query("next"));
    if (next) setCookie(c, NEXT_COOKIE, next, opts);
    else deleteCookie(c, NEXT_COOKIE, { path: "/api/auth" });
    const url = provider.authorizationUrl({
      state,
      codeChallenge: await pkceChallenge(verifier),
      redirectUri: redirectUri(c.req.url, c.env.APP_ORIGIN, name),
    });
    return c.redirect(url.toString(), 302);
  });

  app.get("/:provider/callback", async (c) => {
    const { name, provider } = resolveProvider(registry, c.env, c.req.param("provider"));
    const state = getCookie(c, STATE_COOKIE);
    const verifier = getCookie(c, VERIFIER_COOKIE);
    const next = safeNextPath(getCookie(c, NEXT_COOKIE));
    for (const n of [STATE_COOKIE, VERIFIER_COOKIE, NEXT_COOKIE]) deleteCookie(c, n, { path: "/api/auth" });

    if (c.req.query("error")) return c.redirect(loginErrorUrl(c.env.APP_ORIGIN, "access_denied", next), 302);
    const code = c.req.query("code");
    if (!state || !verifier || !code || c.req.query("state") !== state) {
      return c.redirect(loginErrorUrl(c.env.APP_ORIGIN, "invalid_state", next), 302);
    }

    let profile: ProviderProfile;
    try {
      profile = await provider.fetchProfile({
        code,
        codeVerifier: verifier,
        redirectUri: redirectUri(c.req.url, c.env.APP_ORIGIN, name),
      });
    } catch {
      return c.redirect(loginErrorUrl(c.env.APP_ORIGIN, "oauth_failed", next), 302);
    }
    return completeSignIn(c, name, profile, next);
  });

  app.post("/logout", async (c) => {
    await destroySession(c);
    return c.json({ ok: true });
  });

  return app;
}
