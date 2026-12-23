/** Số liệu tổng quan của trang quản trị: quyền và cách đếm theo ngày UTC. */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

const DAY_MS = 86_400_000;
const SESSION_TTL_MS = 30 * DAY_MS;
const app = createApp();

/** Đầu ngày UTC, `ago` ngày trước hôm nay. */
const dayStart = (ago = 0) => (Math.floor(Date.now() / DAY_MS) - ago) * DAY_MS;
const today = () => Math.floor(Date.now() / DAY_MS);
const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();

async function addUser(id: string, createdAt: number) {
  await insertUser(id, id);
  await run("UPDATE game_master_users SET created_at = ? WHERE id = ?", createdAt, id);
}

/** Phiên tạo từ `createdAt`, được gia hạn lần cuối lúc `refreshedAt`. */
async function session(user: string, token: string, createdAt: number, refreshedAt = createdAt) {
  await insertSession(user, token, refreshedAt + SESSION_TTL_MS);
  await run("UPDATE game_master_sessions SET created_at = ? WHERE user_id = ?", createdAt, user);
}

const archived = (id: string, user: string, game: string, createdAt: number) =>
  run(
    `INSERT INTO game_master_archived_games (id, user_id, game_id, variant, players, move_count, notation, source, created_at, expires_at)
     VALUES (?, ?, ?, '{}', 2, 1, 'x', 'play', ?, ?)`,
    id, user, game, createdAt, createdAt + 7 * DAY_MS,
  );

/** Dòng sổ kết quả của một ván web đã xong. */
const finished = (id: string, game: string, endedAt: number, source = "archive") =>
  run(
    `INSERT INTO game_master_match_results (source, source_id, game_id, variant, spec_hash, seed, players, end_reason, move_count,
       verified, ended_at, recorded_at) VALUES (?, ?, ?, '{}', 'h', '1', 2, 'rules', 5, 0, ?, ?)`,
    source, id, game, endedAt, endedAt,
  );

async function match(id: string, game: string, status: string, createdAt: number, seats: [string, number][]) {
  await run(
    `INSERT INTO game_master_matches (id, game_id, variant, spec_hash, players, seed, invite_code, status, state, moves, created_by, created_at, updated_at)
     VALUES (?, ?, '{}', 'h', 2, '1', ?, ?, '{}', '[]', ?, ?, ?)`,
    id, game, id, status, seats[0]![0], createdAt, Date.now(),
  );
  for (const [i, [user, joinedAt]] of seats.entries()) {
    await run("INSERT INTO game_master_match_seats (match_id, seat, user_id, joined_at) VALUES (?, ?, ?, ?)", id, i, user, joinedAt);
  }
}

const usage = (user: string, day: number, calls: number, credits: number) =>
  run("INSERT INTO game_master_api_usage (user_id, day, calls, credits) VALUES (?, ?, ?, ?)", user, day, calls, credits);

async function overview(token: string | null = "tok-boss") {
  const res = await app.fetch(
    new Request(`${ORIGIN}/api/admin/overview`, { headers: token ? { Cookie: `gm_session=${token}` } : {} }),
    { ...env, ADMIN_EMAILS: "boss@example.com" },
  );
  return { status: res.status, body: (await res.json()) as any };
}

beforeEach(async () => {
  await clearDb();
  // Admin là tài khoản cũ; phiên đăng nhập hôm nay của họ tính vào số người đang hoạt động.
  await addUser("boss", dayStart(100));
  await session("boss", "tok-boss", Date.now());
  await run(
    "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', 'g', 'boss', 'boss@example.com', 1, 0)",
  );
});

describe("GET /api/admin/overview", () => {
  it("chưa đăng nhập → 401, người thường → 403, không lộ số liệu", async () => {
    await addUser("u1", Date.now());
    await session("u1", "tok-u1", Date.now());
    for (const [token, status] of [[null, 401], ["tok-u1", 403]] as const) {
      const res = await overview(token);
      expect(res.status).toBe(status);
      expect(Object.keys(res.body)).toEqual(["error"]);
    }
  });

  it("chưa có gì thì mọi số là 0", async () => {
    const { status, body } = await overview();
    expect(status).toBe(200);
    expect(body.users).toEqual({ total: 1, new: { today: 0, week: 0, month: 0 }, active: { today: 1, week: 1 } });
    expect(body.games).toEqual([]);
    expect(body.api.days).toHaveLength(7);
    expect(body.api.openSessions).toBe(0);
    expect(body.quota).toEqual({ used: 0, near: 0, exhausted: 0 });
    expect(body.since).toEqual({ today: dayStart(0), week: dayStart(6), month: dayStart(29) });
  });

  it("người dùng mới theo hôm nay, 7 ngày, 30 ngày", async () => {
    await addUser("today", dayStart(0));
    await addUser("week", dayStart(6));
    await addUser("month", dayStart(6) - 1);
    await addUser("old", dayStart(29) - 1);
    const { body } = await overview();
    expect(body.users.total).toBe(5);
    expect(body.users.new).toEqual({ today: 1, week: 2, month: 3 });
  });

  it("người đang hoạt động: mỗi người một lần, từ đăng nhập, gia hạn phiên, ván, ghế ván trực tuyến và API", async () => {
    const old = dayStart(60);
    for (const id of ["login", "refresh", "saved", "seat", "host", "api", "submit", "idle"]) await addUser(id, old);
    await session("login", "t-login", dayStart(0));
    await session("refresh", "t-refresh", old, dayStart(3));
    await archived("g1", "saved", "mnk", dayStart(0));
    await archived("g2", "saved", "mnk", dayStart(2));
    // Ghế vào hôm nay tính cho người vào; người tạo ván từ lâu không được tính chỉ vì ván vừa có nước mới.
    await match("m1", "ludo", "active", old, [["host", old], ["seat", dayStart(0)]]);
    await usage("api", today() - 1, 3, 0);
    await run(
      "INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, created_by, created_at) VALUES ('p', 'mnk', 'h', '1', 2, '[]', '{}', 'submit', ?)",
      dayStart(5),
    );
    await usage("idle", today() - 7, 3, 0);
    const { body } = await overview();
    // Hôm nay: boss, login, saved, seat. 7 ngày: thêm refresh, api, submit.
    expect(body.users.active).toEqual({ today: 4, week: 7 });
  });

  it("ván theo game: ván web đã xong theo sổ (kể cả đã hết hạn lịch sử) và ván trực tuyến đã bắt đầu", async () => {
    await addUser("u1", dayStart(60));
    await addUser("u2", dayStart(60));
    await finished("a", "mnk", dayStart(0));
    await finished("b", "mnk", dayStart(6), "record");
    await finished("expired", "mnk", dayStart(20));
    await finished("old", "mnk", dayStart(29) - 1);
    await finished("h", "harvest", dayStart(1));
    // Còn trong lịch sử nhưng chưa xong (không có trong sổ): không đếm.
    await archived("open", "u1", "mnk", dayStart(0));
    await match("m1", "ludo", "finished", dayStart(2), [["u1", dayStart(2)], ["u2", dayStart(2)]]);
    await match("m2", "ludo", "active", dayStart(20), [["u1", dayStart(20)], ["u2", dayStart(20)]]);
    await match("m3", "ludo", "waiting", dayStart(0), [["u1", dayStart(0)]]);
    await match("m4", "ludo", "finished", dayStart(40), [["u1", dayStart(40)], ["u2", dayStart(40)]]);
    const { body } = await overview();
    expect(body.games).toEqual([
      { gameId: "mnk", saved: { today: 1, week: 2, month: 3 }, online: { week: 0, month: 0 } },
      { gameId: "harvest", saved: { today: 0, week: 1, month: 1 }, online: { week: 0, month: 0 } },
      { gameId: "ludo", saved: { today: 0, week: 0, month: 0 }, online: { week: 1, month: 2 } },
    ]);
  });

  it("API: tổng theo ngày, phiên đang mở và tài khoản gần hoặc hết hạn mức hôm nay", async () => {
    for (const id of ["low", "near", "full", "custom", "yesterday"]) await addUser(id, dayStart(60));
    await usage("low", today(), 10, 1);
    await usage("near", today(), 4000, 0);
    await usage("full", today(), 1, 1000);
    await usage("custom", today(), 10, 0);
    await usage("yesterday", today() - 1, 5000, 1000);
    await run("INSERT INTO game_master_api_quotas (user_id, daily_calls, daily_credits, updated_by, updated_at) VALUES ('custom', 10, NULL, 'boss', 0)");
    const { body } = await overview();
    expect(body.quota).toEqual({ used: 4, near: 1, exhausted: 2 });
    expect(body.api.days[0]).toMatchObject({ calls: 4021, credits: 1001 });
    expect(body.api.days[1]).toMatchObject({ calls: 5000, credits: 1000 });
  });
});
