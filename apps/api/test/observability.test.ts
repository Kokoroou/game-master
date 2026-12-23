/** Sổ đếm lỗi máy chủ và `GET /api/admin/observability`. */
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import worker, { createApp } from "../src";
import { errorCode, MAX_COUNT, MAX_KEYS_PER_DAY, purgeErrors, recordError } from "../src/admin/errorLog";
import { handleV1 } from "../src/v1/adapters/cloudflare";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

const DAY_MS = 86_400_000;
const app = createApp();

interface Row {
  day: number;
  source: string;
  route: string;
  code: string;
  status: number;
  count: number;
  last_at: number;
}

const rows = async () =>
  (await env.DB.prepare("SELECT * FROM game_master_error_counts ORDER BY day, route, code").all<Row>()).results;

/** D1 mà mọi câu lệnh khớp `match` đều hỏng; câu khác đi vào database thật. */
function brokenDb(match: RegExp): D1Database {
  return new Proxy(env.DB, {
    get(db, key) {
      if (key === "prepare") {
        return (sql: string) => {
          if (match.test(sql)) throw new Error("D1_ERROR: secret detail alice@example.com");
          return db.prepare(sql);
        };
      }
      const value = Reflect.get(db, key);
      return typeof value === "function" ? value.bind(db) : value;
    },
  });
}

async function observability(token: string | null = "tok-boss") {
  const res = await app.fetch(
    new Request(`${ORIGIN}/api/admin/observability`, { headers: token ? { Cookie: `gm_session=${token}` } : {} }),
    { ...env, ADMIN_EMAILS: "boss@example.com" },
  );
  return { status: res.status, body: (await res.json()) as any };
}

beforeEach(async () => {
  await clearDb();
  await env.DB.prepare("DELETE FROM game_master_error_counts").run();
  await insertUser("boss", "boss");
  await insertSession("boss", "tok-boss", Date.now() + DAY_MS);
  await env.DB.prepare(
    "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', 'g', 'boss', 'boss@example.com', 1, 0)",
  ).run();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("ghi lỗi", () => {
  it("5xx chỉ lưu mẫu đường dẫn và nhóm lỗi, không lưu nội dung hay đường dẫn thật", async () => {
    const res = await app.fetch(
      new Request(`${ORIGIN}/api/games/abc-private-id?token=hunter2`),
      { ...env, DB: brokenDb(/FROM game_master_games/) },
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: "internal_error", message: "Lỗi máy chủ." } });
    const stored = await rows();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ source: "http", route: "GET /api/games/:id", code: "d1_error", status: 500, count: 1 });
    expect(JSON.stringify(stored)).not.toMatch(/private|hunter2|alice|secret/);
  });

  it("lỗi của /api/v1 lưu mẫu đường dẫn bên trong", async () => {
    const res = await handleV1(
      new Request(`${ORIGIN}/api/v1/sessions/s-123`, { headers: { Authorization: `Bearer gmk_${"a".repeat(43)}` } }),
      brokenDb(/api_keys/),
    );
    expect(res.status).toBe(500);
    // Sổ lỗi cũng đi qua database hỏng, nhưng câu của nó không khớp nên ghi được.
    expect((await rows()).map((r) => [r.route, r.code])).toEqual([["GET /api/v1/sessions/:id", "d1_error"]]);
  });

  it("4xx không ghi; ghi sổ hỏng không đổi phản hồi", async () => {
    expect((await app.fetch(new Request(`${ORIGIN}/api/admin/observability`), env)).status).toBe(401);
    expect(await rows()).toEqual([]);
    const res = await app.fetch(new Request(`${ORIGIN}/api/games/x`), { ...env, DB: brokenDb(/game_master_(games|error_counts)/) });
    expect(res.status).toBe(500);
    expect(await rows()).toEqual([]);
  });

  it("cron hỏng được đếm theo tên việc và lần chạy vẫn báo lỗi", async () => {
    const ctx = createExecutionContext();
    const waits: Promise<unknown>[] = [];
    vi.spyOn(console, "log").mockImplementation(() => {});
    await worker.scheduled(
      {} as ScheduledController,
      { ...env, DB: brokenDb(/api_sessions/) },
      { ...ctx, waitUntil: (p: Promise<unknown>) => void waits.push(p) } as ExecutionContext,
    );
    const done = await Promise.allSettled(waits);
    await waitOnExecutionContext(ctx);
    expect(done.map((d) => d.status)).toEqual(["fulfilled", "rejected", "fulfilled", "fulfilled"]);
    expect((await rows()).map((r) => [r.source, r.route, r.code, r.status])).toEqual([["cron", "purge v1", "d1_error", 0]]);
  });

  it("số đếm và số dòng mỗi ngày có trần; quá trần không ghi thêm", async () => {
    const e = { source: "http" as const, route: "GET /a", code: "Error", status: 500 };
    const now = Date.now();
    for (let i = 0; i < MAX_COUNT + 5; i++) await recordError(env.DB, e, now);
    expect((await rows())[0]!.count).toBe(MAX_COUNT);
    for (let i = 0; i < MAX_KEYS_PER_DAY + 5; i++) await recordError(env.DB, { ...e, code: `E${i}` }, now);
    expect(await rows()).toHaveLength(MAX_KEYS_PER_DAY);
    await recordError(env.DB, e, now + DAY_MS);
    expect(await rows()).toHaveLength(MAX_KEYS_PER_DAY + 1);
  });

  it("nhóm lỗi không mang thông báo", () => {
    expect(errorCode(new TypeError("alice@example.com"))).toBe("TypeError");
    expect(errorCode(Object.assign(new Error("x"), { name: "bad name a@b.c" }))).toBe("Error");
    expect(errorCode("chuỗi")).toBe("Error");
  });
});

describe("GET /api/admin/observability", () => {
  const e = { source: "http" as const, route: "GET /api/me", code: "Error", status: 500 };

  it("chỉ admin", async () => {
    await insertUser("u1");
    await insertSession("u1", "tok-u1", Date.now() + DAY_MS);
    expect((await observability(null)).status).toBe(401);
    expect((await observability("tok-u1")).status).toBe(403);
  });

  it("tổng theo cửa sổ, dòng mới nhất trước, dung lượng database; dòng quá hạn bị xoá", async () => {
    const now = Date.now();
    for (const ago of [0, 0, 3, 20, 30]) await recordError(env.DB, e, now - ago * DAY_MS);
    const { status, body } = await observability();
    expect(status).toBe(200);
    expect(body.errors).toMatchObject({ today: 2, week: 3, month: 4, atLeast: false, totalRows: 3 });
    expect(body.errors.rows[0]).toMatchObject({ route: "GET /api/me", code: "Error", status: 500, count: 2, capped: false });
    expect(body.databaseBytes).toBeGreaterThan(0);
    expect(await purgeErrors(env.DB, now)).toBe(1);
    expect(await rows()).toHaveLength(3);
  });

  it("chạm trần thì báo tổng là số tối thiểu", async () => {
    for (let i = 0; i < MAX_COUNT; i++) await recordError(env.DB, e);
    const { body } = await observability();
    expect(body.errors).toMatchObject({ today: MAX_COUNT, atLeast: true });
    expect(body.errors.rows[0].capped).toBe(true);
  });
});
