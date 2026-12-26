import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { applyRatingsForGame } from "../src/ratings/apply";
import type { GameRecord } from "../src/routes/games";
import { verifyRecord } from "../src/verify";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";

beforeEach(clearDb);

interface Move {
  action: string;
  args: Record<string, number>;
}
interface MatchDto {
  id: string;
  gameId: string;
  preset: string | null;
  status: "waiting" | "active" | "finished";
  inviteCode: string | null;
  yourSeat: number | null;
  currentSeat: number | null;
  moveCount: number;
  state: Record<string, unknown>;
  legalMoves: Move[] | null;
  moves: Move[];
  result: { winner: number | null; returns: number[] } | null;
  gameRecordId: string | null;
  seed: string | null;
  seats: { seat: number; userId: string | null }[];
}
type Res = { status: number; body: { match: MatchDto; ranked?: boolean; error?: { code: string } } };

async function users(n: number) {
  for (let i = 1; i <= n; i++) {
    await insertUser(`u${i}`, `Người ${i}`);
    await insertSession(`u${i}`, `tok${i}`, Date.now() + 3600_000);
  }
}

function client(ctx = makeApp()) {
  const call = async (user: number | null, method: string, path: string, body?: unknown): Promise<Res> => {
    const headers: Record<string, string> = { Origin: ORIGIN };
    if (user !== null) headers.Cookie = `gm_session=tok${user}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await ctx.fetchApp(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as Res["body"] };
  };
  return {
    create: (u: number, body: unknown) => call(u, "POST", "/api/matches", body),
    join: (u: number, id: string, inviteCode: string) => call(u, "POST", `/api/matches/${id}/join`, { inviteCode }),
    get: (u: number | null, id: string) => call(u, "GET", `/api/matches/${id}`),
    move: (u: number, id: string, move: Move, expectedMoveCount: number) =>
      call(u, "POST", `/api/matches/${id}/moves`, { move, expectedMoveCount }),
    mine: (u: number) => call(u, "GET", "/api/matches?mine=1"),
  };
}

const place = (cell: number): Move => ({ action: "place", args: { cell } });

async function dbSeed(id: string): Promise<string> {
  return (await env.DB.prepare("SELECT seed FROM game_master_matches WHERE id = ?").bind(id).first<{ seed: string }>())!.seed;
}

async function startTicTacToe(api: ReturnType<typeof client>) {
  const created = await api.create(1, { gameId: "mnk", preset: "tictactoe", players: 2 });
  expect(created.status).toBe(201);
  const m = created.body.match;
  const joined = await api.join(2, m.id, m.inviteCode!);
  expect(joined.status).toBe(200);
  return joined.body.match;
}

describe("PvP tic-tac-toe", () => {
  it("tạo → tham gia → đi → sai lượt → xung đột phiên bản → kết thúc, tính hạng đúng một lần", async () => {
    await users(3);
    const api = client();
    const created = await api.create(1, { gameId: "mnk", preset: "tictactoe", players: 2 });
    expect(created.status).toBe(201);
    const m0 = created.body.match;
    expect(m0).toMatchObject({ status: "waiting", yourSeat: 0, moveCount: 0, gameId: "mnk", preset: "tictactoe" });
    expect(m0.inviteCode).toMatch(/^[0-9A-Z]{8}$/);
    expect(m0.seats.map((s) => s.userId)).toEqual(["u1", null]);
    expect(m0.state).not.toHaveProperty("seed");
    expect(m0.seed).toBeNull();

    // Người ngoài không thấy mã mời; chưa đủ người thì chưa đi được.
    expect((await api.get(2, m0.id)).body.match.inviteCode).toBeNull();
    expect((await api.move(1, m0.id, place(0), 0)).body.error?.code).toBe("match_not_active");
    expect((await api.join(2, m0.id, "WRONG000")).status).toBe(403);

    const joined = await api.join(2, m0.id, m0.inviteCode!.toLowerCase());
    expect(joined.body.match).toMatchObject({ status: "active", yourSeat: 1, currentSeat: 0 });
    expect(joined.body.match.legalMoves).toBeNull(); // chưa tới lượt u2
    expect((await api.join(2, m0.id, m0.inviteCode!)).status).toBe(200); // idempotent
    expect((await api.join(3, m0.id, m0.inviteCode!)).body.error?.code).toBe("match_full");

    const view1 = (await api.get(1, m0.id)).body.match;
    expect(view1.legalMoves).toHaveLength(9);

    expect((await api.move(2, m0.id, place(4), 0)).body.error?.code).toBe("not_your_turn");
    expect((await api.move(3, m0.id, place(4), 0)).body.error?.code).toBe("not_a_player");
    expect((await api.move(1, m0.id, place(4), 3)).body.error?.code).toBe("version_conflict");
    expect((await api.move(1, m0.id, { action: "chance", args: { outcome: 0 } }, 0)).status).toBe(422);
    expect((await api.move(1, m0.id, place(99), 0)).body.error?.code).toBe("illegal_move");

    let r = await api.move(1, m0.id, place(0), 0);
    expect(r.status).toBe(200);
    expect(r.body.match).toMatchObject({ moveCount: 1, currentSeat: 1 });
    expect((await api.move(2, m0.id, place(0), 1)).body.error?.code).toBe("illegal_move"); // ô đã có quân
    await api.move(2, m0.id, place(3), 1);
    await api.move(1, m0.id, place(1), 2);
    await api.move(2, m0.id, place(4), 3);
    r = await api.move(1, m0.id, place(2), 4);
    expect(r.status).toBe(200);
    expect(r.body.ranked).toBe(true);
    const done = r.body.match;
    expect(done).toMatchObject({ status: "finished", currentSeat: null, result: { winner: 0, returns: [1, -1] } });
    expect(done.seed).toBe(await dbSeed(m0.id)); // công bố seed khi xong
    expect((await api.move(2, m0.id, place(5), 5)).body.error?.code).toBe("match_not_active");

    // GameRecord đã ghi: verified, ranked, phát lại được.
    const g = await env.DB.prepare("SELECT * FROM game_master_games WHERE id = ?").bind(done.gameRecordId).first<Record<string, string | number>>();
    expect(g).toMatchObject({ verified: 1, ranked: 1, game_id: "mnk", created_by: "u1" });
    const record = {
      gameId: "mnk",
      preset: "tictactoe",
      specHash: g!.spec_hash,
      seed: g!.seed,
      players: 2,
      moves: JSON.parse(g!.moves as string),
      result: JSON.parse(g!.result as string),
    } as GameRecord;
    await expect(verifyRecord(record)).resolves.toEqual({ verified: true });

    const rating = (u: string) => env.DB.prepare("SELECT mu, games_played FROM game_master_ratings WHERE user_id = ? AND game_id = 'mnk'").bind(u).first();
    expect(await rating("u1")).toEqual({ mu: 1516, games_played: 1 });
    expect(await rating("u2")).toEqual({ mu: 1484, games_played: 1 });
    // Gọi lại không tính lần hai.
    const again = await applyRatingsForGame(env.DB, {
      id: g!.id as string,
      game_id: "mnk",
      players: 2,
      result: g!.result as string,
      verified: 1,
      created_by: "u1",
      seats: g!.seats as string,
    });
    expect(again).toEqual({ status: "skipped", reason: "already_applied" });
    expect(await rating("u1")).toEqual({ mu: 1516, games_played: 1 });

    const mine = (await api.mine(2)).body as unknown as { matches: { id: string; status: string; yourSeat: number }[] };
    expect(mine.matches).toEqual([expect.objectContaining({ id: m0.id, status: "finished", yourSeat: 1 })]);
  });

  it("hai nước đồng thời cùng phiên bản: đúng một nước được ghi", async () => {
    await users(2);
    const api = client();
    const m = await startTicTacToe(api);
    const results = await Promise.all([api.move(1, m.id, place(0), 0), api.move(1, m.id, place(8), 0)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.error?.code).toBe("version_conflict");
    const now = (await api.get(1, m.id)).body.match;
    expect(now.moveCount).toBe(1);
    expect(now.moves).toHaveLength(1);
  });

  it("kiểm đầu vào khi tạo", async () => {
    await users(1);
    const api = client();
    expect((await api.create(1, { gameId: "chess", players: 2 })).body.error?.code).toBe("unknown_game");
    for (const gameId of ["mnk-gravity", "harvest"]) {
      expect((await api.create(1, { gameId, players: 2 })).body.error?.code).toBe("unknown_game");
    }
    expect((await api.create(1, { gameId: "mnk", players: 3 })).body.error?.code).toBe("bad_players");
    expect((await api.create(1, { gameId: "mnk", players: 2, preset: "nope" })).body.error?.code).toBe("bad_variant");
    expect((await api.create(1, { gameId: "mnk", players: 2, params: { k: 0 } })).body.error?.code).toBe("bad_variant");
    expect((await client().create(1, { gameId: "mnk" })).status).toBe(400);
    const anon = await makeApp().fetchApp("/api/matches", {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ gameId: "mnk", players: 2 }),
    });
    expect(anon.status).toBe(401);
    expect((await api.mine(1)).status).toBe(200);
    expect((await makeApp().fetchApp("/api/matches", { headers: { Cookie: "gm_session=tok1" } })).status).toBe(400);
  });
});

describe("PvP cá ngựa 2 người, xúc xắc do máy chủ gieo", () => {
  it("chơi hết ván; client không bao giờ thấy seed hay phải gửi nước may rủi", async () => {
    await users(2);
    // Độ dài ván tuỳ seed: ván dài vượt ngưỡng 120 nước mỗi phút. Giới hạn tần suất được thử ở rate-limit.test.ts.
    const api = client(makeApp({ rateLimits: { moves: { limit: 2000, windowSeconds: 60 } } }));
    const created = await api.create(1, { gameId: "ludo", preset: "nhanh-2-ngua", players: 2 });
    expect(created.status).toBe(201);
    const id = created.body.match.id;
    const secret = await dbSeed(id);
    await api.join(2, id, created.body.match.inviteCode!);

    let m = (await api.get(1, id)).body.match;
    let requests = 0;
    while (m.status === "active") {
      expect(++requests).toBeLessThan(2000);
      const turn = (m.currentSeat ?? 0) + 1;
      const view = (await api.get(turn, id)).body;
      expect(JSON.stringify(view)).not.toContain(secret);
      expect(view.match.state).not.toHaveProperty("seed");
      expect(view.match.state.chance).toBeNull(); // không bao giờ dừng ở nút may rủi
      const legal = view.match.legalMoves!;
      expect(legal.length).toBeGreaterThan(0);
      expect(legal.every((mv) => mv.action !== "chance")).toBe(true);
      // Chọn nước tất định: ưu tiên đi ngựa có số lớn nhất (để ván kết thúc nhanh), không thì nước đầu.
      const mv = legal[legal.length - 1]!;
      const r = await api.move(turn, id, mv, view.match.moveCount);
      expect(r.status).toBe(200);
      m = r.body.match;
      if (m.status === "finished") expect(r.body.ranked).toBe(true);
    }
    expect(m.status).toBe("finished");
    expect(m.seed).toBe(secret);
    const chanceMoves = m.moves.filter((mv) => mv.action === "chance");
    expect(chanceMoves.length).toBeGreaterThan(0);
    // Mọi nước may rủi đều do máy chủ chèn; số nước người chơi gửi < tổng số nước.
    expect(requests).toBeLessThan(m.moves.length);

    const g = await env.DB.prepare("SELECT * FROM game_master_games WHERE id = ?").bind(m.gameRecordId).first<Record<string, string | number>>();
    expect(g).toMatchObject({ verified: 1, ranked: 1, seed: secret, game_id: "ludo" });
    const record = {
      gameId: "ludo",
      preset: "nhanh-2-ngua",
      specHash: g!.spec_hash,
      seed: g!.seed,
      players: 2,
      moves: JSON.parse(g!.moves as string),
      result: JSON.parse(g!.result as string),
    } as GameRecord;
    await expect(verifyRecord(record)).resolves.toEqual({ verified: true });
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_rating_events WHERE game_pk = ?").bind(m.gameRecordId).first<{ n: number }>();
    expect(n?.n).toBe(2);
  }, 30_000); // cả ván nhiều nước: dễ quá 5 giây mặc định trên máy đang tải nặng
});

describe("cập nhật hạng đồng thời", () => {
  it("hai ván của cùng hai người tính song song: cả hai được tính, không ghi đè nhau", async () => {
    await users(2);
    const seats = JSON.stringify([{ userId: "u1", botLevel: null }, { userId: "u2", botLevel: null }]);
    for (const id of ["g1", "g2"]) {
      await env.DB.prepare(
        `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, ranked, verified, created_by, created_at, seats)
         VALUES (?, 'mnk', ?, '1', 2, '[]', ?, 0, 1, 'u1', 0, ?)`,
      )
        .bind(id, "a".repeat(64), JSON.stringify({ winner: 0, returns: [1, -1] }), seats)
        .run();
    }
    const row = (id: string) => ({ id, game_id: "mnk", players: 2, result: JSON.stringify({ returns: [1, -1] }), verified: 1, created_by: "u1", seats });
    const out = await Promise.all([applyRatingsForGame(env.DB, row("g1")), applyRatingsForGame(env.DB, row("g2"))]);
    expect(out).toEqual([{ status: "applied" }, { status: "applied" }]);
    const r = await env.DB.prepare("SELECT games_played FROM game_master_ratings WHERE user_id = 'u1'").first<{ games_played: number }>();
    expect(r?.games_played).toBe(2);
    const ev = await env.DB.prepare("SELECT games_before FROM game_master_rating_events WHERE user_id = 'u1' ORDER BY games_before").all();
    expect(ev.results).toEqual([{ games_before: 0 }, { games_before: 1 }]);
  });
});
