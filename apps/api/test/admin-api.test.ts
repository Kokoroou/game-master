/** Quản lý API tích hợp từ trang quản trị: quyền, mức dùng, khoá và phiên của một người, hạn mức riêng. */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src";
import { sha256Hex } from "../src/crypto";
import { d1UsageStore } from "../src/v1/adapters/cloudflare/stores";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

const DAY_MS = 86_400_000;
const app = createApp();

beforeEach(async () => {
  await clearDb();
  await env.DB.prepare("DELETE FROM game_master_admin_audit").run();
  await env.DB.prepare("DELETE FROM game_master_user_bans").run();
  for (const [id, email] of [
    ["a1", "boss@example.com"],
    ["u1", "an@example.com"],
    ["u2", "binh@example.com"],
    ["u3", "chua-dung@example.com"],
  ] as const) {
    await insertUser(id, id);
    await insertSession(id, `tok-${id}`, Date.now() + 3600_000);
    await env.DB.prepare(
      "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?, ?, ?, 1, 0)",
    )
      .bind(`g-${id}`, id, email)
      .run();
  }
});

interface Options {
  as?: "a1" | "u1" | "u2" | null;
  body?: unknown;
  headers?: Record<string, string>;
}

async function call(method: string, path: string, { as = "a1", body, headers = {} }: Options = {}) {
  const res = await app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { Origin: ORIGIN, ...(as ? { Cookie: `gm_session=tok-${as}` } : {}), ...headers },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    }),
    { ...env, ADMIN_EMAILS: "boss@example.com" },
  );
  const json = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  return { status: res.status, headers: res.headers, body: json as any };
}

const createKey = async (user: "a1" | "u1" | "u2") =>
  (await call("POST", "/api/me/api-keys", { as: user, body: { name: `Khoá ${user}` } })).body as { key: string; apiKey: { id: string } };
const v1 = (key: string, method: string, path: string, body?: unknown) =>
  call(method, `/api/v1${path}`, { as: null, body, headers: { Authorization: `Bearer ${key}` } });
const newSession = async (key: string) =>
  (await v1(key, "POST", "/sessions", { game: "mnk", preset: "tictactoe" })).body.session_id as string;
const setQuota = (id: string, dailyCalls: number | null, dailyCredits: number | null) =>
  call("PUT", `/api/admin/users/${id}/api-quota`, { body: { dailyCalls, dailyCredits } });
const count = async (table: string) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM game_master_${table}`).first<{ n: number }>())!.n;
const audit = async () =>
  (await env.DB.prepare("SELECT action, target_id, details FROM game_master_admin_audit ORDER BY id").all<{ action: string; target_id: string; details: string }>())
    .results.map((r) => ({ action: r.action, target: r.target_id, details: JSON.parse(r.details) }));
const today = () => Math.floor(Date.now() / DAY_MS);
const addUsage = (user: string, day: number, calls: number, credits: number) =>
  env.DB.prepare("INSERT INTO game_master_api_usage (user_id, day, calls, credits) VALUES (?, ?, ?, ?)").bind(user, day, calls, credits).run();

describe("quyền", () => {
  it("chưa đăng nhập → 401, không phải admin → 403, khoá API của admin không thay được phiên; không có gì bị ghi", async () => {
    const mine = await createKey("u2");
    const session = await newSession(mine.key);
    const adminKey = await createKey("a1");
    const routes = [
      ["GET", "/api/admin/api-usage", undefined],
      ["GET", "/api/admin/users/u2/api", undefined],
      ["DELETE", `/api/admin/users/u2/api-keys/${mine.apiKey.id}`, undefined],
      ["DELETE", `/api/admin/users/u2/api-sessions/${session}`, undefined],
      ["PUT", "/api/admin/users/u2/api-quota", { dailyCalls: 0, dailyCredits: 0 }],
    ] as const;
    for (const [method, path, body] of routes) {
      expect((await call(method, path, { as: null, body })).status, `${method} ${path}`).toBe(401);
      for (const as of ["u1", "u2"] as const) expect((await call(method, path, { as, body })).status, `${as} ${method} ${path}`).toBe(403);
      const bearer = { Authorization: `Bearer ${adminKey.key}` };
      expect((await call(method, path, { as: null, body, headers: bearer })).status).toBe(401);
      if (method !== "GET") {
        const res = await call(method, path, { body, headers: { Origin: "https://evil.test" } });
        expect(res.body.error.code).toBe("bad_origin");
      }
    }
    expect(await count("api_keys")).toBe(2);
    expect(await count("api_sessions")).toBe(1);
    expect(await count("api_quotas")).toBe(0);
    expect(await count("admin_audit")).toBe(0);
  });
});

describe("GET /api/admin/api-usage", () => {
  it("tổng theo ngày, từng tài khoản (cả admin), sắp theo mức dùng, chỉ tài khoản có dính API", async () => {
    const boss = await createKey("a1");
    await newSession(boss.key);
    await createKey("u1");
    await addUsage("u1", today(), 40, 7);
    await addUsage("u2", today(), 3, 900);
    await addUsage("u1", today() - 1, 10, 1);
    await addUsage("u2", today() - 1, 5, 2);

    const { status, body } = await call("GET", "/api/admin/api-usage");
    expect(status).toBe(200);
    expect(body.defaults).toEqual({ calls: 5000, credits: 1000 });
    expect(body.resetsAt).toBe((today() + 1) * DAY_MS);
    expect(body.system.openSessions).toBe(1);
    expect(body.system.days).toHaveLength(7);
    expect(body.system.days[0]).toMatchObject({ calls: 44, credits: 907 });
    expect(body.system.days[1]).toMatchObject({ calls: 15, credits: 3 });
    expect(body.total).toBe(3);
    expect(body.items.map((u: any) => u.id)).toEqual(["u1", "u2", "a1"]);
    expect(body.items[0]).toEqual({
      id: "u1",
      displayName: "u1",
      emails: ["an@example.com"],
      isAdmin: false,
      keys: 1,
      openSessions: 0,
      calls: 40,
      credits: 7,
      limits: { calls: 5000, credits: 1000 },
      left: { calls: 4960, credits: 993 },
      custom: false,
    });
    expect(body.items[2]).toMatchObject({ isAdmin: true, calls: 1, openSessions: 1 });

    const ids = async (query: string) => (await call("GET", `/api/admin/api-usage?${query}`)).body.items.map((u: any) => u.id);
    expect(await ids("sort=credits")).toEqual(["u2", "u1", "a1"]);
    expect(await ids("sort=sessions")).toEqual(["a1", "u1", "u2"]);
    expect(await ids("sort=calls&order=asc")).toEqual(["a1", "u2", "u1"]);
    expect(await ids("pageSize=2&page=2")).toEqual(["a1"]);
    expect(await ids("q=BINH%40")).toEqual(["u2"]);
    expect(await ids("q=%25")).toEqual([]);
  });

  it("từ chối tham số ngoài khoảng", async () => {
    for (const query of ["sort=name", "order=x", "page=0", "page=10001", "pageSize=101", `q=${"a".repeat(101)}`]) {
      expect((await call("GET", `/api/admin/api-usage?${query}`)).body.error.code, query).toBe("invalid_query");
    }
  });
});

describe("khoá và phiên của một người", () => {
  it("chỉ trả thông tin mô tả, không có khoá hay mã băm", async () => {
    const mine = await createKey("u1");
    const session = await newSession(mine.key);
    const { status, body } = await call("GET", "/api/admin/users/u1/api");
    expect(status).toBe(200);
    expect(body.user).toEqual({ id: "u1", displayName: "u1", isAdmin: false });
    expect(body.keys).toEqual([
      { id: mine.apiKey.id, name: "Khoá u1", hint: mine.key.slice(-4), createdAt: expect.any(Number), lastUsedAt: expect.any(Number) },
    ]);
    expect(body.sessions).toEqual([
      { id: session, gameId: "mnk", ply: 0, terminal: false, createdAt: expect.any(Number), expiresAt: expect.any(Number) },
    ]);
    expect(body.days).toHaveLength(7);
    expect(body.days[0].calls).toBe(1);
    const text = JSON.stringify(body);
    expect(text).not.toContain(mine.key);
    expect(text).not.toContain(await sha256Hex(mine.key));
    expect((await call("GET", "/api/admin/users/khong-co/api")).status).toBe(404);
  });

  it("thu hồi khoá: khoá ngừng hoạt động, ghi nhật ký một lần; sai chủ → 404", async () => {
    const mine = await createKey("u1");
    const other = await createKey("u2");
    expect((await call("DELETE", `/api/admin/users/u1/api-keys/${other.apiKey.id}`)).status).toBe(404);
    const path = `/api/admin/users/u1/api-keys/${mine.apiKey.id}`;
    expect((await call("DELETE", path)).status).toBe(200);
    expect((await call("DELETE", path)).status).toBe(404);
    expect((await v1(mine.key, "GET", "/games")).status).toBe(401);
    expect((await v1(other.key, "GET", "/games")).status).toBe(200);
    expect(await audit()).toEqual([
      { action: "api-key.revoke", target: "u1", details: { keyId: mine.apiKey.id, name: "Khoá u1", hint: mine.key.slice(-4) } },
    ]);
  });

  it("xoá phiên: ghi nhật ký; phiên hết hạn hoặc của người khác → 404", async () => {
    const mine = await createKey("u1");
    const session = await newSession(mine.key);
    expect((await call("DELETE", `/api/admin/users/u2/api-sessions/${session}`)).status).toBe(404);
    const path = `/api/admin/users/u1/api-sessions/${session}`;
    expect((await call("DELETE", path)).status).toBe(200);
    expect((await call("DELETE", path)).status).toBe(404);
    expect((await v1(mine.key, "GET", `/sessions/${session}`)).status).toBe(404);
    const expired = await newSession(mine.key);
    await env.DB.prepare("UPDATE game_master_api_sessions SET expires_at = 1 WHERE id = ?").bind(expired).run();
    expect((await call("DELETE", `/api/admin/users/u1/api-sessions/${expired}`)).status).toBe(404);
    expect(await audit()).toEqual([{ action: "api-session.delete", target: "u1", details: { sessionId: session, gameId: "mnk", ply: 0 } }]);
  });
});

describe("hạn mức riêng", () => {
  it("/api/v1 áp hạn mức lần gọi riêng; người khác giữ mặc định; bỏ thì trở về", async () => {
    const mine = await createKey("u1");
    const other = await createKey("u2");
    expect((await setQuota("u1", 2, null)).body).toEqual({ override: { calls: 2, credits: null }, limits: { calls: 2, credits: 1000 } });
    const first = await v1(mine.key, "GET", "/games");
    expect(first.headers.get("RateLimit-Limit")).toBe("2");
    expect(first.headers.get("RateLimit-Remaining")).toBe("1");
    expect((await v1(mine.key, "GET", "/games")).status).toBe(200);
    const blocked = await v1(mine.key, "GET", "/games");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("rate_limited");
    expect((await v1(other.key, "GET", "/games")).headers.get("RateLimit-Limit")).toBe("5000");
    expect((await call("GET", "/api/me/api-usage", { as: "u1" })).body.limits).toEqual({ calls: 2, credits: 1000 });
    expect((await call("GET", "/api/admin/api-usage")).body.items[0]).toMatchObject({ custom: true, left: { calls: 0, credits: 1000 } });

    // Nâng quá mặc định cũng được.
    await setQuota("u1", 6000, null);
    expect((await v1(mine.key, "GET", "/games")).headers.get("RateLimit-Limit")).toBe("6000");
    await setQuota("u1", null, null);
    expect(await count("api_quotas")).toBe(0);
    expect((await v1(mine.key, "GET", "/games")).headers.get("RateLimit-Limit")).toBe("5000");
    expect((await audit()).map((a) => a.details)).toEqual([
      { before: { calls: null, credits: null }, after: { calls: 2, credits: null } },
      { before: { calls: 2, credits: null }, after: { calls: 6000, credits: null } },
      { before: { calls: 6000, credits: null }, after: { calls: null, credits: null } },
    ]);
  });

  it("hạn mức 0 chặn ngay lần gọi đầu trong ngày", async () => {
    const mine = await createKey("u1");
    await setQuota("u1", 0, null);
    expect((await v1(mine.key, "GET", "/games")).status).toBe(429);
    expect(await count("api_usage")).toBe(0);
  });

  it("credit: trừ theo hạn mức đưa vào, hoàn được cả khi hạn mức vừa bị hạ", async () => {
    const usage = d1UsageStore(env.DB);
    expect(await usage.chargeCredits("u1", 1, 5, 0)).toBeNull();
    expect(await usage.chargeCredits("u1", 1, 5, 10)).toBe(5);
    expect(await usage.chargeCredits("u1", 1, 6, 10)).toBeNull();
    expect(await usage.chargeCredits("u1", 1, -2, 1)).toBe(3);
  });

  it("chỉ nhận số nguyên 0…1.000.000 hoặc null, đủ hai trường", async () => {
    for (const body of [
      {},
      { dailyCalls: 1 },
      { dailyCalls: -1, dailyCredits: null },
      { dailyCalls: 1.5, dailyCredits: null },
      { dailyCalls: null, dailyCredits: 1_000_001 },
      { dailyCalls: "5", dailyCredits: null },
      { dailyCalls: null, dailyCredits: null, extra: 1 },
    ]) {
      const res = await call("PUT", "/api/admin/users/u1/api-quota", { body });
      expect(res.body.error.code, JSON.stringify(body)).toBe("invalid_body");
    }
    expect((await setQuota("khong-co", 1, 1)).status).toBe(404);
    expect((await setQuota("u1", 1_000_000, 0)).status).toBe(200);
    expect(await count("admin_audit")).toBe(1);
  });
});
