import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const NAME = "0019_bot_versions_by_year.sql";
const OLD = ["0.1", "1.1", "2.3", "3.1", "4.1", "5.2"];
const NEW = ["0.1", "9.1", "11.3", "1.1", "3.1", "4.2"];

const db = () => env.DB;
const seats = (versions: string[]) => JSON.stringify([{ userId: "u1", botLevel: null }, ...versions.map((botVersion) => ({ userId: null, botLevel: 1, botVersion }))]);
const config = (versions: string[]) =>
  JSON.stringify({ games: Object.fromEntries(versions.map((version, i) => [`g${i}`, { defaultLevel: "easy", levels: { easy: { enabled: true, version } } }])) });
const column = async (sql: string) => (await db().prepare(sql).first<{ v: string }>())?.v;

describe("migration đánh lại số bot", () => {
  it("đổi mỗi số major đúng một lần ở mọi chỗ lưu phiên bản", async () => {
    await db().batch([
      db().prepare("INSERT INTO game_master_users (id, display_name, created_at) VALUES ('u1', 'A', 0)"),
      db().prepare("INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, created_by, created_at, seats) VALUES ('g1', 'chess', 'h', '1', 2, '[]', '{}', 'u1', 0, ?)").bind(seats(OLD)),
      db().prepare("INSERT INTO game_master_archived_games (id, user_id, game_id, variant, players, seats, move_count, notation, source, created_at, expires_at) VALUES ('a1', 'u1', 'chess', '{}', 2, ?, 0, '', 'play', 0, 9e15)").bind(seats(OLD)),
      db().prepare("INSERT INTO game_master_match_results (id, source, source_id, game_id, variant, spec_hash, seed, players, end_reason, move_count, verified, ended_at, recorded_at) VALUES (1, 'record', 'g1', 'chess', '{}', 'h', '1', 2, 'rules', 0, 0, 0, 0)"),
      ...OLD.map((v, seat) => db().prepare("INSERT INTO game_master_match_result_seats (result_id, seat, kind, bot_version, place) VALUES (1, ?, 'bot', ?, 1)").bind(seat, v)),
      db().prepare("INSERT INTO game_master_app_config (key, value, updated_at) VALUES ('bots', ?, 0)").bind(config(OLD)),
      db().prepare("INSERT INTO game_master_admin_audit (admin_user_id, admin_email, action, details, created_at) VALUES ('u1', 'a@example.com', 'bots.update', ?, 0)").bind(config(OLD)),
    ]);

    const migration = env.TEST_MIGRATIONS.find((m) => m.name === NAME)!;
    await db().batch(migration.queries.map((q) => db().prepare(q)));

    expect(await column("SELECT seats AS v FROM game_master_games")).toBe(seats(NEW));
    expect(await column("SELECT seats AS v FROM game_master_archived_games")).toBe(seats(NEW));
    expect(await column("SELECT value AS v FROM game_master_app_config WHERE key = 'bots'")).toBe(config(NEW));
    expect(await column("SELECT details AS v FROM game_master_admin_audit")).toBe(config(NEW));
    const { results } = await db().prepare("SELECT bot_version FROM game_master_match_result_seats ORDER BY seat").all<{ bot_version: string }>();
    expect(results.map((r) => r.bot_version)).toEqual(NEW);
  });
});
