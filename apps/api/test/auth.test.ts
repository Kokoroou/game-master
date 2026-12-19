import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { sha256Hex } from "../src/crypto";
import { clearDb, cookieJar, insertSession, insertUser, makeApp, ORIGIN, type FakeProvider } from "./helpers";

beforeEach(clearDb);

type Ctx = ReturnType<typeof makeApp>;

async function signIn(ctx: Ctx, jar: ReturnType<typeof cookieJar>, provider: "google" | "github", code: string) {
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
  return (await res.json()) as { user: { id: string; displayName: string; providers: string[] } | null };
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
    const { createApp } = await import("../src");
    const bare = createApp({ providers: () => ({}) });
    const res = await bare.fetch(new Request(`${ORIGIN}/api/auth/google/login`), env);
    expect(res.status).toBe(503);
  });
});

describe("callback", () => {
  it("từ chối state sai hoặc thiếu cookie", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", "a@x.com"));
    const jar = cookieJar();
    jar.absorb(await ctx.fetchApp("/api/auth/google/login"));
    const bad = await ctx.fetchApp("/api/auth/google/callback?code=c1&state=wrong", { headers: { Cookie: jar.header() } });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe("invalid_state");
    const noCookie = await ctx.fetchApp("/api/auth/google/callback?code=c1&state=whatever");
    expect(noCookie.status).toBe(400);
  });

  it("tạo user + phiên, chỉ lưu hash token, chuyển về /play", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", "a@x.com", true, "An"));
    const jar = cookieJar();
    const res = await signIn(ctx, jar, "google", "c1");
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/play`);
    const sessionCookie = res.headers.getSetCookie().find((c) => c.startsWith("gm_session="))!;
    expect(sessionCookie).toMatch(/HttpOnly/i);
    expect(sessionCookie).toMatch(/Secure/i);
    expect(sessionCookie).toMatch(/SameSite=Lax/i);
    const token = jar.get("gm_session")!;
    const hash = await sha256Hex(token);
    const row = await env.DB.prepare("SELECT id, user_id FROM sessions").first<{ id: string; user_id: string }>();
    expect(row?.id).toBe(hash);
    expect(row?.id).not.toBe(token);
    // verifier PKCE đã được chuyển cho nhà cung cấp
    expect(ctx.google.lastVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const info = await me(ctx, jar);
    expect(info.user).toMatchObject({ displayName: "An", providers: ["google"] });
    // cookie OAuth tạm đã bị xoá
    expect(jar.get("gm_oauth_state")).toBeUndefined();
  });

  it("code sai bị từ chối, không tạo phiên", async () => {
    const ctx = makeApp();
    const jar = cookieJar();
    const res = await signIn(ctx, jar, "github", "unknown");
    expect(res.status).toBe(400);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions").first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it("đăng nhập lần hai cùng tài khoản dùng lại cùng user", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", "a@x.com"));
    const j1 = cookieJar();
    await signIn(ctx, j1, "google", "c1");
    const j2 = cookieJar();
    await signIn(ctx, j2, "google", "c1");
    expect((await me(ctx, j1)).user?.id).toBe((await me(ctx, j2)).user?.id);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("đang đăng nhập + nhà cung cấp thứ hai thì liên kết vào cùng user", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", "a@x.com"));
    ctx.github.profiles.set("c2", profile("h1", "other@x.com"));
    const jar = cookieJar();
    await signIn(ctx, jar, "google", "c1");
    const before = (await me(ctx, jar)).user!;
    await signIn(ctx, jar, "github", "c2");
    const after = (await me(ctx, jar)).user!;
    expect(after.id).toBe(before.id);
    expect(after.providers).toEqual(["github", "google"]);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("chưa đăng nhập + cùng email ở nhà cung cấp khác thì tách thành user riêng", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", "same@x.com"));
    ctx.github.profiles.set("c2", profile("h1", "same@x.com"));
    const j1 = cookieJar();
    const j2 = cookieJar();
    await signIn(ctx, j1, "google", "c1");
    await signIn(ctx, j2, "github", "c2");
    const a = (await me(ctx, j1)).user!;
    const b = (await me(ctx, j2)).user!;
    expect(a.id).not.toBe(b.id);
    expect(a.providers).toEqual(["google"]);
    expect(b.providers).toEqual(["github"]);
  });

  it("tài khoản đã thuộc user khác thì không liên kết chồng", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", null));
    ctx.github.profiles.set("c2", profile("h1", null));
    const j1 = cookieJar();
    const j2 = cookieJar();
    await signIn(ctx, j1, "google", "c1");
    await signIn(ctx, j2, "github", "c2");
    const res = await signIn(ctx, j2, "google", "c1");
    expect(res.headers.get("Location")).toContain("auth_error=account_already_linked");
    expect((await me(ctx, j2)).user?.providers).toEqual(["github"]);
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
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions").first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it("gia hạn trượt khi phiên đã dùng quá 5 ngày", async () => {
    const ctx = makeApp();
    await insertUser("u1");
    const soon = Date.now() + 10 * 24 * 3600 * 1000;
    await insertSession("u1", "tok", soon);
    const res = await ctx.fetchApp("/api/me", { headers: { Cookie: "gm_session=tok" } });
    expect(res.headers.getSetCookie().some((c) => c.startsWith("gm_session=tok"))).toBe(true);
    const row = await env.DB.prepare("SELECT expires_at FROM sessions").first<{ expires_at: number }>();
    expect(row!.expires_at).toBeGreaterThan(Date.now() + 29 * 24 * 3600 * 1000);
  });

  it("logout xoá hàng phiên và cookie", async () => {
    const ctx = makeApp();
    ctx.google.profiles.set("c1", profile("g1", null));
    const jar = cookieJar();
    await signIn(ctx, jar, "google", "c1");
    const res = await ctx.fetchApp("/api/auth/logout", { method: "POST", headers: { Cookie: jar.header(), Origin: ORIGIN } });
    expect(res.status).toBe(200);
    jar.absorb(res);
    expect(jar.get("gm_session")).toBeUndefined();
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions").first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it("logout từ origin khác bị chặn", async () => {
    const ctx = makeApp();
    const res = await ctx.fetchApp("/api/auth/logout", { method: "POST", headers: { Origin: "https://evil.example" } });
    expect(res.status).toBe(403);
  });
});

export type { FakeProvider };
