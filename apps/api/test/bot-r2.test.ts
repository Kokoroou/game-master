/** Dữ liệu đấu bot khi có R2 (ADR 0015): ghi, đọc, chuyển tiếp từ dữ liệu cũ, mất binding, object hỏng. */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src";
import { heartbeat } from "../src/admin/botStore";
import { sha256Hex } from "../src/crypto";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

const bucket = (env as unknown as { TEST_BUCKET: R2Bucket }).TEST_BUCKET;
const SEED = 7;
const BUILD = "abc123def456";
const SPEC = "a".repeat(64);
const key = `gmk_${"boss".padEnd(43, "x")}`;

beforeEach(async () => {
  await clearDb();
  for (const t of ["bot_ratings", "bot_results", "bot_timing", "bot_campaigns", "bot_pairs", "bot_lots", "bot_objects", "bot_pair_stats", "bot_uploads", "bot_scores", "admin_audit", "api_keys", "error_counts"]) {
    await env.DB.prepare(`DELETE FROM game_master_${t}`).run();
  }
  for (const object of (await bucket.list()).objects) await bucket.delete(object.key);
  await insertUser("boss");
  await env.DB.prepare(
    "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', 'boss', 'boss', 'boss@example.com', 1, 0)",
  ).run();
  await env.DB.prepare("INSERT INTO game_master_api_keys (id, user_id, key_hash, hint, name, created_at) VALUES ('boss', 'boss', ?, 'xxxx', 'test', 0)")
    .bind(await sha256Hex(key))
    .run();
  await insertSession("boss", "tok-boss", Date.now() + 1e9);
});

const send = (r2: boolean, path: string, init: RequestInit = {}) =>
  createApp().fetch(new Request(`${ORIGIN}${path}`, init), { ...env, ADMIN_EMAILS: "boss@example.com", ...(r2 ? { BOT_DATA: bucket } : {}) });
const post = (r2: boolean, path: string, data: unknown) =>
  send(r2, path, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(data) });
const read = async (r2: boolean, path: string) => (await (await send(r2, path, { headers: { Cookie: "gm_session=tok-boss" } })).json()) as any;
const count = async (table: string, where = "") => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM game_master_${table} ${where}`).first<{ n: number }>())!.n;

const bins = (n: number) => Array.from({ length: 48 }, (_, i) => (i === 3 ? n : 0));
const ratings = (results: string, run = "1f-2a") => {
  const n = (set: string) => [...results].filter((c) => set.includes(c)).length;
  const skill = (w: number, l: number) => ({ mu: 25, sigma: 5, ordinal: 10, status: "unranked", wins: w, draws: n("dt"), losses: l, opponents: 1, first_games: 2 });
  const bot = (version: string, name: string, w: number, l: number) => ({
    version, bot: name, bound: "unmeasured", elo: null, ci95: [null, null], games: w + n("dt") + l, openskill: skill(w, l),
  });
  return {
    schema: 1,
    seed: SEED,
    anchor_elo: 1000,
    scales: [{
      id: "tictactoe", name: "TicTacToe", game: "mnk", preset: "tictactoe", spec_hash: SPEC,
      bots: [bot("0.1", "random", n("b"), n("a")), bot("1.1", "mcts:100", n("a"), n("b"))],
      pairs: [{ a: "1.1", b: "0.1", a_bot: "mcts:100", b_bot: "random", a_wins: n("a"), draws: n("dt"), b_wins: n("b"), truncated: n("t"), results }],
      timing: [{ run, bot: "mcts:100", speed: 0.9, bins: bins(5) }],
    }],
  };
};
const upload = async (r2: boolean, results: string, run?: string) => {
  const res = await post(r2, "/api/admin/bot-ratings", ratings(results, run));
  return { status: res.status, body: (await res.json()) as any };
};
const detail = (r2 = true) => read(r2, "/api/admin/bot-detail?scale=tictactoe&bot=mcts:100");
const record = async (r2 = true) => {
  const [o] = (await detail(r2)).opponents;
  return o ? [o.wins, o.draws, o.losses] : null;
};

const lots = (r2: boolean, path: string, data: unknown) => post(r2, `/api/admin/bot-lots/${path}`, data);
const plan = (results = "--------") =>
  lots(true, "plan", { seed: SEED, build: BUILD, pairs: [{ scale: "tictactoe", game: "mnk", preset: "tictactoe", spec_hash: SPEC, bot_a: "mcts:100", bot_b: "random", results }] });
const claim = async (worker: string) =>
  ((await (await lots(true, "claim", { seed: SEED, build: BUILD, worker, threads: 2, seconds: 60, scales: ["tictactoe"] })).json()) as any).lot;
const submit = (r2: boolean, lot: { id: number; count: number }, worker: string, run = "aa-bb") =>
  lots(r2, "submit", { lot: lot.id, worker, results: "a".repeat(lot.count), seconds: 8, threads: 2, timing: [{ run, bot: "random", speed: 1, bins: bins(2) }] });
const merged = async () => (await (await lots(true, "results", { seed: SEED, scales: ["tictactoe"] })).json()) as any;

describe("ghi và đọc qua R2", () => {
  it.each([true, false])("mỗi máy đấu một game: bản tải lên sau không làm mất thang của bản trước (R2: %s)", async (r2) => {
    const other = (results: string) => {
      const file = ratings(results);
      Object.assign(file.scales[0]!, { id: "chess", name: "Chess", game: "chess", preset: null });
      return file;
    };
    await upload(r2, "aabd");
    await post(r2, "/api/admin/bot-ratings", other("bb"));
    // Bản sau mang thang tictactoe chưa đấu ván nào: số của bản đầu vẫn giữ.
    const empty = other("bbb");
    empty.scales.push(ratings("----").scales[0]!);
    await post(r2, "/api/admin/bot-ratings", empty);
    const { data } = (await read(r2, "/api/admin/bots")).ratings;
    const results = Object.fromEntries(data.scales.map((x: any) => [x.id, x.pairs[0].results]));
    expect(results).toEqual({ chess: "bbb", tictactoe: "aabd" });
  });

  it("tải lên: JSON gốc, chuỗi ván và thời gian nằm ở R2, D1 chỉ giữ tổng hợp", async () => {
    const res = await upload(true, "aabd-t");
    expect(res).toMatchObject({ status: 201, body: { games: 5, recorded: 5 } });
    expect([await count("bot_ratings"), await count("bot_results"), await count("bot_timing")]).toEqual([0, 0, 0]);
    const keys = (await bucket.list()).objects.map((o) => o.key.split("/")[1]).sort();
    expect(keys).toEqual(["ledger", "timing", "uploads"]);
    expect((await read(true, "/api/admin/bots")).ratings.data).toEqual(ratings("aabd-t"));
    expect(await record()).toEqual([2, 2, 1]);
    expect((await detail()).history).toEqual([expect.objectContaining({ games: 5, ordinal: 10, elo: null })]);
    const score = await env.DB.prepare("SELECT moves, median_ms FROM game_master_bot_scores WHERE bot = 'mcts:100'").first<any>();
    expect(score.moves).toBe(5);
    expect(score.median_ms).toBeGreaterThan(0);
    for (const o of (await bucket.list()).objects) expect(await (await bucket.get(o.key))!.text()).not.toContain("boss");

    // Gửi lại: không thêm ván, không cộng hai lần; điền chỗ trống thì chỉ tính ván mới, ván đã có giữ nguyên.
    expect((await upload(true, "aabd-t")).body.recorded).toBe(0);
    expect((await upload(true, "bbbbbt")).body.recorded).toBe(1);
    expect(await record()).toEqual([2, 2, 2]);
  });

  it("dữ liệu cũ vẫn đọc được trước khi chuyển; lần ghi đầu vào R2 gộp luôn, không cộng hai lần", async () => {
    await upload(false, "aa--");
    expect(await count("bot_results")).toBe(2);
    expect((await read(true, "/api/admin/bots")).ratings.data).toEqual(ratings("aa--"));
    expect(await record()).toEqual([2, 0, 0]);

    expect((await upload(true, "bbb-", "3c-4d")).body.recorded).toBe(1);
    expect(await record()).toEqual([2, 0, 1]);
    const ledger = (await bucket.list({ prefix: "bot-data/ledger/" })).objects[0]!;
    expect(((await (await bucket.get(ledger.key))!.json()) as any).pairs[0].results).toBe("aab-");
    const timing = (await merged()).timing.map((t: any) => t.run);
    expect(timing).toEqual(["3c-4d"]);
    expect((await detail()).history).toHaveLength(2);
  });

  it("ván đã tải lên được điền vào hàng đợi chia việc", async () => {
    await upload(true, "aabd----");
    await plan();
    expect((await merged()).pairs[0].results).toBe("aabd----");
    expect(await claim("one")).toMatchObject({ from: 4 });
  });

  it("lô nộp vào R2; nộp hai lần bị từ chối; hai lô nộp cùng lúc đều được giữ", async () => {
    await plan();
    const first = await claim("one");
    const second = await claim("two");
    const replies = await Promise.all([submit(true, first, "one", "aa-bb"), submit(true, second, "two", "cc-dd")]);
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    expect((await submit(true, first, "one")).status).toBe(409);
    expect(await count("bot_results")).toBe(0);
    expect(await record()).toEqual([8, 0, 0]);
    const all = await merged();
    expect(all.pairs[0].results).toBe("aaaaaaaa");
    expect(all.timing.map((t: any) => t.run)).toEqual(["aa-bb", "cc-dd"]);
  });

  it("D1 đã trỏ tới R2 mà mất binding: từ chối ghi, đối đầu vẫn đọc được", async () => {
    await plan();
    const lot = await claim("one");
    await upload(true, "aa");
    expect((await upload(false, "bb")).status).toBe(503);
    expect((await submit(false, lot, "one")).status).toBe(503);
    expect([await count("bot_ratings"), await count("bot_results")]).toEqual([0, 0]);
    expect(await record(false)).toEqual([2, 0, 0]);
    expect((await read(false, "/api/admin/bots")).ratings).toBeNull();
  });

  it("object hỏng: không ghi đè, không trả dữ liệu sai", async () => {
    await upload(true, "aa--");
    for (const o of (await bucket.list()).objects) await bucket.put(o.key, "{}");
    expect((await read(true, "/api/admin/bots")).ratings).toBeNull();
    expect((await upload(true, "aaaa")).status).toBe(503);
    expect(await record()).toEqual([2, 0, 0]);
    await expect(heartbeat(env.DB, bucket, 1)).rejects.toThrow(/thiếu hoặc hỏng/);
    expect(await count("bot_objects", "WHERE kind = 'heartbeat'")).toBe(0);
  });

  it("heartbeat ghi object mới nhất Worker đọc được", async () => {
    await upload(true, "aa");
    const seen = await heartbeat(env.DB, bucket, 123);
    expect(await bucket.head(seen)).not.toBeNull();
    expect(await count("bot_objects", "WHERE kind = 'heartbeat' AND updated_at = 123")).toBe(1);
  });
});
