import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { pkceChallenge, randomToken } from "../crypto";
import { isBanned } from "../admin/bans";
import { ApiError } from "../errors";
import { PROVIDER_NAMES, type OAuthProvider, type ProviderName, type ProviderProfile, type ProviderRegistry } from "../oauth/types";
import { createSession, destroySession } from "../session";
import type { AppEnv } from "../types";

const STATE_COOKIE = "gm_oauth_state";
const VERIFIER_COOKIE = "gm_oauth_verifier";
const OAUTH_COOKIE_TTL_S = 600;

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

function oauthCookieOptions(appOrigin: string) {
  return {
    httpOnly: true,
    secure: !appOrigin.startsWith("http://localhost"),
    sameSite: "Lax" as const,
    path: "/api/auth",
    maxAge: OAUTH_COOKIE_TTL_S,
  };
}

function newId(): string {
  return crypto.randomUUID();
}

/** Trả user_id để đăng nhập; liên kết vào người dùng hiện tại nếu có; không gộp tài khoản theo email. */
async function upsertAccount(
  db: D1Database,
  name: ProviderName,
  profile: ProviderProfile,
  currentUserId: string | null,
): Promise<{ userId: string } | { conflict: true }> {
  const now = Date.now();
  const existing = await db
    .prepare("SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?")
    .bind(name, profile.providerUserId)
    .first<{ user_id: string }>();

  if (existing) {
    if (currentUserId && currentUserId !== existing.user_id) return { conflict: true };
    await db
      .prepare("UPDATE oauth_accounts SET email = ?, email_verified = ? WHERE provider = ? AND provider_user_id = ?")
      .bind(profile.email, profile.emailVerified ? 1 : 0, name, profile.providerUserId)
      .run();
    return { userId: existing.user_id };
  }

  const insertAccount = (userId: string) =>
    db
      .prepare(
        "INSERT INTO oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(name, profile.providerUserId, userId, profile.email, profile.emailVerified ? 1 : 0, now);

  if (currentUserId) {
    await insertAccount(currentUserId).run();
    return { userId: currentUserId };
  }
  const userId = newId();
  await db.batch([
    db
      .prepare("INSERT INTO users (id, display_name, avatar_url, created_at) VALUES (?, ?, ?, ?)")
      .bind(userId, profile.displayName, profile.avatarUrl, now),
    insertAccount(userId),
  ]);
  return { userId };
}

export function authRoutes(registry: ProviderRegistry): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/:provider/login", async (c) => {
    const { name, provider } = resolveProvider(registry, c.env, c.req.param("provider"));
    const state = randomToken(32);
    const verifier = randomToken(32);
    const opts = oauthCookieOptions(c.env.APP_ORIGIN);
    setCookie(c, STATE_COOKIE, state, opts);
    setCookie(c, VERIFIER_COOKIE, verifier, opts);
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
    deleteCookie(c, STATE_COOKIE, { path: "/api/auth" });
    deleteCookie(c, VERIFIER_COOKIE, { path: "/api/auth" });

    if (c.req.query("error")) {
      return c.redirect(`${c.env.APP_ORIGIN}/play?auth_error=access_denied`, 302);
    }
    const code = c.req.query("code");
    if (!state || !verifier || !code || c.req.query("state") !== state) {
      throw new ApiError(400, "invalid_state", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Hãy thử lại.");
    }

    let profile: ProviderProfile;
    try {
      profile = await provider.fetchProfile({
        code,
        codeVerifier: verifier,
        redirectUri: redirectUri(c.req.url, c.env.APP_ORIGIN, name),
      });
    } catch {
      throw new ApiError(400, "oauth_failed", "Không đăng nhập được với nhà cung cấp. Hãy thử lại.");
    }

    const current = c.get("auth");
    const result = await upsertAccount(c.env.DB, name, profile, current?.id ?? null);
    if ("conflict" in result) {
      return c.redirect(`${c.env.APP_ORIGIN}/play?auth_error=account_already_linked`, 302);
    }
    if (await isBanned(c.env.DB, result.userId)) {
      return c.redirect(`${c.env.APP_ORIGIN}/play?auth_error=account_locked`, 302);
    }
    if (!current) await createSession(c, result.userId);
    return c.redirect(`${c.env.APP_ORIGIN}/play`, 302);
  });

  app.post("/logout", async (c) => {
    await destroySession(c);
    return c.json({ ok: true });
  });

  return app;
}
