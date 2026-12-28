import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { parseAdminEmails } from "../src/admin/access";
import { defaultBotConfig } from "../src/admin/botConfig";
import { aggregateBotStats } from "../src/admin/botStats";
import { createApp } from "../src";
import { recordResultStmts } from "../src/results";
import { clearDb, cookieJar, FakeProvider, insertSession, insertUser, ORIGIN } from "./helpers";

const ADMIN_EMAILS = "  Boss@Example.com , second@example.com,,";
const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  await clearDb();
  for (const t of ["admin_audit", "app_config", "user_bans"]) await env.DB.prepare(`DELETE FROM game_master_${t}`).run();
});

/** `null` = Worker không có biến ADMIN_EMAILS. */
function setup(adminEmails: string | null = ADMIN_EMAILS) {
  const google = new FakeProvider("google");
  const app = createApp({ providers: () => ({ google }) });
  const fetchApp = (path: string, init: RequestInit & { token?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.token) headers.set("Cookie", `gm_session=${init.token}`);
    if (init.method && init.method !== "GET" && !headers.has("Origin")) headers.set("Origin", ORIGIN);
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    return app.fetch(new Request(`${ORIGIN}${path}`, { ...init, headers }), { ...env, ADMIN_EMAILS: adminEmails ?? undefined });
  };
  return { fetchApp, google };
}

async function addAccount(userId: string, email: string | null, verified = true, providerUserId = `g-${userId}`) {
  await env.DB.prepare(
    "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?, ?, ?, ?, ?)",
  )
    .bind(providerUserId, userId, email, verified ? 1 : 0, Date.now())
    .run();
}

/** Tạo người dùng có tài khoản Google và phiên; trả token cookie. */
async function makeUser(id: string, name: string, email: string | null, verified = true): Promise<string> {
  await insertUser(id, name);
  await addAccount(id, email, verified);
  const token = `tok-${id}`;
  await insertSession(id, token, Date.now() + 30 * DAY);
  return token;
}

const json = async <T>(res: Response) => (await res.json()) as T;
type ErrorBody = { error: { code: string } };

describe("parseAdminEmails", () => {
  it("cắt khoảng trắng, chữ thường, bỏ phần rỗng", () => {
    expect([...parseAdminEmails(ADMIN_EMAILS)]).toEqual(["boss@example.com", "second@example.com"]);
    expect(parseAdminEmails(undefined).size).toBe(0);
    expect(parseAdminEmails(" , ").size).toBe(0);
  });
});

describe("quyền admin", () => {
  it("chưa đăng nhập → 401, không phải admin → 403, admin (email khác hoa thường) → 200", async () => {
    const { fetchApp } = setup();
    expect((await fetchApp("/api/admin/me")).status).toBe(401);
    const userTok = await makeUser("u1", "Người thường", "user@example.com");
    const res = await fetchApp("/api/admin/me", { token: userTok });
    expect(res.status).toBe(403);
    expect((await json<ErrorBody>(res)).error.code).toBe("forbidden");
    const adminTok = await makeUser("a1", "Sếp", "BOSS@example.COM");
    const ok = await fetchApp("/api/admin/me", { token: adminTok });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ admin: { userId: "a1", email: "boss@example.com" } });
  });

  it("email chưa xác minh không được tính; thiếu ADMIN_EMAILS thì không ai là admin", async () => {
    const tok = await makeUser("a1", "Giả mạo", "boss@example.com", false);
    expect((await setup().fetchApp("/api/admin/me", { token: tok })).status).toBe(403);
    const real = await makeUser("a2", "Sếp", "second@example.com");
    expect((await setup(null).fetchApp("/api/admin/me", { token: real })).status).toBe(403);
    expect((await setup("").fetchApp("/api/admin/me", { token: real })).status).toBe(403);
  });

  it("mọi route /api/admin đều chặn người không phải admin, kể cả ghi", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("u1", "Người thường", "user@example.com");
    await makeUser("u2", "Khác", "other@example.com");
    for (const [method, path, body] of [
      ["GET", "/api/admin/users", undefined],
      ["GET", "/api/admin/users/u2", undefined],
      ["POST", "/api/admin/users/u2/ban", "{}"],
      ["POST", "/api/admin/users/u2/unban", "{}"],
      ["POST", "/api/admin/users/bulk-ban", JSON.stringify({ ids: ["u2"] })],
      ["POST", "/api/admin/users/bulk-delete", JSON.stringify({ ids: ["u2"], confirm: 1 })],
      ["GET", "/api/admin/users?sort=active&order=asc&createdFrom=0&activeTo=1", undefined],
      ["GET", "/api/admin/audit", undefined],
      ["GET", "/api/admin/audit?actor=boss%40example.com&action=user.ban&from=0&to=1", undefined],
      ["GET", "/api/admin/bots", undefined],
      ["PUT", "/api/admin/bots", JSON.stringify(defaultBotConfig())],
    ] as const) {
      const res = await fetchApp(path, { method, token: tok, body });
      expect(res.status, `${method} ${path}`).toBe(403);
    }
    const ban = await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_user_bans").first<{ n: number }>();
    expect(ban!.n).toBe(0);
    // Phiên của người kia còn nguyên và không có gì được ghi nhật ký.
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_sessions WHERE user_id = 'u2'").first<{ n: number }>();
    expect(left!.n).toBe(1);
    const logged = await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_admin_audit").first<{ n: number }>();
    expect(logged!.n).toBe(0);
    expect((await fetchApp("/api/admin/users/bulk-ban", { method: "POST", body: JSON.stringify({ ids: ["u2"] }) })).status).toBe(401);
  });

  it("ghi của admin vẫn cần Origin đúng (CSRF)", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    await makeUser("u2", "Khác", "other@example.com");
    const res = await fetchApp("/api/admin/users/u2/ban", { method: "POST", token: tok, headers: { Origin: "https://evil.test" } });
    expect(res.status).toBe(403);
    expect((await json<ErrorBody>(res)).error.code).toBe("bad_origin");
  });
});

describe("quản lý người chơi", () => {
  it("liệt kê, tìm theo tên/email (ký tự % là chữ thường), phân trang, kèm số ván và xếp hạng", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    await makeUser("u1", "An 100%", "an@example.com");
    await makeUser("u2", "Bình", "binh@example.com");
    await env.DB.prepare(
      "INSERT INTO game_master_ratings (user_id, game_id, mu, sigma, games_played, updated_at, algorithm) VALUES ('u1', 'mnk', 1520, 0, 3, ?, 'elo')",
    )
      .bind(Date.now())
      .run();
    await env.DB.prepare(
      `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, created_by, created_at, seats)
       VALUES ('g1', 'mnk', ?, '1', 2, '[]', '{"returns":[1,-1]}', 'u2', ?, '[{"userId":"u2","botLevel":null},{"userId":"u1","botLevel":null}]')`,
    )
      .bind("0".repeat(64), Date.now())
      .run();

    const all = await json<{ items: { id: string; gamesCount: number; ratings: { score: number }[]; lastActiveAt: number | null }[]; total: number }>(
      await fetchApp("/api/admin/users?pageSize=2", { token: tok }),
    );
    expect(all.total).toBe(3);
    expect(all.items).toHaveLength(2);
    const page2 = await json<{ items: unknown[] }>(await fetchApp("/api/admin/users?pageSize=2&page=2", { token: tok }));
    expect(page2.items).toHaveLength(1);

    const byEmail = await json<{ items: { id: string; gamesCount: number; ratings: { score: number }[]; lastActiveAt: number | null }[] }>(
      await fetchApp("/api/admin/users?q=AN%40example", { token: tok }),
    );
    expect(byEmail.items.map((u) => u.id)).toEqual(["u1"]);
    expect(byEmail.items[0]!.gamesCount).toBe(1);
    expect(byEmail.items[0]!.ratings[0]!.score).toBe(1520);
    expect(byEmail.items[0]!.lastActiveAt).not.toBeNull();

    const pct = await json<{ items: { id: string }[] }>(await fetchApp(`/api/admin/users?q=${encodeURIComponent("100%")}`, { token: tok }));
    expect(pct.items.map((u) => u.id)).toEqual(["u1"]);
    const wildcard = await json<{ items: unknown[] }>(await fetchApp(`/api/admin/users?q=${encodeURIComponent("%")}`, { token: tok }));
    expect(wildcard.items).toHaveLength(1);

    expect((await fetchApp("/api/admin/users?pageSize=1000", { token: tok })).status).toBe(400);
  });

  it("chi tiết người chơi: tài khoản, ván gần đây; 404 khi không có", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    await makeUser("u1", "An", "an@example.com");
    const res = await fetchApp("/api/admin/users/u1", { token: tok });
    expect(res.status).toBe(200);
    const body = await json<{ user: { id: string; isAdmin: boolean; activeSessions: number; accounts: unknown[] }; recentGames: unknown[] }>(res);
    expect(body.user).toMatchObject({ id: "u1", isAdmin: false, activeSessions: 1 });
    expect(body.user.accounts).toHaveLength(1);
    expect(body.recentGames).toEqual([]);
    expect((await fetchApp("/api/admin/users/nope", { token: tok })).status).toBe(404);
  });

  it("khoá: huỷ phiên, không ghi ván, không đăng nhập lại; mở khoá thì đăng nhập được; có nhật ký", async () => {
    const { fetchApp, google } = setup();
    const adminTok = await makeUser("a1", "Sếp", "boss@example.com");
    const userTok = await makeUser("u1", "An", "an@example.com");
    await insertSession("u1", "tok-u1-second", Date.now() + DAY);

    const ban = await fetchApp("/api/admin/users/u1/ban", { method: "POST", token: adminTok, body: JSON.stringify({ reason: "spam" }) });
    expect(ban.status).toBe(200);
    expect(await ban.json()).toEqual({ ok: true, revokedSessions: 2 });

    // Phiên cũ không còn tác dụng.
    expect(await json<{ user: unknown }>(await fetchApp("/api/me", { token: userTok }))).toEqual({ user: null });
    const write = await fetchApp("/api/games", { method: "POST", token: userTok, body: "{}" });
    expect(write.status).toBe(401);

    // Một phiên lọt (ví dụ tạo đồng thời) cũng bị chặn ở loadSession.
    await insertSession("u1", "tok-u1-race", Date.now() + DAY);
    expect(await json<{ user: unknown }>(await fetchApp("/api/me", { token: "tok-u1-race" }))).toEqual({ user: null });

    // Đăng nhập lại bằng Google bị chặn.
    google.profiles.set("c1", { providerUserId: "g-u1", displayName: "An", avatarUrl: null, email: "an@example.com", emailVerified: true });
    const signIn = async () => {
      const jar = cookieJar();
      const login = await fetchApp("/api/auth/google/login");
      jar.absorb(login);
      const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
      const cb = await fetchApp(`/api/auth/google/callback?code=c1&state=${state}`, { headers: { Cookie: jar.header() } });
      jar.absorb(cb);
      return { cb, jar };
    };
    const blocked = await signIn();
    expect(blocked.cb.headers.get("Location")).toBe(`${ORIGIN}/login?auth_error=account_locked`);
    expect(blocked.jar.get("gm_session")).toBeUndefined();

    // Danh sách lọc theo trạng thái.
    const banned = await json<{ items: { id: string; ban: { reason: string; at: number; deletableAt: number } | null }[] }>(
      await fetchApp("/api/admin/users?status=banned", { token: adminTok }),
    );
    expect(banned.items.map((u) => [u.id, u.ban?.reason])).toEqual([["u1", "spam"]]);
    expect(banned.items[0]!.ban!.deletableAt).toBe(banned.items[0]!.ban!.at + 30 * DAY);

    expect((await fetchApp("/api/admin/users/u1/ban", { method: "POST", token: adminTok })).status).toBe(409);

    const unban = await fetchApp("/api/admin/users/u1/unban", { method: "POST", token: adminTok });
    expect(unban.status).toBe(200);
    expect((await fetchApp("/api/admin/users/u1/unban", { method: "POST", token: adminTok })).status).toBe(409);
    const again = await signIn();
    expect(again.cb.headers.get("Location")).toBe(`${ORIGIN}/play`);
    expect(again.jar.get("gm_session")).toBeDefined();

    const audit = await json<{ items: { action: string; adminEmail: string; targetId: string; targetName: string; details: unknown }[] }>(
      await fetchApp("/api/admin/audit?targetId=u1", { token: adminTok }),
    );
    expect(audit.items.map((a) => a.action)).toEqual(["user.unban", "user.ban"]);
    expect(audit.items[1]).toMatchObject({ adminEmail: "boss@example.com", targetName: "An", details: { reason: "spam" } });
  });

  it("không tự khoá mình, không khoá admin khác, 404 với người không tồn tại", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    await makeUser("a2", "Phó", "Second@Example.com");
    const self = await fetchApp("/api/admin/users/a1/ban", { method: "POST", token: tok });
    expect((await json<ErrorBody>(self)).error.code).toBe("cannot_ban_self");
    const other = await fetchApp("/api/admin/users/a2/ban", { method: "POST", token: tok });
    expect((await json<ErrorBody>(other)).error.code).toBe("cannot_ban_admin");
    expect((await fetchApp("/api/admin/users/ghost/ban", { method: "POST", token: tok })).status).toBe(404);
    expect((await fetchApp("/api/admin/users/a1/ban", { method: "POST", token: tok, body: JSON.stringify({ reason: "x".repeat(501) }) })).status).toBe(400);
  });
});

describe("POST /api/admin/users/bulk-ban", () => {
  const bulk = (fetchApp: ReturnType<typeof setup>["fetchApp"], token: string, body: unknown) =>
    fetchApp("/api/admin/users/bulk-ban", { method: "POST", token, body: JSON.stringify(body) });

  it("khoá từng tài khoản hợp lệ, báo lỗi riêng tài khoản còn lại; huỷ phiên và ghi nhật ký", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    await makeUser("a2", "Phó", "second@example.com");
    const u1 = await makeUser("u1", "An", "an@example.com");
    const u2 = await makeUser("u2", "Bình", "binh@example.com");
    const u4 = await makeUser("u4", "Dũng", "dung@example.com");
    await makeUser("u3", "Chi", "chi@example.com");
    await env.DB.prepare("INSERT INTO game_master_user_bans (user_id, reason, banned_by, created_at) VALUES ('u3', 'cũ', 'a2', 5)").run();

    const res = await bulk(fetchApp, tok, { ids: ["a1", "u1", "a2", "ghost", "u3", "u2"], reason: " spam " });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [
        { id: "a1", ok: false, error: "cannot_ban_self" },
        { id: "u1", ok: true },
        { id: "a2", ok: false, error: "cannot_ban_admin" },
        { id: "ghost", ok: false, error: "not_found" },
        { id: "u3", ok: false, error: "already_banned" },
        { id: "u2", ok: true },
      ],
    });
    const { results } = await env.DB.prepare("SELECT user_id, reason, banned_by FROM game_master_user_bans ORDER BY user_id").all();
    expect(results).toEqual([
      { user_id: "u1", reason: "spam", banned_by: "a1" },
      { user_id: "u2", reason: "spam", banned_by: "a1" },
      { user_id: "u3", reason: "cũ", banned_by: "a2" },
    ]);
    for (const t of [u1, u2]) expect(await json<{ user: unknown }>(await fetchApp("/api/me", { token: t }))).toEqual({ user: null });
    for (const t of [tok, u4]) expect((await json<{ user: unknown }>(await fetchApp("/api/me", { token: t }))).user).not.toBeNull();
    const audit = await json<{ items: { targetId: string }[] }>(await fetchApp("/api/admin/audit", { token: tok }));
    expect(audit.items.map((a) => a.targetId).sort()).toEqual(["u1", "u2"]);
    expect(audit.items[0]).toMatchObject({ action: "user.ban", adminEmail: "boss@example.com", details: { reason: "spam" } });
  });

  it("chỉ nhận 1 đến 10 id không trùng", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    const many = (n: number) => Array.from({ length: n }, (_, i) => `x${i}`);
    for (const ids of [[], many(11), ["x", "x"], [1], undefined]) {
      expect((await bulk(fetchApp, tok, { ids })).status, JSON.stringify(ids)).toBe(400);
    }
    expect((await bulk(fetchApp, tok, { ids: many(10) })).status).toBe(200);
  });
});

describe("sắp xếp, lọc", () => {
  type List = { items: { id: string; lastActiveAt: number | null }[]; total: number };

  it("sắp và lọc theo ngày tạo, lần hoạt động; người chưa hoạt động xếp cuối", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    for (const [id, created] of [["u1", 1000], ["u2", 2000], ["u3", 3000]] as const) {
      await insertUser(id, id);
      await env.DB.prepare("UPDATE game_master_users SET created_at = ? WHERE id = ?").bind(created, id).run();
    }
    // u1 hoạt động sau u2; u3 không có dấu hiệu hoạt động nào.
    for (const [user, at] of [["u1", 9000], ["u2", 5000]] as const) {
      await env.DB.prepare(
        `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, created_by, created_at)
         VALUES (?, 'mnk', ?, '1', 2, '[]', '{}', ?, ?)`,
      )
        .bind(`g-${user}`, "0".repeat(64), user, at)
        .run();
    }
    const list = async (query: string) => json<List>(await fetchApp(`/api/admin/users?${query}`, { token: tok }));
    const ids = async (query: string) => (await list(query)).items.map((u) => u.id);

    expect(await ids("")).toEqual(["a1", "u3", "u2", "u1"]);
    expect(await ids("sort=created&order=asc")).toEqual(["u1", "u2", "u3", "a1"]);
    expect(await ids("sort=active")).toEqual(["a1", "u1", "u2", "u3"]);
    expect(await ids("sort=active&order=asc")).toEqual(["u2", "u1", "a1", "u3"]);
    expect(await ids("createdFrom=2000&createdTo=3000")).toEqual(["u3", "u2"]);
    expect(await ids("activeFrom=5000&activeTo=9000")).toEqual(["u2", "u1"]);
    expect(await ids("activeTo=5000&sort=active")).toEqual(["u2"]);
    expect(await ids("activeFrom=0&createdTo=1500&q=u1&status=active")).toEqual(["u1"]);
    const page = await list("sort=active&order=asc&activeTo=9000&pageSize=1&page=2");
    expect(page).toMatchObject({ total: 2, items: [{ id: "u1", lastActiveAt: 9000 }] });
    // Ước lượng dùng để lọc (SQL) khớp giá trị trả về.
    const [admin] = (await list("sort=active&pageSize=1")).items;
    expect(await ids(`activeFrom=${admin!.lastActiveAt}&activeTo=${admin!.lastActiveAt}`)).toEqual(["a1"]);

    for (const bad of ["sort=name", "order=up", "createdFrom=abc", "activeTo=-1"]) {
      expect((await fetchApp(`/api/admin/users?${bad}`, { token: tok })).status, bad).toBe(400);
    }
  });

  it("không còn thao tác đăng xuất, nhưng nhật ký cũ vẫn đọc và lọc được", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    const userTok = await makeUser("u1", "An", "an@example.com");
    expect((await fetchApp("/api/admin/users/u1/sign-out", { method: "POST", token: tok })).status).toBe(404);
    expect((await json<{ user: unknown }>(await fetchApp("/api/me", { token: userTok }))).user).not.toBeNull();

    await env.DB.prepare(
      `INSERT INTO game_master_admin_audit (admin_user_id, admin_email, action, target_type, target_id, created_at)
       VALUES ('a1', 'boss@example.com', 'user.sign-out', 'user', 'u1', 1000)`,
    ).run();
    const audit = await json<{ items: unknown[]; actions: string[] }>(await fetchApp("/api/admin/audit?action=user.sign-out", { token: tok }));
    expect(audit.items).toMatchObject([{ action: "user.sign-out", adminEmail: "boss@example.com", targetName: "An" }]);
    expect(audit.actions).toEqual(["user.sign-out"]);
  });

  it("lọc nhật ký theo người thực hiện, loại thao tác, thời gian", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    for (const [email, action, at] of [
      ["boss@example.com", "user.ban", 1000],
      ["second@example.com", "user.ban", 2000],
      ["second@example.com", "bots.update", 3000],
    ] as const) {
      await env.DB.prepare("INSERT INTO game_master_admin_audit (admin_user_id, admin_email, action, created_at) VALUES ('x', ?, ?, ?)")
        .bind(email, action, at)
        .run();
    }
    type Audit = { items: { createdAt: number }[]; total: number; actors: string[]; actions: string[] };
    const audit = async (query: string) => json<Audit>(await fetchApp(`/api/admin/audit?${query}`, { token: tok }));
    const times = async (query: string) => (await audit(query)).items.map((a) => a.createdAt);

    expect(await times("actor=Second%40example.com")).toEqual([3000, 2000]);
    expect(await times("action=user.ban")).toEqual([2000, 1000]);
    expect(await times("from=2000&to=3000")).toEqual([3000, 2000]);
    expect(await times("actor=second%40example.com&action=user.ban&to=2000")).toEqual([2000]);
    expect(await times("actor=%27%20OR%201%3D1--")).toEqual([]);
    const none = await audit("action=user.unban&pageSize=1");
    expect(none).toMatchObject({ total: 0, actors: ["boss@example.com", "second@example.com"], actions: ["bots.update", "user.ban"] });
    for (const bad of ["action=x%27y", "from=abc", "to=-1"]) {
      expect((await fetchApp(`/api/admin/audit?${bad}`, { token: tok })).status, bad).toBe(400);
    }
  });
});

describe("cấu hình bot", () => {
  it("công khai trả mặc định khi chưa cấu hình; admin sửa thì công khai đổi theo và có nhật ký", async () => {
    const { fetchApp } = setup();
    const pub = await json<{ config: unknown; updatedAt: number | null }>(await fetchApp("/api/config/bots"));
    expect(pub).toEqual({ config: defaultBotConfig(), updatedAt: null });

    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    const next = defaultBotConfig();
    next.games.mnk.levels.hard.enabled = false;
    next.games.mnk.levels.medium.version = "9.3";
    next.games.ludo.defaultLevel = "easy";
    const put = await fetchApp("/api/admin/bots", { method: "PUT", token: tok, body: JSON.stringify(next) });
    expect(put.status).toBe(200);

    const after = await json<{ config: typeof next; updatedAt: number }>(await fetchApp("/api/config/bots"));
    expect(after.config).toEqual(next);
    expect(after.updatedAt).toBeGreaterThan(0);

    const audit = await json<{ items: { action: string }[] }>(await fetchApp("/api/admin/audit", { token: tok }));
    expect(audit.items.map((a) => a.action)).toEqual(["bots.update"]);
  });

  it("từ chối cấu hình sai: mức mặc định đang tắt, phiên bản không có ở game đó, thiếu game", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    const put = (body: unknown) => fetchApp("/api/admin/bots", { method: "PUT", token: tok, body: JSON.stringify(body) });

    const offDefault = defaultBotConfig();
    offDefault.games.mnk.levels.medium.enabled = false;
    expect((await put(offDefault)).status).toBe(400);

    const unknown = defaultBotConfig();
    unknown.games.ludo.levels.hard.version = "9.9";
    expect((await put(unknown)).status).toBe(400);

    const otherAlgorithm = defaultBotConfig();
    otherAlgorithm.games.chess.levels.hard.version = "9.3";
    expect((await put(otherAlgorithm)).status).toBe(400);

    expect((await put({ games: { mnk: defaultBotConfig().games.mnk } })).status).toBe(400);
    expect((await fetchApp("/api/admin/bots", { method: "PUT", token: tok, body: "not json" })).status).toBe(400);

    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_app_config").first<{ n: number }>();
    expect(row!.n).toBe(0);
  });

  it("dòng cấu hình hỏng thì trả mặc định", async () => {
    await env.DB.prepare("INSERT INTO game_master_app_config (key, value, updated_at) VALUES ('bots', '{\"games\":{}}', 1)").run();
    const pub = await json<{ config: unknown }>(await setup().fetchApp("/api/config/bots"));
    expect(pub.config).toEqual(defaultBotConfig());
  });

  it("cấu hình đã lưu theo số mô phỏng được đổi sang phiên bản cùng số; số lạ về mặc định của mức", async () => {
    const lv = (iterations: number) => ({ enabled: true, iterations });
    const saved = {
      defaultLevel: "random",
      levels: { random: lv(0), easy: lv(1000), medium: { enabled: false, iterations: 800 }, hard: lv(5000) },
    };
    const old = JSON.stringify({ games: { mnk: saved, ludo: saved } });
    await env.DB.prepare("INSERT INTO game_master_app_config (key, value, updated_at) VALUES ('bots', ?, 1)").bind(old).run();
    const pub = await json<{ config: unknown }>(await setup().fetchApp("/api/config/bots"));
    const { games } = defaultBotConfig();
    games.mnk.defaultLevel = games.ludo.defaultLevel = "easy";
    for (const g of [games.mnk, games.ludo]) {
      g.levels.easy.version = "9.2";
      g.levels.medium.enabled = false;
    }
    expect(pub.config).toEqual({ games });
  });

  it("thống kê thắng/thua người–bot theo mức", async () => {
    const { fetchApp } = setup();
    const tok = await makeUser("a1", "Sếp", "boss@example.com");
    const insert = (id: string, gameId: string, seats: unknown, returns: number[]) =>
      env.DB.prepare(
        `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, created_by, created_at, seats)
         VALUES (?, ?, ?, '1', ?, '[{}]', ?, 'a1', ?, ?)`,
      )
        .bind(id, gameId, "0".repeat(64), returns.length, JSON.stringify({ returns }), Date.now(), JSON.stringify(seats))
        .run();
    const human = { userId: "a1", botLevel: null };
    await insert("g1", "mnk", [human, { userId: null, botLevel: 2 }], [1, -1]);
    await insert("g2", "mnk", [{ userId: null, botLevel: 2 }, human], [1, -1]);
    await insert("g3", "mnk", [human, { userId: null, botLevel: 3 }], [0, 0]);
    await insert("g4", "mnk", [human, { userId: "x", botLevel: null }], [1, -1]); // không có bot: bỏ qua
    // Thống kê đọc sổ kết quả: ghi bù cho các dòng chèn thẳng vào `games`.
    await env.DB.batch(recordResultStmts(env.DB, Date.now()));
    const res = await json<{ stats: Record<string, Record<string, { games: number; humanWins: number; botWins: number; draws: number }>>; sampledGames: number }>(
      await fetchApp("/api/admin/bots", { token: tok }),
    );
    expect(res.sampledGames).toBe(3);
    expect(res.stats["mnk"]!["9.2"]).toEqual({ games: 2, humanWins: 1, botWins: 1, draws: 0 });
    expect(res.stats["mnk"]!["9.3"]).toEqual({ games: 1, humanWins: 0, botWins: 0, draws: 1 });
  });

  it("aggregateBotStats: cá ngựa nhiều bot cùng mức tính một lần; dữ liệu hỏng bị bỏ qua", () => {
    const stats = aggregateBotStats([
      {
        game_id: "ludo",
        seats: JSON.stringify([{ userId: "u", botLevel: null }, { userId: null, botLevel: 1 }, { userId: null, botLevel: 1 }, { userId: null, botLevel: 3 }]),
        result: JSON.stringify({ returns: [0, 1, 0, 0] }),
      },
      { game_id: "ludo", seats: "not json", result: "{}" },
      { game_id: "ludo", seats: "[]", result: JSON.stringify({ returns: [1] }) },
    ]);
    expect(stats["ludo"]!["9.1"]).toEqual({ games: 1, humanWins: 0, botWins: 1, draws: 0 });
    expect(stats["ludo"]!["9.3"]).toEqual({ games: 1, humanWins: 0, botWins: 0, draws: 1 });
  });

  it("aggregateBotStats: tính theo phiên bản ghi trong ván, không theo mức", () => {
    const game = (botLevel: number, botVersion: string | null, returns: number[]) => ({
      game_id: "mnk",
      seats: JSON.stringify([{ botLevel: null }, { botLevel, botVersion }]),
      result: JSON.stringify({ returns }),
    });
    const stats = aggregateBotStats([game(1, "9.3", [-1, 1]), game(3, "9.3", [1, -1]), game(3, null, [0, 0])]);
    expect(stats["mnk"]).toEqual({ "9.3": { games: 3, humanWins: 1, botWins: 1, draws: 1 } });
  });
});

describe("/api/me isAdmin", () => {
  it("chỉ true với email đã xác minh nằm trong ADMIN_EMAILS", async () => {
    const { fetchApp } = setup();
    const adminTok = await makeUser("a1", "Sếp", "boss@example.com");
    const userTok = await makeUser("u1", "An", "an@example.com");
    const fakeTok = await makeUser("u2", "Giả", "second@example.com", false);
    const isAdmin = async (token: string) => (await json<{ user: { isAdmin: boolean } }>(await fetchApp("/api/me", { token }))).user.isAdmin;
    expect(await isAdmin(adminTok)).toBe(true);
    expect(await isAdmin(userTok)).toBe(false);
    expect(await isAdmin(fakeTok)).toBe(false);
  });
});
