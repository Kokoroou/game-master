import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordResultStmts } from "../src/results";
import { ARCHIVE_TTL_MS } from "../src/routes/archive";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { tictactoeRecord, type ApiRecord } from "./records";

beforeEach(clearDb);

type Stats = Record<string, Record<string, { games: number; humanWins: number; botWins: number; draws: number }>>;

async function setup() {
  const app = makeApp();
  const admin = { ...env, ADMIN_EMAILS: "boss@example.com" };
  for (const [id, email] of [["a1", "boss@example.com"], ["u1", "an@example.com"]] as const) {
    await insertUser(id, id);
    await insertSession(id, `tok-${id}`, Date.now() + 3600_000);
    await env.DB.prepare(
      "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?, ?, ?, 1, 0)",
    )
      .bind(`g-${id}`, id, email)
      .run();
  }
  const get = async <T>(path: string) => (await (await app.app.fetch(new Request(`${ORIGIN}${path}`, { headers: { Cookie: "gm_session=tok-a1" } }), admin)).json()) as T;
  const save = async (body: unknown) => {
    const res = await app.fetchApp("/api/archive", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: "gm_session=tok-u1" },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string; notation: string }).id;
  };
  return { app, get, save };
}

const me = { userId: "u1", botLevel: null };
const bot = { userId: null, botLevel: 2 };
const guest = { userId: null, botLevel: null };

const vsBot = (seats: ApiRecord["seats"], extra: Partial<ApiRecord> = {}) => tictactoeRecord({ seats: seats!, ...extra });

describe("thống kê đọc ván web lưu", () => {
  it("số ván, ván gần đây và tỉ lệ thắng thua lấy từ cả ván lưu và ván cũ", async () => {
    const { app, get, save } = await setup();
    const win = await save(vsBot([me, bot])); // người (ghế 0) thắng
    await save(vsBot([bot, me])); // bot (ghế 0) thắng
    const unfinished = vsBot([me, bot]);
    const open = await save({ ...unfinished, moves: unfinished.moves.slice(0, 2), result: null });
    await save(vsBot([me, guest])); // hai người: không tính thắng thua với bot
    await save(vsBot([guest, bot])); // người lưu không ngồi ghế nào
    // Tệp nhập không được đếm; ván đã hết hạn lịch sử vẫn đếm nhờ sổ kết quả.
    const imported = await app.fetchApp("/api/archive/import", {
      method: "POST",
      headers: { "Content-Type": "text/plain", Origin: ORIGIN, Cookie: "gm_session=tok-u1" },
      body: (await env.DB.prepare("SELECT notation FROM game_master_archived_games WHERE id = ?").bind(win).first<{ notation: string }>())!.notation,
    });
    expect(imported.status).toBe(201);
    await env.DB.prepare("UPDATE game_master_archived_games SET seats = ? WHERE source = 'import'").bind(JSON.stringify([me, bot])).run();
    const expired = await save(vsBot([me, bot]));
    await env.DB.prepare("UPDATE game_master_archived_games SET expires_at = ? WHERE id = ?").bind(Date.now() - 1, expired).run();
    // Ván cũ ghi qua POST /api/games.
    const old = Date.now() - ARCHIVE_TTL_MS / 2;
    await env.DB.prepare(
      `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, verified, created_by, created_at, seats)
       VALUES ('old', 'mnk', 'h', '1', 2, '[{}]', '{"winner":null,"returns":[0,0]}', 1, 'u1', ?, ?)`,
    )
      .bind(old, JSON.stringify([me, bot]))
      .run();
    // Dòng chèn thẳng vào `games` (không qua API) cần ghi bù vào sổ như lúc dọn.
    await env.DB.batch(recordResultStmts(env.DB, Date.now(), "g.id = ?2", "old"));

    const bots = await get<{ stats: Stats; sampledGames: number }>("/api/admin/bots");
    expect(bots.sampledGames).toBe(4);
    expect((bots as { unverifiedGames?: number }).unverifiedGames).toBeGreaterThanOrEqual(0);
    expect(bots.stats["mnk"]!["medium"]).toEqual({ games: 4, humanWins: 2, botWins: 1, draws: 1 });

    const list = await get<{ items: { id: string; gamesCount: number; lastActiveAt: number }[] }>("/api/admin/users?sort=active");
    expect(list.items.find((u) => u.id === "u1")!.gamesCount).toBe(7);
    expect(list.items.find((u) => u.id === "a1")!.gamesCount).toBe(0);

    const detail = await get<{
      user: { gamesCount: number };
      recentGames: { id: string; result: { winner: number | null; returns: number[] } | null; verified: boolean }[];
    }>("/api/admin/users/u1");
    expect(detail.user.gamesCount).toBe(7);
    expect(detail.recentGames).toHaveLength(6);
    expect(detail.recentGames.at(-1)!.id).toBe("old");
    expect(detail.recentGames.map((g) => g.id)).not.toContain(expired);
    expect(detail.recentGames.find((g) => g.id === win)).toMatchObject({ result: { winner: 0, returns: [1, -1] }, verified: true });
    expect(detail.recentGames.find((g) => g.id === open)!.result).toBeNull();
  });

  it("ván lưu tính vào lần hoạt động gần nhất", async () => {
    const { get, save } = await setup();
    await save(vsBot([me, bot]));
    const at = Date.now() + 1_000_000;
    await env.DB.prepare("UPDATE game_master_archived_games SET created_at = ?").bind(at).run();
    const list = await get<{ items: { id: string; lastActiveAt: number }[] }>(`/api/admin/users?sort=active&activeFrom=${at}`);
    expect(list.items).toMatchObject([{ id: "u1", lastActiveAt: at }]);
  });
});
