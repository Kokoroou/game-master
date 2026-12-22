import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { getSpec, variantJson } from "../src/engine/specs";
import { wasmFromSpec, wasmReplay } from "../src/engine/wasm";
import { ApiError } from "../src/errors";
import { decodeNotation, encodeRecord } from "../src/notation";
import { engineRecordJson, verifyRecord } from "../src/verify";
import type { GameRecord } from "../src/routes/games";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { randomRecord, tictactoeRecord, type ApiRecord } from "./records";

beforeEach(clearDb);

async function codeOf(rec: ApiRecord): Promise<string> {
  try {
    await verifyRecord(rec as GameRecord);
    return "ok";
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).status).toBe(422);
    return (e as ApiError).code;
  }
}

describe("verifyRecord (WASM trong Worker)", () => {
  it("ván tic-tac-toe hợp lệ", async () => {
    expect(await codeOf(tictactoeRecord())).toBe("ok");
  });

  it("seed u64 lớn nhất không mất chính xác", async () => {
    const rec = randomRecord("ludo", { preset: "nhanh-2-ngua" }, 2, 18446744073709551615n);
    expect(engineRecordJson(rec as GameRecord)).toContain('"seed":18446744073709551615,');
    expect(await codeOf(rec)).toBe("ok");
    // Lưu ý: engine chấp nhận kết quả may rủi ghi trong record mà không đối chiếu với seed (ADR 0002), nên ván tự
    // khai có xúc xắc không ràng buộc seed; vì vậy ván tự khai không bao giờ tính hạng.
  });

  it.each([
    ["spec_hash sai", { specHash: "b".repeat(64) }, "spec_hash_mismatch"],
    ["thiếu preset nên hash khác (spec mặc định 15×15)", { preset: undefined }, "spec_hash_mismatch"],
    ["nước sai (đặt vào ô đã có quân)", { moves: [0, 0].map((cell) => ({ action: "place", args: { cell } })) }, "illegal_move"],
    ["chưa kết thúc", { moves: [{ action: "place", args: { cell: 0 } }] }, "not_terminal"],
    ["kết quả sai", { result: { winner: 1, returns: [-1, 1] } }, "result_mismatch"],
    ["kết quả sai hình", { result: { returns: "x" } as never }, "bad_record"],
    ["game không có", { gameId: "chess" }, "unknown_game"],
    ["preset không có", { preset: "khong-co" }, "bad_variant"],
    ["tham số ngoài khoảng", { params: { k: 999 } }, "bad_variant"],
  ])("từ chối: %s", async (_n, patch, code) => {
    expect(await codeOf({ ...tictactoeRecord(), ...(patch as Partial<ApiRecord>) })).toBe(code);
  });

  it("biến thể bằng params thay cho preset cho cùng hash", async () => {
    const { preset: _p, ...rest } = tictactoeRecord();
    expect(await codeOf({ ...rest, params: { m: 3, n: 3, k: 3 } })).toBe("ok");
  });

  it("cá ngựa 4 người chơi ngẫu nhiên tới hết ván", async () => {
    const rec = randomRecord("ludo", {}, 4, 2026n);
    expect(rec.moves.some((m) => m.action === "chance")).toBe(true);
    expect(await codeOf(rec)).toBe("ok");
  });
});

describe("POST /api/games với phát lại thật", () => {
  async function post(body: unknown) {
    await insertUser("u1");
    await insertSession("u1", "tok", Date.now() + 3600_000);
    return makeApp().fetchApp("/api/games", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: "gm_session=tok" },
      body: JSON.stringify(body),
    });
  }

  it("ván sai trả 422 với mã lỗi của engine và không ghi gì", async () => {
    const res = await post(tictactoeRecord({ result: { winner: 1, returns: [-1, 1] } }));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("result_mismatch");
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_games").first<{ n: number }>())?.n).toBe(0);
  });

  it("ván với bot hợp lệ: lưu verified=1 nhưng ranked=0", async () => {
    const res = await post(tictactoeRecord({ seats: [{ userId: "u1", botLevel: null }, { userId: null, botLevel: 3 }] }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ verified: true, ranked: false });
  });
});

/**
 * Đo CPU phát lại trong pool Workers (workerd). Lưu ý: trong workerd, đồng hồ (`Date.now`/`performance.now`) chỉ
 * nhích khi có I/O; ta chèn một `await` I/O (truy vấn D1) sau vòng lặp để đọc được thời gian đã trôi.
 */
describe("đo CPU phát lại", () => {
  async function timeReplays(rec: ApiRecord, n: number): Promise<number> {
    const spec = getSpec(rec.gameId)!;
    const vj = variantJson({ preset: rec.preset, params: rec.params });
    const json = engineRecordJson(rec as GameRecord);
    expect(JSON.parse(wasmReplay(spec.json, vj, json))).toMatchObject({ ok: true }); // làm nóng
    await env.DB.prepare("SELECT 1").first();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) wasmReplay(spec.json, vj, json);
    await env.DB.prepare("SELECT 1").first();
    return (performance.now() - t0) / n;
  }

  it("caro 15×15 dài và cá ngựa 4 người", async () => {
    // Caro: chọn ván dài nhất trong vài seed chơi ngẫu nhiên.
    let caro = randomRecord("mnk", { preset: "gomoku-freestyle" }, 2, 1n, 1);
    for (let s = 2; s <= 20; s++) {
      const r = randomRecord("mnk", { preset: "gomoku-freestyle" }, 2, 1n, s);
      if (r.moves.length > caro.moves.length) caro = r;
    }
    const ludo = randomRecord("ludo", {}, 4, 2026n);
    const caroMs = await timeReplays(caro, 50);
    const ludoMs = await timeReplays(ludo, 50);
    console.log(
      `[bench] replay caro 15x15: ${caro.moves.length} nước, ${caroMs.toFixed(3)} ms/ván; ` +
        `cá ngựa 4 người: ${ludo.moves.length} nước, ${ludoMs.toFixed(3)} ms/ván`,
    );
    // Nạp + biên dịch spec (phần cố định của mỗi lần replay; route PvP dùng cache theo isolate nên chỉ trả một lần).
    const ludoSpec = getSpec("ludo")!.json;
    await env.DB.prepare("SELECT 1").first();
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) wasmFromSpec(ludoSpec, "{}").free();
    await env.DB.prepare("SELECT 1").first();
    console.log(`[bench] nạp spec cá ngựa: ${((performance.now() - t0) / 50).toFixed(3)} ms`);
    expect(caroMs).toBeGreaterThanOrEqual(0);
  });
});

describe.each([
  { gameId: "mnk-gravity", variant: { preset: "connect-4" }, players: 2 },
  { gameId: "harvest", variant: { preset: "nhanh" }, players: 3 },
])("game mới: $gameId", ({ gameId, variant, players }) => {
  it("phát lại ván hợp lệ", async () => {
    expect(await codeOf(randomRecord(gameId, variant, players, 2026n))).toBe("ok");
  });

  it("từ chối ván sai", async () => {
    const rec = randomRecord(gameId, variant, players, 2026n);
    expect(await codeOf({ ...rec, specHash: "b".repeat(64) })).toBe("spec_hash_mismatch");
    expect(await codeOf({ ...rec, moves: rec.moves.slice(0, -1) })).toBe("not_terminal");
    const bad: ApiRecord["moves"][number] = gameId === "harvest" ? { action: "khong-co", args: {} } : { action: "place", args: { cell: 0 } };
    expect(await codeOf({ ...rec, moves: [bad, ...rec.moves] })).toBe("illegal_move");
  });

  it("ghi và đọc lại ký hiệu GMN1 (dùng cho /api/archive)", () => {
    const rec = randomRecord(gameId, variant, players, 2026n) as GameRecord;
    const decoded = decodeNotation(encodeRecord(rec));
    expect(decoded.record).toMatchObject({ gameId, specHash: rec.specHash, moves: rec.moves, result: rec.result });
  });
});

describe("mnk-gravity", () => {
  it("cùng mã băm với biến thể do engine native áp (chỉ đặt được hàng đáy)", () => {
    const spec = getSpec("mnk-gravity")!;
    expect(spec.presets).toContain("connect-4");
    const game = wasmFromSpec(spec.json, variantJson({ preset: "connect-4" }));
    const state = game.newGame(1n, 2);
    const cells = (JSON.parse(game.legalMoves(state)) as { args: { cell: number } }[]).map((m) => m.args.cell);
    expect(cells).toEqual([35, 36, 37, 38, 39, 40, 41]);
  });
});
