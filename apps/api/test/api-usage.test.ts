/** Trang khoá API trên web: đổi tên, lần dùng gần nhất, mức dùng và phiên ván của chính người đăng nhập. */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { expectContract } from "./v1/openapi";

const { fetchApp } = makeApp();
const DAY_MS = 86_400_000;

beforeEach(async () => {
  await clearDb();
  await env.DB.prepare("DELETE FROM game_master_user_bans").run();
  for (const id of ["u1", "u2"]) {
    await insertUser(id);
    await insertSession(id, `tok-${id}`, Date.now() + 3600_000);
  }
});

interface Options {
  user?: "u1" | "u2" | null;
  headers?: Record<string, string>;
  body?: unknown;
}

async function call(method: string, path: string, { user = "u1", headers = {}, body }: Options = {}) {
  const res = await fetchApp(path, {
    method,
    headers: { Origin: ORIGIN, ...(user ? { Cookie: `gm_session=tok-${user}` } : {}), ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
  return { status: res.status, headers: res.headers, body: await expectContract(method, path, res) };
}

const createKey = async (user: "u1" | "u2" = "u1") =>
  (await call("POST", "/api/me/api-keys", { user, body: { name: "Máy chủ" } })).body as { key: string; apiKey: { id: string } };
const bearer = (key: string) => ({ user: null, headers: { Authorization: `Bearer ${key}`, Origin: "" } });
const newSession = async (key: string) =>
  (await call("POST", "/api/v1/sessions", { ...bearer(key), body: { game: "mnk", preset: "tictactoe" } })).body.session_id as string;
const keysOf = async (user: "u1" | "u2" = "u1") => (await call("GET", "/api/me/api-keys", { user })).body.apiKeys;

describe("lần dùng gần nhất", () => {
  it("chưa dùng là null; gọi /api/v1 thì ghi lại, không ghi dày hơn mỗi phút", async () => {
    const { key, apiKey } = await createKey();
    expect((await keysOf())[0].lastUsedAt).toBeNull();

    const before = Date.now();
    await call("GET", "/api/v1/games", bearer(key));
    const first = (await keysOf())[0].lastUsedAt;
    expect(first).toBeGreaterThanOrEqual(before);

    const set = (at: number) => env.DB.prepare("UPDATE game_master_api_keys SET last_used_at = ? WHERE id = ?").bind(at, apiKey.id).run();
    const recent = Date.now() - 30_000;
    await set(recent);
    await call("GET", "/api/v1/games", bearer(key));
    expect((await keysOf())[0].lastUsedAt).toBe(recent);

    await set(Date.now() - 61_000);
    await call("GET", "/api/v1/games", bearer(key));
    expect((await keysOf())[0].lastUsedAt).toBeGreaterThanOrEqual(before);
  });

  it("chỉ khoá được dùng mới đổi; tài khoản bị khoá không tính", async () => {
    const used = await createKey();
    await createKey("u2");
    await call("GET", "/api/v1/games", bearer(used.key));
    expect((await keysOf("u2"))[0].lastUsedAt).toBeNull();

    const other = await createKey("u2");
    await env.DB.prepare("INSERT INTO game_master_user_bans (user_id, reason, banned_by, created_at) VALUES ('u2', NULL, 'x', 0)").run();
    expect((await call("GET", "/api/v1/games", bearer(other.key))).status).toBe(403);
    const { results } = await env.DB.prepare("SELECT last_used_at FROM game_master_api_keys WHERE user_id = 'u2'").all();
    expect(results.every((r) => r["last_used_at"] === null)).toBe(true);
  });
});

describe("PATCH /api/me/api-keys/:id", () => {
  it("đổi tên, giữ nguyên khoá", async () => {
    const { key, apiKey } = await createKey();
    const res = await call("PATCH", `/api/me/api-keys/${apiKey.id}`, { body: { name: "  Tên mới  " } });
    expect(res.status).toBe(200);
    expect(res.body.apiKey).toMatchObject({ id: apiKey.id, name: "Tên mới" });
    expect((await keysOf())[0].name).toBe("Tên mới");
    expect((await call("GET", "/api/v1/games", bearer(key))).status).toBe(200);
  });

  it("chỉ đổi được khoá của mình; kiểm đăng nhập, Origin và tên", async () => {
    const { key, apiKey } = await createKey();
    const path = `/api/me/api-keys/${apiKey.id}`;
    const body = { name: "x" };
    expect((await call("PATCH", path, { user: "u2", body })).status).toBe(404);
    expect((await call("PATCH", path, { user: null, body })).status).toBe(401);
    expect((await call("PATCH", path, { ...bearer(key), headers: { Authorization: `Bearer ${key}`, Origin: ORIGIN }, body })).status).toBe(401);
    expect((await call("PATCH", path, { headers: { Origin: "https://evil.test" }, body })).body.error.code).toBe("bad_origin");
    expect((await call("PATCH", path, { body: "{" })).body.error.code).toBe("invalid_json");
    for (const bad of [{}, { name: " " }, { name: "x".repeat(41) }, { name: "a\nb" }, { name: "x", la: 1 }]) {
      expect((await call("PATCH", path, { body: bad })).body.error.code).toBe("invalid_request");
    }
    expect((await keysOf())[0].name).toBe("Máy chủ");
  });

  it("chịu giới hạn tần suất ghi", async () => {
    const limited = createApp({ rateLimits: { default: { limit: 1, windowSeconds: 3600 } }, now: () => 0 });
    const send = () =>
      limited.fetch(
        new Request(`${ORIGIN}/api/me/api-keys/none`, {
          method: "PATCH",
          headers: { Origin: ORIGIN, Cookie: "gm_session=tok-u1" },
          body: JSON.stringify({ name: "x" }),
        }),
        env,
      );
    expect((await send()).status).toBe(404);
    expect((await send()).status).toBe(429);
  });
});

describe("GET /api/me/api-usage", () => {
  it("bảy ngày gần nhất (hôm nay trước), ngày không dùng là 0, chỉ của mình", async () => {
    const { key } = await createKey();
    await createKey("u2");
    const today = Math.floor(Date.now() / DAY_MS);
    const add = (user: string, day: number, calls: number, credits: number) =>
      env.DB.prepare("INSERT INTO game_master_api_usage (user_id, day, calls, credits) VALUES (?, ?, ?, ?)")
        .bind(user, day, calls, credits)
        .run();
    await add("u1", today - 2, 40, 7);
    await add("u1", today - 7, 99, 99);
    await add("u2", today - 1, 500, 50);
    await call("GET", "/api/v1/games", bearer(key));

    const { status, body } = await call("GET", "/api/me/api-usage");
    expect(status).toBe(200);
    expect(body.limits).toEqual({ calls: 5000, credits: 1000 });
    expect(body.resetsAt).toBe((today + 1) * DAY_MS);
    const date = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
    expect(body.days).toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((ago) => ({
        date: date(today - ago),
        calls: ago === 0 ? 1 : ago === 2 ? 40 : 0,
        credits: ago === 2 ? 7 : 0,
      })),
    );
  });

  it("cần phiên đăng nhập; khoá API không xem được", async () => {
    const { key } = await createKey();
    expect((await call("GET", "/api/me/api-usage", { user: null })).status).toBe(401);
    expect((await call("GET", "/api/me/api-usage", bearer(key))).status).toBe(401);
  });
});

describe("/api/me/api-sessions", () => {
  it("liệt kê và xoá phiên của mình, không lộ thế cờ; không tính vào hạn mức gọi", async () => {
    const { key } = await createKey();
    const id = await newSession(key);
    const listed = await call("GET", "/api/me/api-sessions");
    expect(listed.body).toEqual({
      maxSessions: 10,
      sessions: [{ id, gameId: "mnk", ply: 0, terminal: false, createdAt: expect.any(Number), expiresAt: expect.any(Number) }],
    });

    const calls = async () => (await call("GET", "/api/me/api-usage")).body.days[0].calls;
    const before = await calls();
    expect((await call("DELETE", `/api/me/api-sessions/${id}`)).status).toBe(204);
    expect((await call("DELETE", `/api/me/api-sessions/${id}`)).status).toBe(404);
    expect((await call("GET", "/api/me/api-sessions")).body.sessions).toEqual([]);
    expect(await calls()).toBe(before);
    expect((await call("GET", `/api/v1/sessions/${id}`, bearer(key))).status).toBe(404);
  });

  it("người khác không thấy và không xoá được", async () => {
    const { key } = await createKey();
    const id = await newSession(key);
    expect((await call("GET", "/api/me/api-sessions", { user: "u2" })).body.sessions).toEqual([]);
    expect((await call("DELETE", `/api/me/api-sessions/${id}`, { user: "u2" })).status).toBe(404);
    expect((await call("GET", `/api/v1/sessions/${id}`, bearer(key))).status).toBe(200);
  });

  it("phiên hết hạn không hiện; cần đăng nhập và đúng Origin", async () => {
    const { key } = await createKey();
    const id = await newSession(key);
    const path = `/api/me/api-sessions/${id}`;
    expect((await call("GET", "/api/me/api-sessions", { user: null })).status).toBe(401);
    expect((await call("DELETE", path, { user: null })).status).toBe(401);
    expect((await call("DELETE", path, { headers: { Origin: "https://evil.test" } })).body.error.code).toBe("bad_origin");
    await env.DB.prepare("UPDATE game_master_api_sessions SET expires_at = 1 WHERE id = ?").bind(id).run();
    expect((await call("GET", "/api/me/api-sessions")).body.sessions).toEqual([]);
    expect((await call("DELETE", path)).status).toBe(404);
  });
});
