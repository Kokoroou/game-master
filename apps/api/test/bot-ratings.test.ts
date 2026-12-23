import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src";
import { MAX_RATINGS_BYTES } from "../src/admin/botRatings";
import { sha256Hex } from "../src/crypto";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

const PATH = "/api/admin/bot-ratings";
const keyOf = (id: string) => `gmk_${id.padEnd(43, "x")}`;

beforeEach(async () => {
  await clearDb();
  for (const t of ["bot_ratings", "bot_results", "admin_audit", "user_bans", "api_keys"]) await env.DB.prepare(`DELETE FROM game_master_${t}`).run();
  await insertUser("user");
  await insertUser("boss");
  for (const [id, email] of [["user", "user@example.com"], ["boss", "Boss@example.com"]] as const) {
    await env.DB.prepare(
      "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?1, ?1, ?2, 1, 0)",
    )
      .bind(id, email)
      .run();
    await env.DB.prepare("INSERT INTO game_master_api_keys (id, user_id, key_hash, hint, name, created_at) VALUES (?1, ?1, ?2, 'xxxx', 'test', 0)")
      .bind(id, await sha256Hex(keyOf(id)))
      .run();
    await insertSession(id, `tok-${id}`, Date.now() + 1e9);
  }
});

/** Một thang nhỏ có đủ các trường mới của `gm ratings`: OpenSkill, lợi thế đi trước, thời gian mỗi nước. */
const skill = (wins: number, draws: number, losses: number) => ({
  mu: 25, sigma: 5, ordinal: 10, status: "unranked", wins, draws, losses, opponents: 1, first_games: 2,
});
const bot = (version: string, name: string, record: [number, number, number]) => ({
  version, bot: name, bound: "unmeasured", elo: null, ci95: [null, null], games: record[0] + record[1] + record[2], openskill: skill(...record),
});
const tiny = (results: string) => {
  const n = (set: string) => [...results].filter((c) => set.includes(c)).length;
  return {
    schema: 1,
    seed: 7,
    anchor_elo: 1000,
    scales: [{
      id: "tictactoe", name: "TicTacToe", game: "mnk", preset: "tictactoe", spec_hash: "a".repeat(64),
      bots: [bot("0.1", "random", [n("b"), n("dt"), n("a")]), bot("1.1", "mcts:100", [n("a"), n("dt"), n("b")])],
      pairs: [{ a: "1.1", b: "0.1", a_bot: "mcts:100", b_bot: "random", a_wins: n("a"), draws: n("dt"), b_wins: n("b"), truncated: n("t"), results }],
      balance: { games: 0, first_score: 0, draw_rate: 0, advantage: null },
      timing: [{ run: "1f-2a", bot: "mcts:100", speed: 0.9, bins: Array.from({ length: 48 }, (_, i) => (i === 3 ? 5 : 0)) }],
    }],
  };
};

/** File dựng sẵn cỡ như `gm ratings` sinh ra (số bịa): hai thang, có bot đã đo, mốc và chưa đo. */
const sample = () => {
  const data = tiny("aabd-t");
  const [scale] = data.scales;
  Object.assign(scale!.bots[0]!, { bound: "anchor", elo: 1000 });
  Object.assign(scale!.bots[1]!, { bound: "estimate", elo: 1234, ci95: [1200, 1268] });
  data.scales.push({ ...tiny("----").scales[0]!, id: "gomoku", name: "Gomoku", preset: "gomoku-freestyle" });
  return data;
};
const published = sample();

function send(path: string, init: RequestInit = {}) {
  return createApp().fetch(new Request(`${ORIGIN}${path}`, init), { ...env, ADMIN_EMAILS: "boss@example.com" });
}
const upload = (headers: Record<string, string>, body: unknown = published) =>
  send(PATH, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
const bearer = (id: string) => ({ Authorization: `Bearer ${keyOf(id)}` });
const stored = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_bot_ratings").first<{ n: number }>())!.n;
const readBots = async () =>
  (await (await send("/api/admin/bots", { headers: { Cookie: "gm_session=tok-boss" } })).json()) as { ratings: { data: unknown; uploadedAt: number } | null };

describe("tải lên Elo của bot", () => {
  it("chỉ khoá API của admin được tải; cookie admin không có tác dụng", async () => {
    expect((await upload({})).status).toBe(401);
    expect((await upload({ Cookie: "gm_session=tok-boss", Origin: ORIGIN })).status).toBe(401);
    expect((await upload(bearer("unknown"))).status).toBe(401);
    expect((await upload(bearer("user"))).status).toBe(403);
    // Cookie admin đi kèm không nâng quyền cho khoá thường.
    expect((await upload({ ...bearer("user"), Cookie: "gm_session=tok-boss" })).status).toBe(403);
    await env.DB.prepare("INSERT INTO game_master_user_bans (user_id, reason, banned_by, created_at) VALUES ('boss', NULL, 'x', 0)").run();
    expect((await upload(bearer("boss"))).status).toBe(403);
    expect(await stored()).toBe(0);
  });

  it("file của `gm ratings` được nhận; trang quản trị đọc bản mới nhất và có nhật ký", async () => {
    expect((await readBots()).ratings).toBeNull();
    const res = await upload(bearer("boss"));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ scales: published.scales.length });
    expect((await readBots()).ratings!.data).toEqual(published);
    // Điểm chỉ admin đọc được.
    expect((await send("/api/admin/bots")).status).toBe(401);
    expect((await send("/api/admin/bots", { headers: { Cookie: "gm_session=tok-user" } })).status).toBe(403);

    const next = { ...published, seed: 1 };
    expect((await upload(bearer("boss"), next)).status).toBe(201);
    expect((await readBots()).ratings!.data).toEqual(next);
    const audit = await env.DB.prepare("SELECT action, admin_user_id, details FROM game_master_admin_audit").all<{ action: string; admin_user_id: string; details: string }>();
    expect(audit.results.map((a) => [a.action, a.admin_user_id])).toEqual([["bots.ratings", "boss"], ["bots.ratings", "boss"]]);
    expect(JSON.stringify(audit.results)).not.toContain("gmk_");
  });

  it("từ chối dữ liệu sai hình dạng, số ván không khớp, body quá lớn", async () => {
    const edit = (fn: (r: typeof published) => void) => {
      const r = structuredClone(published);
      fn(r);
      return r;
    };
    const bad: unknown[] = [
      "not json",
      {},
      { ...published, schema: 2 },
      { ...published, extra: 1 },
      edit((r) => void (r.scales[0]!.pairs[0]!.a_wins += 1)),
      edit((r) => void (r.scales[0]!.bots[0]!.games += 1)),
      edit((r) => void (r.scales[0]!.name = "<img>")),
      edit((r) => void r.scales.push(r.scales[0]!)),
    ];
    for (const body of bad) expect((await upload(bearer("boss"), body)).status).toBe(400);
    expect((await upload(bearer("boss"), " ".repeat(MAX_RATINGS_BYTES + 1))).status).toBe(413);
    expect(await stored()).toBe(0);
  });
});

interface Row {
  id: number;
  scale: string;
  bot_a: string;
  bot_b: string;
  game_index: number;
  result: string;
  first_seat: string;
}
const ledger = async () =>
  (await env.DB.prepare("SELECT id, scale, bot_a, bot_b, game_index, result, first_seat FROM game_master_bot_results ORDER BY id").all<Row>()).results;

describe("sổ kết quả đấu bot", () => {
  it("nhận các trường mới và ghi mỗi ván đã đấu một dòng, ghế đi trước đổi theo số thứ tự", async () => {
    const res = await upload(bearer("boss"), tiny("ab-d"));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ games: 3, recorded: 3 });
    expect((await readBots()).ratings!.data).toEqual(tiny("ab-d"));
    expect((await ledger()).map((r) => [r.game_index, r.result, r.first_seat])).toEqual([[0, "a", "a"], [1, "b", "b"], [3, "d", "b"]]);
    expect((await ledger())[0]).toMatchObject({ scale: "tictactoe", bot_a: "mcts:100", bot_b: "random" });
  });

  it("gửi lại không tạo dòng mới; ván mới được cấp mã lớn hơn và dòng cũ không đổi", async () => {
    await upload(bearer("boss"), tiny("ab-d"));
    const first = await ledger();
    expect(await (await upload(bearer("boss"), tiny("ab-d"))).json()).toMatchObject({ recorded: 0 });
    // Ván 0 gửi lại với kết quả khác không sửa được sổ.
    expect(await (await upload(bearer("boss"), tiny("bbad"))).json()).toMatchObject({ recorded: 1 });
    const now = await ledger();
    expect(now.slice(0, 3)).toEqual(first);
    expect(now[3]).toMatchObject({ game_index: 2, result: "a" });
    expect(now[3]!.id).toBeGreaterThan(first[2]!.id);
  });

  it("từ chối trường mới sai hình dạng", async () => {
    const edit = (fn: (s: ReturnType<typeof tiny>["scales"][number]) => void) => {
      const r = tiny("ab");
      fn(r.scales[0]!);
      return r;
    };
    const bad = [
      edit((s) => void (s.bots[0]!.openskill.wins += 1)),
      edit((s) => void (s.bots[0]!.openskill.status = "pro")),
      edit((s) => void s.timing[0]!.bins.pop()),
      edit((s) => void (s.timing[0]!.run = "<x>")),
      edit((s) => void (s.balance.first_score = 2)),
    ];
    for (const body of bad) expect((await upload(bearer("boss"), body)).status).toBe(400);
    expect(await ledger()).toEqual([]);
  });
});
