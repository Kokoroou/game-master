import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { applyRatingsForGame, type RatedGameRow } from "../src/ratings/apply";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { tictactoeRecord } from "./records";

beforeEach(clearDb);

const db = () => env.DB;

async function insertGame(id: string, o: { players: number; returns: number[]; seats: unknown; verified?: number; gameId?: string }) {
  const row: RatedGameRow = {
    id,
    game_id: o.gameId ?? "mnk",
    players: o.players,
    result: JSON.stringify({ returns: o.returns }),
    verified: o.verified ?? 1,
    created_by: "u1",
    seats: o.seats === null ? null : JSON.stringify(o.seats),
  };
  await db()
    .prepare(
      `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, ranked, verified, created_by, created_at, seats)
       VALUES (?, ?, ?, '1', ?, '[]', ?, 0, ?, 'u1', ?, ?)`,
    )
    .bind(id, row.game_id, "a".repeat(64), row.players, row.result, row.verified, Date.now(), row.seats)
    .run();
  return row;
}

const user = (userId: string) => ({ userId, botLevel: null });

async function rating(userId: string, gameId = "mnk") {
  return db().prepare("SELECT mu, sigma, games_played, algorithm FROM game_master_ratings WHERE user_id = ? AND game_id = ?").bind(userId, gameId).first<{
    mu: number;
    sigma: number;
    games_played: number;
    algorithm: string;
  }>();
}

async function setup(n: number) {
  for (let i = 1; i <= n; i++) await insertUser(`u${i}`, `Người ${i}`);
}

describe("applyRatingsForGame", () => {
  it("Elo 2 người: thắng +16/-16, ghi sự kiện và đánh dấu ranked", async () => {
    await setup(2);
    const row = await insertGame("g1", { players: 2, returns: [1, -1], seats: [user("u1"), user("u2")] });
    expect(await applyRatingsForGame(db(), row)).toEqual({ status: "applied" });
    expect(await rating("u1")).toEqual({ mu: 1516, sigma: 0, games_played: 1, algorithm: "elo" });
    expect(await rating("u2")).toEqual({ mu: 1484, sigma: 0, games_played: 1, algorithm: "elo" });
    const ev = await db().prepare("SELECT user_id, place, mu_before, mu_after FROM game_master_rating_events ORDER BY seat").all();
    expect(ev.results).toEqual([
      { user_id: "u1", place: 1, mu_before: 1500, mu_after: 1516 },
      { user_id: "u2", place: 2, mu_before: 1500, mu_after: 1484 },
    ]);
    expect(await db().prepare("SELECT ranked FROM game_master_games WHERE id = 'g1'").first()).toEqual({ ranked: 1 });
  });

  it("idempotent: gọi hai lần chỉ cập nhật một lần", async () => {
    await setup(2);
    const row = await insertGame("g1", { players: 2, returns: [1, -1], seats: [user("u1"), user("u2")] });
    await applyRatingsForGame(db(), row);
    expect(await applyRatingsForGame(db(), row)).toEqual({ status: "skipped", reason: "already_applied" });
    expect(await rating("u1")).toMatchObject({ mu: 1516, games_played: 1 });
    expect((await db().prepare("SELECT COUNT(*) AS n FROM game_master_rating_events").first<{ n: number }>())?.n).toBe(2);
  });

  it("hoà 2 người giữ nguyên điểm nhưng tăng số ván", async () => {
    await setup(2);
    const row = await insertGame("g1", { players: 2, returns: [0, 0], seats: [user("u1"), user("u2")] });
    await applyRatingsForGame(db(), row);
    expect(await rating("u1")).toEqual({ mu: 1500, sigma: 0, games_played: 1, algorithm: "elo" });
  });

  it("Weng-Lin 3 người, ván thứ hai dùng hạng đã lưu", async () => {
    await setup(3);
    const seats = [user("u1"), user("u2"), user("u3")];
    await applyRatingsForGame(db(), await insertGame("g1", { players: 3, returns: [2, 1, 0], seats }));
    const r1 = await rating("u1");
    expect(r1?.mu).toBeCloseTo(27.869, 3);
    expect(r1?.algorithm).toBe("weng_lin");
    expect((await rating("u3"))?.mu).toBeCloseTo(21.414, 3);
    await applyRatingsForGame(db(), await insertGame("g2", { players: 3, returns: [0, 1, 2], seats }));
    expect((await rating("u1"))?.games_played).toBe(2);
    expect((await rating("u1"))?.mu).toBeLessThan(r1!.mu);
    expect((await rating("u1"))?.sigma).toBeLessThan(r1!.sigma);
  });

  it.each([
    ["chưa verified", { verified: 0, seats: [user("u1"), user("u2")] }, "not_verified"],
    ["không có seats", { seats: null }, "no_seats"],
    ["có bot", { seats: [user("u1"), { userId: null, botLevel: 2 }] }, "has_non_user_seat"],
    ["có ghế khách", { seats: [user("u1"), { userId: null, botLevel: null }] }, "has_non_user_seat"],
    ["một người hai ghế", { seats: [user("u1"), user("u1")] }, "duplicate_user"],
    ["người dùng không tồn tại", { seats: [user("u1"), user("ghost")] }, "unknown_user"],
  ])("không tính hạng: %s", async (_name, o, reason) => {
    await setup(2);
    const row = await insertGame("g1", { players: 2, returns: [1, -1], ...(o as { seats: unknown; verified?: number }) });
    expect(await applyRatingsForGame(db(), row)).toEqual({ status: "skipped", reason });
    expect((await db().prepare("SELECT COUNT(*) AS n FROM game_master_ratings").first<{ n: number }>())?.n).toBe(0);
    expect((await db().prepare("SELECT COUNT(*) AS n FROM game_master_rating_events").first<{ n: number }>())?.n).toBe(0);
  });

  it("returns sai hình thì bỏ qua", async () => {
    await setup(2);
    const row = await insertGame("g1", { players: 2, returns: [1], seats: [user("u1"), user("u2")] });
    expect(await applyRatingsForGame(db(), row)).toEqual({ status: "skipped", reason: "invalid_result" });
  });

  it("không trộn Elo và Weng-Lin trên cùng game_id", async () => {
    await setup(3);
    await applyRatingsForGame(db(), await insertGame("g1", { players: 2, returns: [1, 0], seats: [user("u1"), user("u2")] }));
    const row = await insertGame("g2", { players: 3, returns: [1, 0, 0], seats: [user("u1"), user("u2"), user("u3")] });
    expect(await applyRatingsForGame(db(), row)).toEqual({ status: "skipped", reason: "algorithm_mismatch" });
  });
});

describe("POST /api/games nối xếp hạng", () => {
  const body = (seats?: unknown) => ({ ...tictactoeRecord(), ...(seats ? { seats } : {}) });
  async function post(ctx: ReturnType<typeof makeApp>, b: unknown) {
    await insertUser("u1");
    await insertUser("u2");
    await insertSession("u1", "tok", Date.now() + 3600_000);
    return ctx.fetchApp("/api/games", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: "gm_session=tok" },
      body: JSON.stringify(b),
    });
  }

  it("ván tự khai toàn người dùng thật: verified=1 nhưng không tính hạng (chỉ /api/matches mới tính)", async () => {
    const ctx = makeApp();
    const res = await post(ctx, body([user("u1"), user("u2")]));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ verified: true, ranked: false });
    expect((await db().prepare("SELECT COUNT(*) AS n FROM game_master_ratings").first<{ n: number }>())?.n).toBe(0);
    const { id } = (await db().prepare("SELECT id FROM game_master_games").first<{ id: string }>())!;
    const got = (await (await ctx.fetchApp(`/api/games/${id}`)).json()) as { seats: unknown };
    expect(got.seats).toEqual([user("u1"), user("u2")]);
  });

  it("ván có ghế bot: verified=1, ranked=0", async () => {
    const res = await post(makeApp(), body([user("u1"), { userId: null, botLevel: 2 }]));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ verified: true, ranked: false });
    expect((await db().prepare("SELECT COUNT(*) AS n FROM game_master_rating_events").first<{ n: number }>())?.n).toBe(0);
  });

  it("verify được tiêm (giả) vẫn không tính hạng ván tự khai", async () => {
    const { createApp } = await import("../src");
    const app = createApp({ verify: async () => ({ verified: true }) });
    const ctx = { fetchApp: (p: string, i: RequestInit) => app.fetch(new Request(`${ORIGIN}${p}`, i), env) } as ReturnType<typeof makeApp>;
    const res = await post(ctx, body([user("u1"), user("u2")]));
    expect(await res.json()).toMatchObject({ verified: true, ranked: false });
    expect(await rating("u1")).toBeNull();
  });

  it.each([
    ["seats sai độ dài", [user("u1")]],
    ["ghế vừa user vừa bot", [{ userId: "u1", botLevel: 1 }, user("u2")]],
    ["một user hai ghế", [user("u1"), user("u1")]],
  ])("từ chối %s", async (_n, seats) => {
    expect((await post(makeApp(), body(seats))).status).toBe(400);
  });

  it("từ chối khi người gửi không ngồi ghế nào", async () => {
    const res = await post(makeApp(), body([user("u2"), { userId: null, botLevel: 1 }]));
    expect(res.status).toBe(403);
  });

  it("tương thích ngược: không có seats vẫn lưu được", async () => {
    expect((await post(makeApp(), body())).status).toBe(201);
  });
});

describe("GET /api/ratings/:game", () => {
  async function seed() {
    await setup(3);
    const ins = (u: string, mu: number, sigma: number, n: number, alg = "weng_lin") =>
      db().prepare("INSERT INTO game_master_ratings (user_id, game_id, mu, sigma, games_played, updated_at, algorithm) VALUES (?, 'mnk', ?, ?, ?, 5, ?)").bind(u, mu, sigma, n, alg);
    await db().batch([ins("u1", 30, 2, 10), ins("u2", 40, 8, 3), ins("u3", 26, 1, 7)]);
  }

  it("xếp theo điểm bảo thủ, có phân trang và không lộ email", async () => {
    await seed();
    await db().prepare("INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google','x','u1','a@b.c',1,1)").run();
    const { fetchApp } = makeApp();
    const res = await fetchApp("/api/ratings/mnk?limit=2");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { total: number; ratings: { userId: string; rating: number; rank: number }[] };
    // điểm: u1 = 24, u2 = 16, u3 = 23 -> u1, u3, u2
    expect(json.total).toBe(3);
    expect(json.ratings.map((r) => [r.userId, r.rating, r.rank])).toEqual([["u1", 24, 1], ["u3", 23, 2]]);
    expect(Object.keys(json.ratings[0]!).sort()).toEqual(
      ["algorithm", "avatarUrl", "displayName", "gamesPlayed", "mu", "rank", "rating", "sigma", "updatedAt", "userId"],
    );
    expect(JSON.stringify(json)).not.toContain("a@b.c");
    const page2 = (await (await fetchApp("/api/ratings/mnk?limit=2&offset=2")).json()) as typeof json;
    expect(page2.ratings.map((r) => [r.userId, r.rank])).toEqual([["u2", 3]]);
  });

  it("game chưa có ai: rỗng; gameId sai: 400", async () => {
    const { fetchApp } = makeApp();
    expect(await (await fetchApp("/api/ratings/none")).json()).toMatchObject({ total: 0, ratings: [] });
    expect((await fetchApp("/api/ratings/BAD!")).status).toBe(400);
  });

  it("/me: 401 khi chưa đăng nhập; trả hạng của mình khi đã đăng nhập", async () => {
    await seed();
    await insertSession("u2", "tok2", Date.now() + 3600_000);
    const { fetchApp } = makeApp();
    expect((await fetchApp("/api/ratings/mnk/me")).status).toBe(401);
    const res = await fetchApp("/api/ratings/mnk/me", { headers: { Cookie: "gm_session=tok2" } });
    expect(await res.json()).toMatchObject({ gameId: "mnk", rating: { userId: "u2", rank: 3, rating: 16, gamesPlayed: 3 } });
    await insertUser("u9");
    await insertSession("u9", "tok9", Date.now() + 3600_000);
    const none = await fetchApp("/api/ratings/mnk/me", { headers: { Cookie: "gm_session=tok9" } });
    expect(await none.json()).toEqual({ gameId: "mnk", rating: null });
  });
});
