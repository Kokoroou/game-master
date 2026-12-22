/** API v1 và quản lý khoá qua đúng app của Worker: khoá tạo trên web dùng được ở /api/v1, hai cách xác thực không lẫn nhau. */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_API_KEYS } from "../../src/routes/api-keys";
import { purgeV1 } from "../../src/v1/adapters/cloudflare";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "../helpers";
import { expectContract } from "./openapi";

const { fetchApp } = makeApp();

beforeEach(async () => {
  await clearDb();
  for (const id of ["u1", "u2"]) {
    await insertUser(id);
    await insertSession(id, `tok-${id}`, Date.now() + 3600_000);
  }
});

async function web(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetchApp(path, {
    method,
    headers: { Origin: ORIGIN, Cookie: "gm_session=tok-u1", ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
  return { status: res.status, headers: res.headers, body: await expectContract(method, path, res) };
}
const createKey = async (name = "Máy chủ thử", cookie = "gm_session=tok-u1") =>
  (await web("POST", "/api/me/api-keys", { name }, { Cookie: cookie })).body as { key: string; apiKey: { id: string; hint: string } };
const bearer = (key: string) => ({ Authorization: `Bearer ${key}`, Cookie: "", Origin: "" });

describe("/api/me/api-keys", () => {
  it("tạo, liệt kê, thu hồi; khoá đầy đủ chỉ trả một lần và không nằm trong D1", async () => {
    const { key, apiKey } = await createKey(" Máy chủ thử ");
    expect(key).toMatch(/^gmk_[A-Za-z0-9_-]{43}$/);
    expect(apiKey).toMatchObject({ name: "Máy chủ thử", hint: key.slice(-4) });

    const listed = await web("GET", "/api/me/api-keys");
    expect(listed.body).toEqual({ apiKeys: [apiKey] });
    const { results } = await env.DB.prepare("SELECT * FROM game_master_api_keys").all();
    expect(JSON.stringify([results, listed.body])).not.toContain(key.slice(4, -4));

    expect((await web("GET", "/api/v1/games", undefined, bearer(key))).status).toBe(200);
    expect((await web("DELETE", `/api/me/api-keys/${apiKey.id}`)).status).toBe(204);
    expect((await web("GET", "/api/v1/games", undefined, bearer(key))).status).toBe(401);
    expect((await web("DELETE", `/api/me/api-keys/${apiKey.id}`)).status).toBe(404);
  });

  it("chỉ thấy và thu hồi được khoá của mình", async () => {
    const { apiKey, key } = await createKey();
    const other = { Cookie: "gm_session=tok-u2" };
    expect((await web("GET", "/api/me/api-keys", undefined, other)).body).toEqual({ apiKeys: [] });
    expect((await web("DELETE", `/api/me/api-keys/${apiKey.id}`, undefined, other)).status).toBe(404);
    expect((await web("GET", "/api/v1/games", undefined, bearer(key))).status).toBe(200);
  });

  it("cần đăng nhập và đúng Origin; khoá API không quản lý được khoá", async () => {
    const { key } = await createKey();
    expect((await web("GET", "/api/me/api-keys", undefined, bearer(key))).status).toBe(401);
    expect((await web("POST", "/api/me/api-keys", { name: "x" }, { Cookie: "" })).status).toBe(401);
    expect((await web("POST", "/api/me/api-keys", { name: "x" }, { Origin: "https://evil.test" })).body.error.code).toBe("bad_origin");
  });

  it("kiểm tên và trần số khoá", async () => {
    expect((await web("POST", "/api/me/api-keys", "{")).body.error.code).toBe("invalid_json");
    for (const body of [{}, { name: "" }, { name: "  " }, { name: "x".repeat(41) }, { name: 1 }, { name: "a\nb" }, { name: "x", la: 1 }]) {
      const res = await web("POST", "/api/me/api-keys", body);
      expect([res.status, res.body.error.code]).toEqual([400, "invalid_request"]);
    }
    const all = await Promise.all(
      Array.from({ length: MAX_API_KEYS + 2 }, (_, i) => web("POST", "/api/me/api-keys", { name: `k${i}` })),
    );
    expect(all.filter((r) => r.status === 201)).toHaveLength(MAX_API_KEYS);
    expect(all.filter((r) => r.status === 409)).toHaveLength(2);
    await createKey("k", "gm_session=tok-u2");
  });
});

describe("/api/v1 trong Worker", () => {
  it("không nhận cookie, không cần Origin, không bật CORS, không cache", async () => {
    expect((await web("GET", "/api/v1/games")).status).toBe(401);
    const { key } = await createKey();
    const res = await web("POST", "/api/v1/sessions", { game: "mnk" }, { ...bearer(key), Origin: "https://evil.test" });
    expect(res.status).toBe(201);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(res.headers.get("Set-Cookie")).toBeNull();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("phiên thuộc tài khoản: đổi khoá không mất ván; khoá tài khoản thì mọi khoá bị chặn", async () => {
    const a = await createKey("a");
    const b = await createKey("b");
    const { body } = await web("POST", "/api/v1/sessions", { game: "mnk" }, bearer(a.key));
    await web("DELETE", `/api/me/api-keys/${a.apiKey.id}`);
    expect((await web("GET", `/api/v1/sessions/${body.session_id}`, undefined, bearer(b.key))).status).toBe(200);
    await env.DB.prepare("INSERT INTO game_master_user_bans (user_id, created_at) VALUES ('u1', 0)").run();
    expect((await web("GET", "/api/v1/games", undefined, bearer(b.key))).body.error.code).toBe("account_locked");
  });

  it("đường dẫn lạ trả 404 JSON, không rơi xuống các route khác của /api", async () => {
    const { key } = await createKey();
    const res = await fetchApp("/api/v1/khong-co", { headers: bearer(key) });
    expect([res.status, await res.json()]).toEqual([404, { error: { code: "not_found", message: "Không tìm thấy." } }]);
  });

  it("không tính vào giới hạn tần suất của web", async () => {
    const { key } = await createKey();
    const count = async () => (await env.DB.prepare("SELECT COALESCE(SUM(count), 0) AS n FROM game_master_rate_limits").first<{ n: number }>())!.n;
    const before = await count();
    await web("POST", "/api/v1/sessions", { game: "mnk" }, bearer(key));
    expect(await count()).toBe(before);
  });

  it("cron xoá phiên hết hạn và bộ đếm cũ", async () => {
    const { key } = await createKey();
    await web("POST", "/api/v1/sessions", { game: "mnk" }, bearer(key));
    expect(await purgeV1(env.DB)).toEqual({ apiSessions: 0, apiUsage: 0 });
    expect(await purgeV1(env.DB, Date.now() + 9 * 24 * 3600_000)).toEqual({ apiSessions: 1, apiUsage: 1 });
  });
});
