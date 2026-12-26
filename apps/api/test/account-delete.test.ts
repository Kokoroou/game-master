import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { DELETED_EMAIL, deleteAccount, deleteAccounts, USER_COLUMNS } from "../src/account-delete";
import { createApp } from "../src";
import { purgeGameHistory, RETENTION_MS } from "../src/results";
import { clearDb, FakeProvider, insertSession, insertUser, ORIGIN } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;
const db = () => env.DB;

beforeEach(async () => {
  await clearDb();
  for (const t of ["admin_audit", "app_config", "user_bans", "bot_ratings", "bot_uploads"]) await db().prepare(`DELETE FROM game_master_${t}`).run();
});

const app = createApp({ providers: () => ({ google: new FakeProvider("google") }) });
function call(method: string, path: string, token?: string, body?: unknown) {
  const headers = new Headers({ Origin: ORIGIN, "Content-Type": "application/json" });
  if (token) headers.set("Cookie", `gm_session=${token}`);
  return app.fetch(new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), {
    ...env,
    ADMIN_EMAILS: "boss@example.com,second@example.com",
  });
}
const code = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

const run = (sql: string, ...binds: unknown[]) => db().prepare(sql).bind(...binds).run();
const all = async <T = Record<string, unknown>>(sql: string, ...binds: unknown[]) => (await db().prepare(sql).bind(...binds).all<T>()).results;

async function makeUser(id: string, name: string, email: string): Promise<string> {
  await insertUser(id, name);
  await run(
    "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?, ?, ?, 1, 0)",
    `g-${id}`,
    id,
    email,
  );
  const token = `tok-${id}`;
  await insertSession(id, token, Date.now() + 30 * DAY);
  return token;
}

const ban = (id: string, by = "boss", at = 0) =>
  run("INSERT INTO game_master_user_bans (user_id, reason, banned_by, created_at) VALUES (?, 'spam', ?, ?)", id, by, at);

const seats = (...ids: (string | null)[]) => JSON.stringify(ids.map((userId) => ({ userId, botLevel: null })));

const game = (id: string, createdBy: string, s: string | null) =>
  run(
    `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, created_by, created_at, seats)
     VALUES (?, 'mnk', 'h', '1', 2, '[]', '{"winner":0,"returns":[1,-1]}', ?, 0, ?)`,
    id,
    createdBy,
    s,
  );

async function match(id: string, status: string, players: number, createdBy: string, seated: string[], gamePk: string | null = null) {
  await run(
    `INSERT INTO game_master_matches (id, game_id, variant, spec_hash, players, seed, invite_code, status, state, moves, current_seat,
       game_pk, created_by, created_at, updated_at) VALUES (?, 'mnk', '{}', 'h', ?, '1', ?, ?, '{}', '[]', 0, ?, ?, 0, 0)`,
    id,
    players,
    `code-${id}`,
    status,
    gamePk,
    createdBy,
  );
  for (const [seat, user] of seated.entries()) {
    await run("INSERT INTO game_master_match_seats (match_id, seat, user_id, joined_at) VALUES (?, ?, ?, 0)", id, seat, user);
  }
}

/** Đặt `u` vào mọi cột trong `USER_COLUMNS`; `friend` là người dùng chung ván, không được hỏng. */
async function seed(u: string) {
  const email = `${u}@example.com`;
  await run(
    `INSERT INTO game_master_pending_signups (id, provider, provider_user_id, email, display_name, expires_at, created_at)
     VALUES ('p1', 'google', ?, ?, 'x', 0, 0)`,
    `g-${u}`,
    email.toUpperCase(),
  );
  await game("shared", u, seats(u, "friend"));
  await game("solo", u, seats(u, null));
  await game("theirs", "friend", seats("friend", u));
  await match("done", "finished", 2, u, [u, "friend"], "shared");
  await match("live", "active", 2, "friend", ["friend", u]);
  await match("lobby", "waiting", 3, u, [u, "friend"]);
  await match("alone", "waiting", 2, u, [u]);
  // Cột của migration 0013: thời điểm từng nước theo ghế (không chứa id), số nước trong sổ.
  await run("UPDATE game_master_matches SET move_times = '[[1,0,5],[2,1,7]]' WHERE id IN ('done', 'alone')");
  await run(
    `INSERT INTO game_master_match_results (id, source, source_id, game_id, variant, spec_hash, seed, players, end_reason, move_count, verified, ended_at, recorded_at)
     VALUES (1, 'match', 'done', 'mnk', '{}', 'h', '1', 2, 'rules', 2, 1, 0, 0)`,
  );
  await run(
    `INSERT INTO game_master_match_result_seats (result_id, seat, kind, user_id, place, think_ms, move_count)
     VALUES (1, 0, 'user', ?, 1, 5, 1), (1, 1, 'user', 'friend', 2, 7, 1)`,
    u,
  );
  await run("INSERT INTO game_master_ratings (user_id, game_id, mu, sigma, updated_at) VALUES (?, 'mnk', 1, 0, 0), ('friend', 'mnk', 2, 0, 0)", u);
  for (const who of [u, "friend"]) {
    await run(
      `INSERT INTO game_master_rating_events (game_pk, game_id, user_id, algorithm, seat, place, mu_before, sigma_before, mu_after,
         sigma_after, games_before, created_at) VALUES ('shared', 'mnk', ?, 'elo', 0, 1, 0, 0, 0, 0, 0, 0)`,
      who,
    );
  }
  for (const [id, owner] of [["a1", u], ["a2", "friend"]] as const) {
    await run(
      `INSERT INTO game_master_archived_games (id, user_id, game_id, variant, players, seats, move_count, notation, source, created_at, expires_at)
       VALUES (?, ?, 'mnk', '{}', 2, ?, 0, 'x', 'play', 0, 0)`,
      id,
      owner,
      seats(owner, u),
    );
  }
  await run("INSERT INTO game_master_api_keys (id, user_id, key_hash, hint, name, created_at) VALUES ('k', ?, 'hash', 'abcd', 'khoá', 0)", u);
  await run(
    `INSERT INTO game_master_api_sessions (id, user_id, game_id, variant, spec_hash, players, version, revision, ply, terminal, state,
       history, prefix, checkpoints, created_at, expires_at) VALUES ('s', ?, 'mnk', '{}', 'h', 2, 1, 0, 0, 0, '{}', '[]', '{}', '[]', 0, 0)`,
    u,
  );
  await run("INSERT INTO game_master_api_usage (user_id, day, calls, credits) VALUES (?, 1, 1, 1)", u);
  await run(
    `INSERT INTO game_master_studio_drafts (id, user_id, title, rules, mode, status, credit_day, created_at, updated_at, expires_at)
     VALUES ('d', ?, 't', 'r', 'new', 'valid', 0, 0, 0, 0)`,
    u,
  );
  await run(
    `INSERT INTO game_master_studio_jobs (id, user_id, title, spec, spec_hash, cells, players, status, credits, credit_day, created_at, updated_at, expires_at)
     VALUES ('j', ?, 't', '{}', 'h', 9, 2, 'queued', 5, 0, 0, 0, 0)`,
    u,
  );
  await run("INSERT INTO game_master_studio_credits (user_id, day, used) VALUES (?, 0, 1)", u);
  await run("INSERT INTO game_master_api_quotas (user_id, daily_calls, updated_by, updated_at) VALUES (?, 1, 'boss', 0), ('friend', 1, ?, 0)", u, u);
  await run("INSERT INTO game_master_rate_limits (key, window_start, count, expires_at) VALUES (?, 0, 1, 0)", `default:user:${u}`);
  await run("INSERT INTO game_master_user_bans (user_id, reason, banned_by, created_at) VALUES ('friend', NULL, ?, 0)", u);
  await run("INSERT INTO game_master_app_config (key, value, updated_by, updated_at) VALUES ('bots', '{}', ?, 0)", u);
  await run("INSERT INTO game_master_bot_ratings (uploaded_by, created_at, data) VALUES (?, 0, '{}')", u);
  await run(
    "INSERT INTO game_master_bot_uploads (ref, uploaded_by, created_at, seed, r2_key, sha256, bytes, games) VALUES ('up:x', ?, 0, 1, 'k', 'h', 0, 0)",
    u,
  );
  const audit = (admin: string, adminEmail: string, target: string, details: string | null) =>
    run(
      `INSERT INTO game_master_admin_audit (admin_user_id, admin_email, action, target_type, target_id, details, created_at)
       VALUES (?, ?, 'user.ban', 'user', ?, ?, 0)`,
      admin,
      adminEmail,
      target,
      details,
    );
  await audit("boss", "boss@example.com", u, JSON.stringify({ reason: `${u} ${email}` }));
  await audit(u, email, "friend", null);
}

/** Số dòng của `bảng.cột` còn chứa một trong các dấu vết. */
async function hits(column: string, needles: string[]): Promise<number> {
  const [table, col] = column.split(".");
  const where = needles.map(() => `instr(lower(COALESCE(${col}, '')), lower(?)) > 0`).join(" OR ");
  const rows = await all<{ n: number }>(`SELECT COUNT(*) AS n FROM game_master_${table} WHERE ${where}`, ...needles);
  return rows[0]!.n;
}

/** Cột của lược đồ trông như trỏ tới người dùng mà chưa được xử lý. */
async function unhandledColumns(): Promise<string[]> {
  const tables = await all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'game\\_master\\_%' ESCAPE '\\' AND name <> 'game_master_migrations'",
  );
  const out: string[] = [];
  for (const { name } of tables) {
    const fks = await all<{ from: string; table: string; on_delete: string }>(`SELECT "from", "table", on_delete FROM pragma_foreign_key_list('${name}')`);
    const userFks = fks.filter((f) => f.table === "game_master_users");
    for (const c of await all<{ name: string }>(`SELECT name FROM pragma_table_info('${name}')`)) {
      const key = `${name.slice("game_master_".length)}.${c.name}`;
      const fk = userFks.find((f) => f.from === c.name);
      if (fk?.on_delete === "SET NULL" || key in USER_COLUMNS) continue;
      if (fk || /user|email|owner|seats|_by$|player_id|account_id|member|author|handle/.test(c.name)) out.push(key);
    }
  }
  // Không phải danh tính: `users.handle` nằm trong chính dòng `users` (xoá cùng `users.id`), `email_verified` là cờ 0/1.
  return out.filter((k) => !k.endsWith(".email_verified") && k !== "users.handle");
}

describe("lược đồ", () => {
  it("mọi cột trỏ tới người dùng đều được xử lý khi xoá tài khoản; thêm cột mới thì test hỏng", async () => {
    expect(await unhandledColumns()).toEqual([]);
    await run("CREATE TABLE game_master_zz_probe (who TEXT REFERENCES game_master_users(id), owner_email TEXT)");
    try {
      expect((await unhandledColumns()).sort()).toEqual(["zz_probe.owner_email", "zz_probe.who"]);
    } finally {
      await run("DROP TABLE game_master_zz_probe");
    }
  });
});

describe("deleteAccount", () => {
  it("không còn dấu vết ở cột nào; người chơi chung ván không bị hỏng", async () => {
    const u = "victim-id";
    await makeUser(u, "Victim Name", `${u}@example.com`);
    const friendTok = await makeUser("friend", "Bạn", "friend@example.com");
    await makeUser("boss", "Sếp", "boss@example.com");
    await seed(u);
    await ban(u);
    const needles = [u, `g-${u}`, `${u}@example.com`];
    // `users.id` và các cột khác: dữ liệu mẫu phải phủ hết `USER_COLUMNS`, nếu không việc kiểm sau đây vô nghĩa.
    for (const column of Object.keys(USER_COLUMNS)) expect(await hits(column, needles), column).toBeGreaterThan(0);

    await deleteAccount(db(), u, { userId: "boss", email: "boss@example.com" });

    for (const [column, how] of Object.entries(USER_COLUMNS)) {
      if (how !== "keep") expect(await hits(column, needles), column).toBe(0);
    }
    // Quét mọi cột của mọi bảng: chỉ còn id trong nhật ký quản trị.
    const tables = await all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'game_master_%'");
    for (const { name } of tables) {
      for (const c of await all<{ name: string }>(`SELECT name FROM pragma_table_info('${name}')`)) {
        const column = `${name.slice("game_master_".length)}.${c.name}`;
        if (USER_COLUMNS[column] !== "keep") expect(await hits(column, [...needles, "Victim Name"]), column).toBe(0);
      }
    }

    expect(await all("SELECT id, created_by, seats FROM game_master_games ORDER BY id")).toEqual([
      { id: "shared", created_by: "friend", seats: seats(null, "friend") },
      { id: "theirs", created_by: "friend", seats: seats("friend", null) },
    ]);
    expect(await all("SELECT id, status, created_by, game_pk FROM game_master_matches ORDER BY id")).toEqual([
      { id: "done", status: "finished", created_by: "friend", game_pk: "shared" },
      { id: "live", status: "finished", created_by: "friend", game_pk: null },
      { id: "lobby", status: "waiting", created_by: "friend", game_pk: null },
    ]);
    // Thời điểm từng nước đi cùng lịch sử ván: trận riêng mất, trận chung giữ; số trong sổ còn lại, ghế ẩn danh.
    expect(await all("SELECT id FROM game_master_matches WHERE move_times IS NOT NULL")).toEqual([{ id: "done" }]);
    expect(await all("SELECT user_id, think_ms, move_count FROM game_master_match_result_seats ORDER BY seat")).toEqual([
      { user_id: null, think_ms: 5, move_count: 1 },
      { user_id: "friend", think_ms: 7, move_count: 1 },
    ]);
    expect(await all("SELECT user_id FROM game_master_rating_events")).toEqual([{ user_id: "friend" }]);
    expect(await all("SELECT user_id FROM game_master_ratings")).toEqual([{ user_id: "friend" }]);
    expect(await all("SELECT admin_email, details, action FROM game_master_admin_audit ORDER BY id")).toEqual([
      { admin_email: "boss@example.com", details: null, action: "user.ban" },
      { admin_email: DELETED_EMAIL, details: null, action: "user.ban" },
      { admin_email: "boss@example.com", details: null, action: "user.delete" },
    ]);

    // Người còn lại đọc được mọi trận, kể cả trận bị dừng giữa chừng. (Dữ liệu mẫu có khoá họ để phủ `banned_by`.)
    await run("DELETE FROM game_master_user_bans");
    const live = await call("GET", "/api/matches/live", friendTok);
    expect(live.status).toBe(200);
    const { match: m } = (await live.json()) as { match: { status: string; result: unknown; seats: { userId: string | null }[] } };
    expect(m.status).toBe("finished");
    expect(m.result).toEqual({ winner: null, abandoned: true, returns: [0, 0] });
    expect(m.seats.map((s) => s.userId)).toEqual(["friend", null]);
    expect((await call("GET", "/api/matches?mine=1", friendTok)).status).toBe(200);

    // Trận bị dừng không thành ván hoà trong sổ, và vẫn bị xoá khi quá hạn lưu.
    const count = "SELECT COUNT(*) AS n FROM game_master_match_results WHERE source = 'match' AND source_id = 'live'";
    await purgeGameHistory(env.DB, Date.now() + RETENTION_MS + 1000);
    expect(await all(count)).toEqual([{ n: 0 }]);
    expect(await all("SELECT id FROM game_master_matches WHERE id = 'live'")).toEqual([]);
  });

  it("điều kiện đổi giữa chừng thì cả batch bị huỷ", async () => {
    await makeUser("u1", "An", "an@example.com");
    await expect(deleteAccount(db(), "u1", { userId: "boss", email: "boss@example.com" })).rejects.toMatchObject({ code: "account_changed" });
    // Khoá lại ngay trước lúc xoá: chưa đủ 30 ngày kể từ lần khoá hiện tại.
    await ban("u1", "boss", Date.now());
    await expect(deleteAccount(db(), "u1", { userId: "boss", email: "boss@example.com" })).rejects.toMatchObject({ code: "account_changed" });
    await expect(deleteAccount(db(), "u1")).rejects.toMatchObject({ code: "account_changed" });
    expect(await all("SELECT id FROM game_master_users")).toEqual([{ id: "u1" }]);
    expect(await all("SELECT COUNT(*) AS n FROM game_master_sessions")).toEqual([{ n: 1 }]);
    expect(await all("SELECT id FROM game_master_admin_audit")).toEqual([]);
  });
});

describe("deleteAccounts", () => {
  it("chỉ xoá người đủ điều kiện; người khác cùng danh sách còn nguyên, ván chung chuyển cho người còn lại", async () => {
    for (const id of ["u1", "u2", "fresh", "free", "friend"]) await makeUser(id, id, `${id}@example.com`);
    await ban("u1");
    await ban("u2");
    await ban("fresh", "boss", Date.now() - 30 * DAY + 60_000);
    await game("both", "u1", seats("u1", "u2"));
    await game("three", "u1", seats("u1", "u2", "friend"));
    await game("kept", "fresh", seats("fresh", "u2"));
    await match("m-both", "finished", 2, "u1", ["u1", "u2"], "both");
    await match("m-three", "finished", 3, "u1", ["u1", "u2", "friend"], "three");
    await match("m-live", "active", 2, "fresh", ["fresh", "u2"]);
    await match("m-other", "active", 2, "fresh", ["fresh", "free"]);

    const done = await deleteAccounts(db(), ["u1", "fresh", "free", "u2"], { userId: "boss", email: "boss@example.com" });
    expect([...done].sort()).toEqual(["u1", "u2"]);
    expect(await all("SELECT id FROM game_master_users ORDER BY id")).toEqual([{ id: "free" }, { id: "fresh" }, { id: "friend" }]);
    expect(await all("SELECT user_id FROM game_master_sessions ORDER BY user_id")).toHaveLength(3);
    expect(await all("SELECT user_id FROM game_master_user_bans")).toEqual([{ user_id: "fresh" }]);
    expect(await all("SELECT id, created_by, seats FROM game_master_games ORDER BY id")).toEqual([
      { id: "kept", created_by: "fresh", seats: seats("fresh", null) },
      { id: "three", created_by: "friend", seats: seats(null, null, "friend") },
    ]);
    expect(await all("SELECT id, status, created_by FROM game_master_matches ORDER BY id")).toEqual([
      { id: "m-live", status: "finished", created_by: "fresh" },
      { id: "m-other", status: "active", created_by: "fresh" },
      { id: "m-three", status: "finished", created_by: "friend" },
    ]);
    expect(await all("SELECT target_id, action, details FROM game_master_admin_audit ORDER BY target_id")).toEqual([
      { target_id: "u1", action: "user.delete", details: null },
      { target_id: "u2", action: "user.delete", details: null },
    ]);
  });
});

describe("POST /api/admin/users/bulk-delete", () => {
  const bulk = (token: string, body: unknown) => call("POST", "/api/admin/users/bulk-delete", token, body);

  it("kiểm từng tài khoản như thao tác đơn; lỗi của một tài khoản không chặn tài khoản khác", async () => {
    const boss = await makeUser("boss", "Sếp", "boss@example.com");
    await makeUser("boss2", "Sếp hai", "second@example.com");
    for (const id of ["u1", "u2", "fresh", "free"]) await makeUser(id, id, `${id}@example.com`);
    for (const id of ["boss2", "u1", "u2"]) await ban(id);
    await ban("fresh", "boss", Date.now() - 29 * DAY);
    const ids = ["u1", "boss", "boss2", "ghost", "fresh", "free", "u2"];

    const res = await bulk(boss, { ids, confirm: ids.length });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [
        { id: "u1", ok: true },
        { id: "boss", ok: false, error: "cannot_delete_self" },
        { id: "boss2", ok: false, error: "cannot_delete_admin" },
        { id: "ghost", ok: false, error: "not_found" },
        { id: "fresh", ok: false, error: "ban_too_recent" },
        { id: "free", ok: false, error: "not_banned" },
        { id: "u2", ok: true },
      ],
    });
    expect((await all<{ id: string }>("SELECT id FROM game_master_users ORDER BY id")).map((r) => r.id)).toEqual(["boss", "boss2", "free", "fresh"]);
  });

  it("confirm phải bằng số id; danh sách sai thì từ chối, không xoá gì", async () => {
    const boss = await makeUser("boss", "Sếp", "boss@example.com");
    await makeUser("u1", "An", "an@example.com");
    await ban("u1");
    const mismatch = await bulk(boss, { ids: ["u1"], confirm: 2 });
    expect(mismatch.status).toBe(422);
    expect(await code(mismatch)).toBe("confirm_mismatch");
    for (const body of [{ ids: ["u1"] }, { ids: ["u1"], confirm: "1" }, { ids: ["u1", "u1"], confirm: 2 }, { ids: [], confirm: 0 }, { ids: Array.from({ length: 11 }, (_, i) => `u${i}`), confirm: 11 }]) {
      expect((await bulk(boss, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await all("SELECT id FROM game_master_users ORDER BY id")).toEqual([{ id: "boss" }, { id: "u1" }]);
  });

  it("10 tài khoản vẫn dưới 50 truy vấn D1 (giới hạn mỗi request của gói miễn phí, đếm từng câu trong batch)", async () => {
    const boss = await makeUser("boss", "Sếp", "boss@example.com");
    // Phiên cần gia hạn: tính cả lần ghi gia hạn.
    await run("UPDATE game_master_sessions SET expires_at = ?", Date.now() + DAY);
    const ids = Array.from({ length: 10 }, (_, i) => `u${i}`);
    for (const id of ids) await makeUser(id, id, `${id}@example.com`);
    let queries = 0;
    const counting = new Proxy(env.DB, {
      get(target, key) {
        const value = Reflect.get(target, key) as unknown;
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          // Mỗi câu lệnh được chuẩn bị đúng một lần rồi chạy đúng một lần.
          if (key === "prepare") queries++;
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    const send = async (path: string, body: unknown) => {
      queries = 0;
      const headers = { Origin: ORIGIN, "Content-Type": "application/json", Cookie: `gm_session=${boss}` };
      const res = await app.fetch(new Request(`${ORIGIN}${path}`, { method: "POST", headers, body: JSON.stringify(body) }), {
        ...env,
        DB: counting,
        ADMIN_EMAILS: "boss@example.com",
      });
      const { results } = (await res.json()) as { results: { ok: boolean }[] };
      expect(results.filter((r) => r.ok)).toHaveLength(10);
      return queries;
    };
    expect(await send("/api/admin/users/bulk-ban", { ids })).toBeLessThan(50);
    await run("UPDATE game_master_user_bans SET created_at = 0");
    await run("UPDATE game_master_sessions SET expires_at = ?", Date.now() + DAY);
    const used = await send("/api/admin/users/bulk-delete", { ids, confirm: 10 });
    expect(used).toBeGreaterThan(30); // bộ đếm có thật sự đếm
    expect(used).toBeLessThan(50);
  });
});

describe("DELETE /api/admin/users/:id", () => {
  it("phải khoá đủ 30 ngày liên tục; mở khoá rồi khoá lại thì tính lại", async () => {
    const boss = await makeUser("boss", "Sếp", "boss@example.com");
    await makeUser("u1", "An", "an@example.com");
    const del = () => call("DELETE", "/api/admin/users/u1", boss, { confirm: "An" });
    await ban("u1", "boss", Date.now() - 30 * DAY + 60_000);
    const early = await del();
    expect(early.status).toBe(409);
    expect(await code(early)).toBe("ban_too_recent");

    await run("UPDATE game_master_user_bans SET created_at = ?", Date.now() - 40 * DAY);
    // Khoá chồng lên không đổi mốc; mở rồi khoá lại thì đổi.
    expect((await call("POST", "/api/admin/users/u1/ban", boss, {})).status).toBe(409);
    expect((await call("POST", "/api/admin/users/u1/unban", boss)).status).toBe(200);
    expect((await call("POST", "/api/admin/users/u1/ban", boss, {})).status).toBe(200);
    expect(await code(await del())).toBe("ban_too_recent");
    expect(await all("SELECT id FROM game_master_users ORDER BY id")).toEqual([{ id: "boss" }, { id: "u1" }]);

    await run("UPDATE game_master_user_bans SET created_at = ?", Date.now() - 30 * DAY);
    expect((await del()).status).toBe(200);
  });

  it("chỉ xoá tài khoản đã khoá, không xoá admin hay chính mình, phải gõ đúng tên", async () => {
    const boss = await makeUser("boss", "Sếp", "boss@example.com");
    await makeUser("boss2", "Sếp hai", "second@example.com");
    const user = await makeUser("u1", "Trần Văn An", "an@example.com");
    await ban("boss2");

    const del = (id: string, confirm: string, token: string | undefined = boss) => call("DELETE", `/api/admin/users/${id}`, token, { confirm });
    expect((await call("DELETE", "/api/admin/users/u1", undefined, { confirm: "Trần Văn An" })).status).toBe(401);
    expect(await code(await del("u1", "Trần Văn An"))).toBe("not_banned");
    expect((await del("u1", "x", user)).status).toBe(403);
    expect(await code(await del("boss", "Sếp"))).toBe("cannot_delete_self");
    expect(await code(await del("boss2", "Sếp hai"))).toBe("cannot_delete_admin");
    expect((await del("nope", "x")).status).toBe(404);
    await ban("u1");
    expect(await code(await del("u1", "Trần Văn"))).toBe("confirm_mismatch");
    expect((await call("DELETE", "/api/admin/users/u1", boss, {})).status).toBe(400);
    expect(await all("SELECT COUNT(*) AS n FROM game_master_users")).toEqual([{ n: 3 }]);

    // Gõ tên ở dạng NFD vẫn khớp.
    expect((await del("u1", "Trần Văn An".normalize("NFD"))).status).toBe(200);
    expect(await all("SELECT id FROM game_master_users ORDER BY id")).toEqual([{ id: "boss" }, { id: "boss2" }]);
    const res = await call("GET", "/api/admin/audit?targetId=u1", boss);
    const { items } = (await res.json()) as { items: { action: string; targetId: string; targetName: null; details: null }[] };
    expect(items).toMatchObject([{ action: "user.delete", targetId: "u1", targetName: null, details: null }]);
    expect((await del("u1", "Trần Văn An")).status).toBe(404);
  });
});

describe("DELETE /api/me", () => {
  it("tự xoá: cần đăng nhập và đúng tên; xoá cookie; không ghi nhật ký", async () => {
    const token = await makeUser("u1", "An", "an@example.com");
    expect((await call("DELETE", "/api/me", undefined, { confirm: "An" })).status).toBe(401);
    expect(await code(await call("DELETE", "/api/me", token, { confirm: "an khác" }))).toBe("confirm_mismatch");
    expect((await call("DELETE", "/api/me", token)).status).toBe(400);
    const res = await call("DELETE", "/api/me", token, { confirm: "An" });
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join()).toMatch(/gm_session=;/);
    expect(await all("SELECT id FROM game_master_users")).toEqual([]);
    expect(await all("SELECT user_id FROM game_master_oauth_accounts")).toEqual([]);
    expect(await all("SELECT id FROM game_master_admin_audit")).toEqual([]);
    expect(await (await call("GET", "/api/me", token)).json()).toEqual({ user: null });
  });

  it("tài khoản bị khoá không tự xoá được (việc khoá còn nguyên); admin cũng không", async () => {
    const banned = await makeUser("u1", "An", "an@example.com");
    await ban("u1");
    expect((await call("DELETE", "/api/me", banned, { confirm: "An" })).status).toBe(401);
    const boss = await makeUser("boss", "Sếp", "boss@example.com");
    expect(await code(await call("DELETE", "/api/me", boss, { confirm: "Sếp" }))).toBe("cannot_delete_admin");
    expect(await all("SELECT COUNT(*) AS n FROM game_master_users")).toEqual([{ n: 2 }]);
    expect(await all("SELECT user_id FROM game_master_user_bans")).toEqual([{ user_id: "u1" }]);
  });
});
