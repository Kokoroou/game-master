import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sha256Hex } from "../src/crypto";
import { clearDb, cookieJar, insertSession, insertUser, makeApp, ORIGIN, type FakeProvider } from "./helpers";

beforeEach(clearDb);

type Ctx = ReturnType<typeof makeApp>;

async function signIn(ctx: Ctx, jar: ReturnType<typeof cookieJar>, provider: "google", code: string) {
  const login = await ctx.fetchApp(`/api/auth/${provider}/login`, { headers: { Cookie: jar.header() } });
  jar.absorb(login);
  const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
  const cb = await ctx.fetchApp(`/api/auth/${provider}/callback?code=${code}&state=${state}`, {
    headers: { Cookie: jar.header() },
  });
  jar.absorb(cb);
  return cb;
}

async function me(ctx: Ctx, jar: ReturnType<typeof cookieJar>) {
  const res = await ctx.fetchApp("/api/me", { headers: { Cookie: jar.header() } });
  return (await res.json()) as { user: { id: string; displayName: string; handle: string | null; providers: string[] } | null };
}

function profile(id: string, email: string | null, verified = true, name = "Người Chơi") {
  return { providerUserId: id, displayName: name, avatarUrl: null, email, emailVerified: verified };
}

describe("login", () => {
  it("đặt cookie state/verifier và chuyển hướng kèm state + PKCE challenge", async () => {
    const ctx = makeApp();
    const res = await ctx.fetchApp("/api/auth/google/login");
    expect(res.status).toBe(302);
    const url = new URL(res.headers.get("Location")!);
    const jar = cookieJar();
    jar.absorb(res);
    expect(url.searchParams.get("state")).toBe(jar.get("gm_oauth_state"));
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/google/callback`);
    const setCookies = res.headers.getSetCookie().join("\n");
    expect(setCookies).toMatch(/gm_oauth_state=.*HttpOnly/i);
    expect(setCookies).toMatch(/gm_oauth_verifier=.*HttpOnly/i);
  });

  it("nhà cung cấp lạ trả 404, chưa cấu hình trả 503", async () => {
    const ctx = makeApp();
    expect((await ctx.fetchApp("/api/auth/facebook/login")).status).toBe(404);
    expect((await ctx.fetchApp("/api/auth/github/login")).status).toBe(404);
    const { createApp } = await import("../src");
    const bare = createApp({ providers: () => ({}) });
    const res = await bare.fetch(new Request(`${ORIGIN}/api/auth/google/login`), env);
    expect(res.status).toBe(503);
  });
});

/** Đăng nhập lần đầu rồi hoàn tất bước tạo tài khoản. */
async function signUp(ctx: Ctx, jar: ReturnType<typeof cookieJar>, code: string, body: Record<string, unknown> = { displayName: "An" }) {
  const cb = await signIn(ctx, jar, "google", code);
  expect(cb.headers.get("Location")).toBe(`${ORIGIN}/login?step=signup`);
  return ctx.fetchApp("/api/auth/signup", {
    method: "POST",
    headers: { Cookie: jar.header(), Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function count(table: string): Promise<number> {
  return (await env.DB.prepare(`SELECT COUNT(*) AS n FROM game_master_${table}`).first<{ n: number }>())!.n;
}

describe("callback", () => {
  it("từ chối state sai hoặc thiếu cookie: chuyển về /login kèm mã lỗi", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", "a@x.com"));
    const jar = cookieJar();
    jar.absorb(await ctx.fetchApp("/api/auth/google/login"));
    const bad = await ctx.fetchApp("/api/auth/google/callback?code=c1&state=wrong", { headers: { Cookie: jar.header() } });
    expect(bad.status).toBe(302);
    expect(bad.headers.get("Location")).toBe(`${ORIGIN}/login?auth_error=invalid_state`);
    const noCookie = await ctx.fetchApp("/api/auth/google/callback?code=c1&state=whatever");
    expect(noCookie.headers.get("Location")).toContain("auth_error=invalid_state");
    expect(await count("sessions")).toBe(0);
    expect(await count("pending_signups")).toBe(0);
  });

  it("lần đầu đăng nhập không tạo user mà tạo hồ sơ chờ và chuyển sang bước tạo tài khoản", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", "an.nguyen@x.com", true, "Nguyễn Văn An"));
    const jar = cookieJar();
    const res = await signIn(ctx, jar, "google", "c1");
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/login?step=signup`);
    expect(jar.get("gm_session")).toBeUndefined();
    const signupCookie = res.headers.getSetCookie().find((c) => c.startsWith("gm_signup="))!;
    expect(signupCookie).toMatch(/HttpOnly/i);
    expect(signupCookie).toMatch(/Path=\/api\/auth/i);
    expect(await count("users")).toBe(0);
    const row = await env.DB.prepare("SELECT id FROM game_master_pending_signups").first<{ id: string }>();
    expect(row?.id).toBe(await sha256Hex(jar.get("gm_signup")!));
    // verifier PKCE đã được chuyển cho nhà cung cấp; cookie OAuth tạm đã bị xoá
    expect(ctx.google.lastVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(jar.get("gm_oauth_state")).toBeUndefined();

    const info = await ctx.fetchApp("/api/auth/signup", { headers: { Cookie: jar.header() } });
    expect(info.status).toBe(200);
    expect(((await info.json()) as { signup: unknown }).signup).toMatchObject({
      displayName: "Nguyễn Văn An",
      email: "an.nguyen@x.com",
      suggestedHandle: "an_nguyen",
    });
  });

  it("tạo tài khoản: user + liên kết + phiên, chỉ lưu hash token, xoá hồ sơ chờ", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", "a@x.com", true, "An"));
    const jar = cookieJar();
    const res = await signUp(ctx, jar, "c1", { displayName: "  An   Bình ", handle: "@An_Binh" });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { user: { displayName: string; handle: string }; next: string };
    expect(body.user).toMatchObject({ displayName: "An Bình", handle: "an_binh" });
    expect(body.next).toBe("/play");
    jar.absorb(res);
    const sessionCookie = res.headers.getSetCookie().find((c) => c.startsWith("gm_session="))!;
    expect(sessionCookie).toMatch(/HttpOnly/i);
    expect(sessionCookie).toMatch(/Secure/i);
    expect(sessionCookie).toMatch(/SameSite=Lax/i);
    const token = jar.get("gm_session")!;
    const row = await env.DB.prepare("SELECT id FROM game_master_sessions").first<{ id: string }>();
    expect(row?.id).toBe(await sha256Hex(token));
    expect(jar.get("gm_signup")).toBeUndefined();
    expect(await count("pending_signups")).toBe(0);
    const info = await me(ctx, jar);
    expect(info.user).toMatchObject({ displayName: "An Bình", handle: "an_binh", providers: ["google"] });
    // Gửi lại lần hai: hồ sơ chờ đã dùng
    const again = await ctx.fetchApp("/api/auth/signup", {
      method: "POST",
      headers: { Cookie: `gm_signup=${token}`, Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "X" }),
    });
    expect(again.status).toBe(404);
  });

  it("tạo tài khoản kiểm tên, handle trùng và Origin", async () => {
    const ctx = makeApp();
    await insertUser("u0");
    await env.DB.prepare("UPDATE game_master_users SET handle = 'taken' WHERE id = 'u0'").run();
    ctx.google.profiles.set("c1", profile("g1", "a@x.com"));
    const jar = cookieJar();
    const empty = await signUp(ctx, jar, "c1", { displayName: "   " });
    expect(empty.status).toBe(422);
    const post = (body: unknown, origin = ORIGIN) =>
      ctx.fetchApp("/api/auth/signup", {
        method: "POST",
        headers: { Cookie: jar.header(), Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await post({ displayName: "A", handle: "TAKEN" })).status).toBe(409);
    expect((await post({ displayName: "A", handle: "ab" })).status).toBe(422);
    expect((await post({ displayName: "A", handle: "admin" })).status).toBe(422);
    expect((await post({ displayName: "x".repeat(41) })).status).toBe(422);
    expect((await post({ displayName: "A" }, "https://evil.example")).status).toBe(403);
    const ok = await post({ displayName: "A", handle: "" });
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { user: { handle: string | null } }).user.handle).toBeNull();
    expect(await count("users")).toBe(2);
  });

  it("huỷ bước tạo tài khoản xoá hồ sơ chờ; không có hồ sơ thì 404", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", null));
    const jar = cookieJar();
    await signIn(ctx, jar, "google", "c1");
    const del = await ctx.fetchApp("/api/auth/signup", { method: "DELETE", headers: { Cookie: jar.header(), Origin: ORIGIN } });
    expect(del.status).toBe(200);
    jar.absorb(del);
    expect(await count("pending_signups")).toBe(0);
    expect((await ctx.fetchApp("/api/auth/signup", { headers: { Cookie: jar.header() } })).status).toBe(404);
  });

  it("hồ sơ chờ hết hạn thì không tạo được tài khoản", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", null));
    const jar = cookieJar();
    await signIn(ctx, jar, "google", "c1");
    await env.DB.prepare("UPDATE game_master_pending_signups SET expires_at = ?").bind(Date.now() - 1).run();
    const res = await ctx.fetchApp("/api/auth/signup", {
      method: "POST",
      headers: { Cookie: jar.header(), Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "A" }),
    });
    expect(res.status).toBe(404);
    expect(await count("users")).toBe(0);
  });

  it("code sai bị từ chối, không tạo phiên", async () => {
    const ctx = makeApp();
    const jar = cookieJar();
    const res = await signIn(ctx, jar, "google", "unknown");
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/login?auth_error=oauth_failed`);
    expect(await count("sessions")).toBe(0);
  });

  it("đăng nhập lần hai cùng tài khoản dùng lại cùng user và về thẳng trang next", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", "a@x.com"));
    const j1 = cookieJar();
    j1.absorb(await signUp(ctx, j1, "c1"));
    const j2 = cookieJar();
    const login = await ctx.fetchApp("/api/auth/google/login?next=%2Faccount");
    j2.absorb(login);
    const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
    const cb = await ctx.fetchApp(`/api/auth/google/callback?code=c1&state=${state}`, { headers: { Cookie: j2.header() } });
    j2.absorb(cb);
    expect(cb.headers.get("Location")).toBe(`${ORIGIN}/account`);
    expect((await me(ctx, j1)).user?.id).toBe((await me(ctx, j2)).user?.id);
    expect(await count("users")).toBe(1);
  });

  it("next được giữ qua bước tạo tài khoản; next ngoài origin bị bỏ", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", null));
    ctx.google.profiles.set("c2", profile("g2", null));
    for (const [code, next, expected] of [
      ["c1", "/play?game=ludo", "/play?game=ludo"],
      ["c2", "//evil.example/x", "/play"],
    ] as const) {
      const jar = cookieJar();
      const login = await ctx.fetchApp(`/api/auth/google/login?next=${encodeURIComponent(next)}`);
      jar.absorb(login);
      const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
      jar.absorb(await ctx.fetchApp(`/api/auth/google/callback?code=${code}&state=${state}`, { headers: { Cookie: jar.header() } }));
      const res = await ctx.fetchApp("/api/auth/signup", {
        method: "POST",
        headers: { Cookie: jar.header(), Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: "A" }),
      });
      expect(((await res.json()) as { next: string }).next).toBe(expected);
    }
  });

  it("/api/auth/methods liệt kê nhà cung cấp đã cấu hình", async () => {
    const ctx = makeApp();
    const res = await ctx.fetchApp("/api/auth/methods");
    expect(await res.json()).toEqual({ methods: [{ id: "google", kind: "oauth", label: "Google" }] });
  });
});

describe("tài khoản /api/me", () => {
  async function signedIn(ctx: Ctx) {
    const jar = cookieJar();
    ctx.google.profiles.set("c1", profile("g1", "a@x.com"));
    jar.absorb(await signUp(ctx, jar, "c1", { displayName: "An", handle: "an_an" }));
    return jar;
  }
  const patch = (ctx: Ctx, jar: ReturnType<typeof cookieJar>, body: unknown) =>
    ctx.fetchApp("/api/me", {
      method: "PATCH",
      headers: { Cookie: jar.header(), Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it("sửa tên hiển thị và handle", async () => {
    const ctx = makeApp();
    const jar = await signedIn(ctx);
    const res = await patch(ctx, jar, { displayName: "Bình" });
    expect(res.status).toBe(200);
    expect((await me(ctx, jar)).user).toMatchObject({ displayName: "Bình", handle: "an_an" });
    expect((await patch(ctx, jar, { handle: "binh_2" })).status).toBe(200);
    expect((await me(ctx, jar)).user).toMatchObject({ handle: "binh_2" });
    expect((await patch(ctx, jar, { handle: null })).status).toBe(200);
    expect((await me(ctx, jar)).user).toMatchObject({ handle: null });
  });

  it("handle trùng 409, chưa đăng nhập 401, origin khác 403", async () => {
    const ctx = makeApp();
    await insertUser("u0");
    await env.DB.prepare("UPDATE game_master_users SET handle = 'taken' WHERE id = 'u0'").run();
    const jar = await signedIn(ctx);
    expect((await patch(ctx, jar, { handle: "taken" })).status).toBe(409);
    expect((await patch(ctx, cookieJar(), { displayName: "X" })).status).toBe(401);
    const evil = await ctx.fetchApp("/api/me", {
      method: "PATCH",
      headers: { Cookie: jar.header(), Origin: "https://evil.example", "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "X" }),
    });
    expect(evil.status).toBe(403);
  });

  it("kiểm handle còn trống", async () => {
    const ctx = makeApp();
    const jar = await signedIn(ctx);
    const check = async (h: string, cookie = "") =>
      (await (await ctx.fetchApp(`/api/me/handle-available?handle=${encodeURIComponent(h)}`, { headers: { Cookie: cookie } })).json()) as {
        available: boolean;
        reason: string | null;
      };
    expect(await check("an_an")).toMatchObject({ available: false, reason: "handle_taken" });
    expect(await check("AN_AN", jar.header())).toMatchObject({ available: true });
    expect(await check("free_one")).toMatchObject({ available: true });
    expect(await check("a")).toMatchObject({ available: false, reason: "bad_handle" });
  });
});

describe("/api/me và phiên", () => {
  it("không có phiên trả user null", async () => {
    const ctx = makeApp();
    const res = await ctx.fetchApp("/api/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: null });
  });

  it("phiên hết hạn trả user null và bị xoá", async () => {
    const ctx = makeApp();
    await insertUser("u1");
    await insertSession("u1", "old-token", Date.now() - 1000);
    const res = await ctx.fetchApp("/api/me", { headers: { Cookie: "gm_session=old-token" } });
    expect(await res.json()).toEqual({ user: null });
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_sessions").first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it("gia hạn trượt khi phiên đã dùng quá 5 ngày", async () => {
    const ctx = makeApp();
    await insertUser("u1");
    const soon = Date.now() + 10 * 24 * 3600 * 1000;
    await insertSession("u1", "tok", soon);
    const res = await ctx.fetchApp("/api/me", { headers: { Cookie: "gm_session=tok" } });
    expect(res.headers.getSetCookie().some((c) => c.startsWith("gm_session=tok"))).toBe(true);
    const row = await env.DB.prepare("SELECT expires_at FROM game_master_sessions").first<{ expires_at: number }>();
    expect(row!.expires_at).toBeGreaterThan(Date.now() + 29 * 24 * 3600 * 1000);
  });

  it("logout xoá hàng phiên và cookie", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", null));
    const jar = cookieJar();
    jar.absorb(await signUp(ctx, jar, "c1"));
    const res = await ctx.fetchApp("/api/auth/logout", { method: "POST", headers: { Cookie: jar.header(), Origin: ORIGIN } });
    expect(res.status).toBe(200);
    jar.absorb(res);
    expect(jar.get("gm_session")).toBeUndefined();
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_sessions").first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it("logout từ origin khác bị chặn", async () => {
    const ctx = makeApp();
    const res = await ctx.fetchApp("/api/auth/logout", { method: "POST", headers: { Origin: "https://evil.example" } });
    expect(res.status).toBe(403);
  });
});

export type { FakeProvider };
