import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src";
import { sha256Hex } from "../src/crypto";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

const keyOf = (id: string) => `gmk_${id.padEnd(43, "x")}`;
const BUILD = "abc123def456";
const SEED = 7;

beforeEach(async () => {
  await clearDb();
  for (const t of ["bot_campaigns", "bot_scale_builds", "bot_pairs", "bot_lots", "bot_timing", "bot_results", "admin_audit", "api_keys"]) {
    await env.DB.prepare(`DELETE FROM game_master_${t}`).run();
  }
  for (const [id, email] of [["user", "user@example.com"], ["boss", "boss@example.com"]] as const) {
    await insertUser(id);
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

const send = (path: string, init: RequestInit = {}) =>
  createApp().fetch(new Request(`${ORIGIN}${path}`, init), { ...env, ADMIN_EMAILS: "boss@example.com" });
const call = (path: string, data: unknown, id = "boss") =>
  send(`/api/admin/bot-lots/${path}`, { method: "POST", headers: { Authorization: `Bearer ${keyOf(id)}` }, body: JSON.stringify(data) });
const admin = (path: string, data?: unknown) =>
  send(`/api/admin/${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers: { Cookie: "gm_session=tok-boss", Origin: ORIGIN },
    body: data === undefined ? undefined : JSON.stringify(data),
  });

const pair = (bot_b: string, results: string) => ({
  scale: "tictactoe",
  game: "mnk",
  preset: "tictactoe",
  spec_hash: "0".repeat(64),
  bot_a: "mcts:100",
  bot_b,
  results,
});
const plan = (pairs = [pair("random", "--------")], build = BUILD) => call("plan", { seed: SEED, build, pairs });
interface Lot {
  id: number;
  bot_b: string;
  from: number;
  count: number;
}
const claim = async (worker: string, threads = 2) =>
  (await (await call("claim", { seed: SEED, build: BUILD, worker, threads, seconds: 60, scales: ["tictactoe"] })).json()) as { lot: Lot | null; pending?: number };
const submit = (lot: Lot, worker: string, results = "a".repeat(lot.count)) => call("submit", { lot: lot.id, worker, results, seconds: 8, threads: 2 });
const results = async () =>
  ((await (await call("results", { seed: SEED, scales: ["tictactoe"] })).json()) as { pairs: { bot_b: string; results: string }[] }).pairs.map((p) => p.results);
const ledger = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_bot_results").first<{ n: number }>())!.n;

describe("chia lô đấu bot", () => {
  it("chỉ khoá API của admin được xin việc", async () => {
    expect((await call("claim", {}, "user")).status).toBe(403);
    expect((await call("claim", {}, "nobody")).status).toBe(401);
    expect((await send("/api/admin/bot-lots/claim", { method: "POST", headers: { Cookie: "gm_session=tok-boss", Origin: ORIGIN } })).status).toBe(401);
  });

  it("hai máy nhận hai dải ván khác nhau; nộp đúng một lần; cặp ít ván được ưu tiên", async () => {
    expect((await plan([pair("random", "ab------"), pair("mcts:10", "--------")])).status).toBe(200);
    const first = (await claim("one")).lot!;
    expect(first).toMatchObject({ bot_b: "mcts:10", from: 0, count: 4 });
    const second = (await claim("two")).lot!;
    expect(second).toMatchObject({ bot_b: "mcts:10", from: 4, count: 4 });
    expect((await claim("three")).lot).toMatchObject({ bot_b: "random", from: 2 });

    expect((await submit(first, "two")).status).toBe(409);
    expect((await submit(first, "one", "a")).status).toBe(400);
    expect((await submit(first, "one", "abdt")).status).toBe(200);
    expect((await submit(first, "one", "bbbb")).status).toBe(409);
    expect(await results()).toEqual(["ab------", "abdt----"]);
    expect(await ledger()).toBe(4);
    const rows = await env.DB.prepare("SELECT game_index, first_seat, result FROM game_master_bot_results ORDER BY game_index").all();
    expect(rows.results.map((r) => [r.game_index, r.first_seat, r.result])).toEqual([[0, "a", "a"], [1, "b", "b"], [2, "a", "d"], [3, "b", "t"]]);
  });

  it("ván đã có trong sổ (tải lên không qua chia việc) không giao đấu lại", async () => {
    const insert = (bot_a: string, bot_b: string, index: number, result: string) =>
      env.DB.prepare(
        `INSERT INTO game_master_bot_results (scale, game, preset, spec_hash, seed, bot_a, bot_b, game_index, first_seat, result, recorded_at)
         VALUES ('tictactoe', 'mnk', 'tictactoe', ?1, ?2, ?3, ?4, ?5, 'a', ?6, 0)`,
      )
        .bind("0".repeat(64), SEED, bot_a, bot_b, index, result)
        .run();
    for (const i of [0, 1, 2, 3]) await insert("mcts:100", "random", i, "a");
    await insert("mcts:10", "mcts:100", 0, "a");
    await insert("mcts:10", "mcts:100", 5, "a"); // ngoài kế hoạch 4 ván
    await plan([pair("random", "----"), pair("mcts:10", "----")]);
    expect(await results()).toEqual(["aaaa", "b---"]);
    expect((await claim("one")).lot).toMatchObject({ bot_b: "mcts:10", from: 1, count: 3 });
  });

  it("cỡ lô theo thời gian đo được; hết ván trống thì báo còn bao nhiêu ván đang chờ", async () => {
    await plan([pair("random", "-".repeat(500))]);
    const first = (await claim("one")).lot!;
    expect(first.count).toBe(4);
    await submit(first, "one");
    // 8 giây, 4 ván trên 2 luồng = 4 giây mỗi ván một luồng; 60 giây trên 2 luồng vừa 30 ván.
    expect((await claim("one")).lot).toMatchObject({ from: 4, count: 30 });

    await plan([pair("mcts:10", "--")]);
    await env.DB.prepare("DELETE FROM game_master_bot_pairs WHERE bot_b = 'random'").run();
    await claim("one");
    expect(await claim("two")).toEqual({ lot: null, pending: 2 });
  });

  it("lô quá hạn được giao lại; nộp muộn vẫn nhận nếu chưa huỷ; gia hạn giữ lô", async () => {
    await plan([pair("random", "----")]);
    const first = (await claim("one")).lot!;
    expect((await call("renew", { lot: first.id, worker: "one" })).status).toBe(200);
    expect((await claim("two")).lot).toBeNull();
    await env.DB.prepare("UPDATE game_master_bot_lots SET expires_at = 0").run();
    expect((await claim("two")).lot).toMatchObject({ from: 0, count: 4 });
    expect((await submit(first, "one")).status).toBe(200);
    expect(await ledger()).toBe(4);
  });

  it("huỷ khoá bằng khoá API hoặc trang quản trị: ván trở về hàng đợi, lô cũ không nộp được", async () => {
    await plan([pair("random", "--------")]);
    const first = (await claim("one")).lot!;
    const second = (await claim("two")).lot!;
    expect(await (await call("release", { seed: SEED, worker: "one" })).json()).toEqual({ cancelled: 1 });
    expect((await submit(first, "one")).status).toBe(409);
    expect((await call("renew", { lot: first.id, worker: "one" })).status).toBe(409);

    const board = (await (await admin("lots")).json()) as { open: { id: number; state: string }[]; scales: unknown[] };
    expect(board.open).toEqual([expect.objectContaining({ id: second.id, state: "claimed", worker: "two" })]);
    expect(board.scales).toEqual([{ seed: SEED, scale: "tictactoe", done: 0, total: 8, msLeft: 0, unmeasured: 8 }]);
    expect(await (await admin("lots/cancel", { id: second.id })).json()).toEqual({ cancelled: 1 });
    expect((await submit(second, "two")).status).toBe(409);
    await claim("three", 4);
    expect(await (await admin("lots/cancel", {})).json()).toEqual({ cancelled: 1 });
    expect((await claim("four", 4)).lot).toMatchObject({ from: 0, count: 8 });
    const audit = await env.DB.prepare("SELECT action FROM game_master_admin_audit").all();
    expect(audit.results).toEqual([{ action: "bots.lots.cancel" }, { action: "bots.lots.cancel" }]);
  });

  it("từ chối bản build khác cho tới khi admin đổi bản; kết quả đã nộp giữ nguyên", async () => {
    await plan([pair("random", "ab--")]);
    const held = (await claim("one")).lot!;
    expect((await plan(undefined, "fff000fff000")).status).toBe(409);
    expect((await call("claim", { seed: SEED, build: "fff000fff000", worker: "x", threads: 1, seconds: 60, scales: ["tictactoe"] })).status).toBe(409);
    expect((await admin("lots/reset-build", {})).status).toBe(200);
    expect((await submit(held, "one")).status).toBe(409);
    expect((await plan([pair("random", "----")], "fff000fff000")).status).toBe(200);
    expect(await results()).toEqual(["ab--"]);
  });
});

it("đọc các lô đang giữ qua index riêng, không quét lô đã xong", async () => {
  const { results } = await env.DB.prepare(
    "EXPLAIN QUERY PLAN SELECT * FROM game_master_bot_lots WHERE state = 'claimed' ORDER BY id LIMIT 500",
  ).all<{ detail: string }>();
  expect(results.map((r) => r.detail).join()).toContain("game_master_bot_lots_claimed");
});

describe("bản build theo từng thang", () => {
  const NEW = "1111aaaa2222";
  const other = { ...pair("random", "----"), scale: "nim", game: "nim", preset: null };
  const planScale = (pairs: (typeof other | ReturnType<typeof pair>)[], builds: Record<string, string>) => call("plan", { seed: SEED, builds, pairs });
  const claimScale = (scale: string, build: string, worker = "new") =>
    call("claim", { seed: SEED, builds: { [scale]: build }, worker, threads: 2, seconds: 60, scales: [scale] });

  it("game mới không chặn game đang đấu; chỉ thang đổi mã bị từ chối", async () => {
    expect((await planScale([pair("random", "--------")], { tictactoe: BUILD })).status).toBe(200);
    expect((await planScale([other], { nim: NEW })).status).toBe(200);
    expect((await claimScale("tictactoe", BUILD)).status).toBe(200);
    expect((await claimScale("nim", NEW)).status).toBe(200);
    expect((await claimScale("tictactoe", NEW)).status).toBe(409);
    expect((await planScale([pair("random", "--------")], { tictactoe: NEW })).status).toBe(409);
    expect((await admin("lots/reset-build", {})).status).toBe(200);
    expect((await claimScale("tictactoe", NEW)).status).toBe(409);
    expect((await planScale([pair("random", "--------")], { tictactoe: NEW })).status).toBe(200);
  });

  it("không chen vào thang máy bản cũ đang đấu, nhưng đấu được thang khác", async () => {
    expect((await plan()).status).toBe(200);
    const lot = (await claim("old")).lot!;
    expect((await planScale([pair("random", "--------")], { tictactoe: NEW })).status).toBe(409);
    expect((await planScale([other], { nim: NEW })).status).toBe(200);
    expect((await submit(lot, "old")).status).toBe(200);
    expect((await planScale([pair("random", "--------")], { tictactoe: NEW })).status).toBe(409);
    expect((await admin("lots/reset-build", {})).status).toBe(200);
    expect((await planScale([pair("random", "--------")], { tictactoe: NEW })).status).toBe(200);
    expect((await plan()).status).toBe(409);
  });

  it("cần đúng một trong build và builds, đủ cho mọi thang", async () => {
    expect((await call("plan", { seed: SEED, pairs: [other] })).status).toBe(400);
    expect((await call("plan", { seed: SEED, build: BUILD, builds: { nim: NEW }, pairs: [other] })).status).toBe(400);
    expect((await planScale([other], { tictactoe: NEW })).status).toBe(400);
  });
});
