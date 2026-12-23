import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { loadOverview } from "../src/admin/overview";
import { purgeExpired } from "../src/routes/archive";
import { RETENTION_MS } from "../src/results";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { tictactoeRecord } from "./records";

beforeEach(async () => {
  await env.DB.prepare("DROP TRIGGER IF EXISTS fail_results").run();
  await clearDb();
  for (const id of ["u1", "u2"]) {
    await insertUser(id, id);
    await insertSession(id, `tok-${id}`, Date.now() + 3600_000);
  }
});

const DAY = 24 * 3600_000;
const later = () => Date.now() + RETENTION_MS + 1000;
const ctx = makeApp();
const call = (user: string, method: string, path: string, body?: unknown) =>
  ctx.fetchApp(path, {
    method,
    headers: { Origin: ORIGIN, Cookie: `gm_session=tok-${user}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const all = async <T = Record<string, unknown>>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
const ledger = () => all("SELECT source, game_id, players, move_count, verified, end_reason, spec_hash FROM game_master_match_results ORDER BY id");
const ledgerSeats = () => all("SELECT seat, kind, user_id, bot_level, place FROM game_master_match_result_seats ORDER BY result_id, seat");
const count = async (table: string) => (await all<{ n: number }>(`SELECT COUNT(*) AS n FROM game_master_${table}`))[0]!.n;

interface Match {
  id: string;
  inviteCode: string;
  moveCount: number;
  gameRecordId: string | null;
}
const matchOf = async (res: Response) => ((await res.json()) as { match: Match }).match;

async function newMatch(join = true): Promise<Match> {
  const m = await matchOf(await call("u1", "POST", "/api/matches", { gameId: "mnk", preset: "tictactoe", players: 2 }));
  if (join) await call("u2", "POST", `/api/matches/${m.id}/join`, { inviteCode: m.inviteCode });
  return m;
}

/** u1 thắng theo hàng trên. */
async function finishedMatch(): Promise<Match> {
  const m = await newMatch();
  let last = m;
  for (const [i, cell] of [0, 3, 1, 4, 2].entries()) {
    const res = await call(i % 2 === 0 ? "u1" : "u2", "POST", `/api/matches/${m.id}/moves`, {
      move: { action: "place", args: { cell } },
      expectedMoveCount: i,
    });
    expect(res.status).toBe(200);
    last = await matchOf(res);
  }
  return last;
}

const wonSeats = [
  { seat: 0, kind: "user", user_id: "u1", bot_level: null, place: 1 },
  { seat: 1, kind: "user", user_id: "u2", bot_level: null, place: 2 },
];

describe("trận trực tuyến", () => {
  it("kết quả vào sổ ngay khi xong; quá hạn thì xoá nước đi, giữ kết quả và lịch sử hạng; chạy lại không đổi gì", async () => {
    const m = await finishedMatch();
    expect(await ledger()).toMatchObject([{ source: "match", game_id: "mnk", players: 2, move_count: 5, verified: 1, end_reason: "rules" }]);
    expect(await ledgerSeats()).toEqual(wonSeats);

    // Còn hạn: không xoá gì.
    expect(await purgeExpired(env.DB, Date.now() + RETENTION_MS - 60_000)).toMatchObject({ matches: 0, games: 0 });

    const at = later();
    expect(await purgeExpired(env.DB, at)).toMatchObject({ matches: 1, games: 1 });
    expect(await count("matches")).toBe(0);
    expect(await count("match_seats")).toBe(0);
    expect(await count("rating_events")).toBe(2);
    expect(await all("SELECT moves, seed, ranked FROM game_master_games")).toEqual([{ moves: "[]", seed: "0", ranked: 1 }]);
    expect((await call("u1", "GET", `/api/matches/${m.id}`)).status).toBe(404);
    expect(await ledger()).toHaveLength(1);
    expect(await ledgerSeats()).toEqual(wonSeats);

    expect(await purgeExpired(env.DB, at)).toMatchObject({ matches: 0, games: 0 });
    expect(await ledger()).toHaveLength(1);

    // Số trận 30 ngày của trang quản trị vẫn đếm trận đã dọn.
    expect((await loadOverview(env.DB, at)).games).toMatchObject([{ gameId: "mnk", online: { week: 0, month: 1 } }]);
  });

  it("ván tự ghi quá hạn không đọc được dù cron chưa chạy", async () => {
    const m = await finishedMatch();
    expect((await call("u1", "GET", `/api/games/${m.gameRecordId}`)).status).toBe(200);
    await env.DB.prepare("UPDATE game_master_games SET created_at = created_at - ?").bind(RETENTION_MS + 1000).run();
    expect((await call("u1", "GET", `/api/games/${m.gameRecordId}`)).status).toBe(404);
  });

  it("trận chưa xong tính hạn từ lần hoạt động gần nhất, không vào sổ", async () => {
    const active = await newMatch();
    await newMatch(false);
    await env.DB.prepare("UPDATE game_master_matches SET created_at = ?, updated_at = ?").bind(Date.now() - 30 * DAY, Date.now() - 6 * DAY).run();
    // Trận đã tạo 30 ngày nhưng còn hoạt động trong 7 ngày: giữ.
    expect(await purgeExpired(env.DB)).toMatchObject({ matches: 0 });
    const res = await call("u1", "POST", `/api/matches/${active.id}/moves`, { move: { action: "place", args: { cell: 4 } }, expectedMoveCount: 0 });
    expect(res.status).toBe(200);
    expect(await purgeExpired(env.DB, Date.now() + 2 * DAY)).toMatchObject({ matches: 1 });
    expect(await all("SELECT id FROM game_master_matches")).toEqual([{ id: active.id }]);
    expect(await count("match_results")).toBe(0);
  });

  it("trận xong trước khi có sổ được ghi bù trước khi xoá", async () => {
    await finishedMatch();
    await env.DB.prepare("DELETE FROM game_master_match_results").run();
    expect(await purgeExpired(env.DB, later())).toMatchObject({ matches: 1 });
    expect(await ledger()).toMatchObject([{ source: "match", verified: 1 }]);
    expect(await ledgerSeats()).toEqual(wonSeats);
  });

  it("ghi sổ lỗi thì không xoá gì", async () => {
    await finishedMatch();
    await call("u1", "POST", "/api/archive", { ...tictactoeRecord(), seats: [{ userId: "u1", botLevel: null }, { userId: null, botLevel: 2 }] });
    await env.DB.prepare("DELETE FROM game_master_match_results").run();
    await env.DB.prepare(
      "CREATE TRIGGER fail_results BEFORE INSERT ON game_master_match_results BEGIN SELECT RAISE(ABORT, 'boom'); END",
    ).run();
    await expect(purgeExpired(env.DB, later())).rejects.toThrow();
    expect(await count("matches")).toBe(1);
    expect(await count("archived_games")).toBe(1);
    expect(await all("SELECT moves <> '[]' AS kept FROM game_master_games")).toEqual([{ kept: 1 }]);

    await env.DB.prepare("DROP TRIGGER fail_results").run();
    expect(await purgeExpired(env.DB, later())).toMatchObject({ matches: 1, archived: 1 });
    expect(await count("match_results")).toBe(2);
  });

  it("xoá tài khoản thì ẩn danh ghế, không xoá dòng", async () => {
    await finishedMatch();
    await env.DB.prepare("DELETE FROM game_master_users WHERE id = 'u1'").run();
    expect(await count("match_results")).toBe(1);
    expect(await ledgerSeats()).toEqual([{ ...wonSeats[0], user_id: null }, wonSeats[1]]);
  });
});

describe("ván trình duyệt tự gửi", () => {
  const seats = [{ userId: "u1", botLevel: null }, { userId: null, botLevel: 2 }];
  const botSeats = [
    { seat: 0, kind: "user", user_id: "u1", bot_level: null },
    { seat: 1, kind: "bot", user_id: null, bot_level: 2 },
  ];

  it("ván lưu đã xong vào sổ (chưa xác thực) một lần; xoá khỏi lịch sử vẫn còn; tệp nhập và ván dở không vào", async () => {
    const id = crypto.randomUUID();
    const record = tictactoeRecord();
    expect((await call("u1", "POST", "/api/archive", { ...record, moves: record.moves.slice(0, 2), result: null, seats })).status).toBe(201);
    expect(await count("match_results")).toBe(0);
    for (let i = 0; i < 2; i++) expect((await call("u1", "POST", "/api/archive", { ...record, id, seats })).status).toBe(201);
    expect(await ledger()).toMatchObject([{ source: "archive", verified: 0, move_count: record.moves.length, spec_hash: record.specHash }]);
    expect(await ledgerSeats()).toMatchObject(botSeats);
    expect(await count("ratings")).toBe(0);

    const text = await (await call("u1", "GET", `/api/archive/${id}/export`)).text();
    const imported = await ctx.fetchApp("/api/archive/import", {
      method: "POST",
      headers: { Origin: ORIGIN, Cookie: "gm_session=tok-u1", "Content-Type": "text/plain" },
      body: text,
    });
    expect(imported.status).toBe(201);
    expect((await call("u1", "DELETE", `/api/archive/${id}`)).status).toBe(204);
    expect(await purgeExpired(env.DB, later())).toMatchObject({ archived: 2 });
    expect(await count("match_results")).toBe(1);

    const exported = (await (await call("u1", "POST", "/api/me/export")).json()) as { results: unknown[] };
    expect(exported.results).toMatchObject([{ gameId: "mnk", verified: false, yourSeat: 0 }]);
  });

  it("ván lưu cũ chưa có trong sổ được ghi bù trước khi xoá", async () => {
    await call("u1", "POST", "/api/archive", { ...tictactoeRecord(), seats });
    const [saved] = await ledgerSeats();
    await env.DB.prepare("DELETE FROM game_master_match_results").run();
    const at = later();
    expect(await purgeExpired(env.DB, at)).toMatchObject({ archived: 1 });
    expect(await ledger()).toMatchObject([{ source: "archive", verified: 0, spec_hash: tictactoeRecord().specHash.slice(0, 8) }]);
    expect((await ledgerSeats())[0]).toEqual(saved);
    expect(await ledgerSeats()).toMatchObject(botSeats);
    expect(await purgeExpired(env.DB, at)).toMatchObject({ archived: 0 });
  });

  it("POST /api/games: vào sổ chưa xác thực, chỉ giữ id người gửi; quá hạn thì xoá dòng", async () => {
    const res = await call("u1", "POST", "/api/games", {
      ...tictactoeRecord(),
      seats: [{ userId: "u1", botLevel: null }, { userId: "u2", botLevel: null }],
    });
    expect(res.status).toBe(201);
    expect(await ledger()).toMatchObject([{ source: "record", verified: 0 }]);
    expect(await ledgerSeats()).toMatchObject([{ kind: "user", user_id: "u1" }, { kind: "user", user_id: null }]);
    expect(await purgeExpired(env.DB, later())).toMatchObject({ games: 1 });
    expect(await count("games")).toBe(0);
    expect(await count("match_results")).toBe(1);
  });
});
