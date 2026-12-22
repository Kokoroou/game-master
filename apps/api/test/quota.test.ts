import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_GAMES_PER_DAY } from "../src/routes/games";
import { MAX_OPEN_MATCHES } from "../src/routes/matches";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { tictactoeRecord } from "./records";

beforeEach(async () => {
  await clearDb();
  for (const i of [1, 2]) {
    await insertUser(`u${i}`, `Người ${i}`);
    await insertSession(`u${i}`, `tok${i}`, Date.now() + 3600_000);
  }
});

async function post(user: number, path: string, body: unknown) {
  const res = await makeApp().fetchApp(path, {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json", Cookie: `gm_session=tok${user}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as { error?: { code: string } } };
}

async function seedMatches(n: number, status: string) {
  await env.DB.batch(
    Array.from({ length: n }, (_, i) =>
      env.DB.prepare(
        `INSERT INTO game_master_matches (id, game_id, variant, spec_hash, players, seed, invite_code, status, state, moves, move_count, created_by, created_at, updated_at)
         VALUES (?, 'mnk', '{}', 'h', 2, '1', ?, ?, '{}', '[]', 0, 'u1', 0, 0)`,
      ).bind(`${status}-${i}`, `CODE${i}`, status),
    ),
  );
}

async function seedGames(n: number, createdAt: number) {
  await env.DB.batch(
    Array.from({ length: n }, (_, i) =>
      env.DB.prepare(
        `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, ranked, verified, created_by, created_at)
         VALUES (?, 'mnk', 'h', '1', 2, '[]', '{}', 0, 1, 'u1', ?)`,
      ).bind(`${createdAt}-${i}`, createdAt),
    ),
  );
}

describe("hạn mức tổng mỗi người", () => {
  const body = { gameId: "mnk", players: 2, preset: "tictactoe" };

  it("chặn tạo ván khi đã đủ số ván chưa kết thúc; người khác không bị ảnh hưởng", async () => {
    await seedMatches(MAX_OPEN_MATCHES, "waiting");
    const res = await post(1, "/api/matches", body);
    expect(res.status).toBe(409);
    expect(res.body.error?.code).toBe("too_many_matches");
    expect((await post(2, "/api/matches", body)).status).toBe(201);
  });

  it("ván đã kết thúc không tính vào hạn mức", async () => {
    await seedMatches(MAX_OPEN_MATCHES, "finished");
    expect((await post(1, "/api/matches", body)).status).toBe(201);
  });

  it("chặn ghi ván khi đủ số ván trong 24 giờ; ván cũ hơn không tính", async () => {
    await seedGames(MAX_GAMES_PER_DAY, Date.now() - 25 * 3600_000);
    expect((await post(1, "/api/games", tictactoeRecord())).status).toBe(201);
    await seedGames(MAX_GAMES_PER_DAY - 1, Date.now() - 1000);
    const res = await post(1, "/api/games", tictactoeRecord());
    expect(res.status).toBe(409);
    expect(res.body.error?.code).toBe("too_many_games");
  });
});
