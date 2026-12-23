/** Chi tiết một bot: quyền, đối đầu gộp từ sổ kết quả, điểm qua các lần tải lên. */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

const app = createApp();
const run = (sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).run();

beforeEach(async () => {
  await clearDb();
  for (const t of ["bot_ratings", "bot_results"]) await run(`DELETE FROM game_master_${t}`);
  for (const [id, email] of [["user", "user@example.com"], ["boss", "boss@example.com"]] as const) {
    await insertUser(id);
    await run(
      "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?1, ?1, ?2, 1, 0)",
      id,
      email,
    );
    await insertSession(id, `tok-${id}`, Date.now() + 1e9);
  }
});

async function detail(query = "scale=tictactoe&bot=mcts:100", token: string | null = "tok-boss") {
  const res = await app.fetch(
    new Request(`${ORIGIN}/api/admin/bot-detail?${query}`, { headers: token ? { Cookie: `gm_session=${token}` } : {} }),
    { ...env, ADMIN_EMAILS: "boss@example.com" },
  );
  return { status: res.status, body: (await res.json()) as any };
}

let index = 0;
const games = async (botA: string, botB: string, results: string, spec = "new", scale = "tictactoe", at = 5) => {
  for (const result of results) {
    await run(
      `INSERT INTO game_master_bot_results (scale, game, spec_hash, seed, bot_a, bot_b, game_index, first_seat, result, recorded_at)
       VALUES (?, 'mnk', ?, 1, ?, ?, ?, 'a', ?, ?)`,
      scale, spec, botA, botB, index++, result, at,
    );
  }
};

const upload = (at: number, elo: number, count: number) =>
  run(
    "INSERT INTO game_master_bot_ratings (uploaded_by, created_at, data) VALUES ('boss', ?, ?)",
    at,
    JSON.stringify({
      scales: [
        { id: "other", spec_hash: "x", bots: [{ bot: "mcts:100", elo: 1, bound: "estimate", games: 1 }] },
        { id: "tictactoe", spec_hash: "new", bots: [{ bot: "mcts:100", elo, bound: "estimate", games: count, openskill: { ordinal: 2.5 } }] },
      ],
    }),
  );

describe("GET /api/admin/bot-detail", () => {
  it("chỉ admin đọc được", async () => {
    await games("mcts:100", "random", "a");
    const guest = await detail(undefined, null);
    expect(guest.status).toBe(401);
    const user = await detail(undefined, "tok-user");
    expect(user.status).toBe(403);
    expect(JSON.stringify([guest.body, user.body])).not.toContain("opponents");
  });

  it("tham số sai bị từ chối", async () => {
    expect((await detail("scale=tictactoe")).status).toBe(400);
    expect((await detail("scale=tictactoe&bot=abc")).status).toBe(400);
  });

  it("chưa có số liệu thì trả rỗng", async () => {
    expect((await detail()).body).toEqual({ opponents: [], otherRulesGames: 0, history: [] });
  });

  it("đối đầu gộp cả hai chiều, tính ván chạm giới hạn là hoà, tách bộ luật cũ và thang khác", async () => {
    await games("mcts:100", "random", "aaa", "old");
    await games("mcts:100", "random", "aabdt");
    await games("random", "mcts:100", "bba", "new", "tictactoe", 9);
    await games("mcts:100", "mcts:1000", "b");
    await games("random", "mcts:1000", "a");
    await games("mcts:100", "random", "a", "new", "other");
    const { body } = await detail();
    expect(body.opponents).toEqual([
      { bot: "mcts:1000", wins: 0, draws: 0, losses: 1, lastAt: 5 },
      { bot: "random", wins: 4, draws: 2, losses: 2, lastAt: 9 },
    ]);
    expect(body.otherRulesGames).toBe(3);
  });

  it("điểm qua các lần tải: mới nhất trước, bỏ bản không đổi gì", async () => {
    await upload(10, 1100, 4);
    await upload(20, 1100, 4);
    await upload(30, 1200, 8);
    const { body } = await detail();
    expect(body.history).toEqual([
      { uploadedAt: 30, elo: 1200, bound: "estimate", games: 8, ordinal: 2.5 },
      { uploadedAt: 10, elo: 1100, bound: "estimate", games: 4, ordinal: 2.5 },
    ]);
  });
});
