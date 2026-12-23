/**
 * Ký hiệu ghi ván GMN1 (ADR 0005) qua engine WASM: ghi GameRecord thành văn bản gọn và đọc lại (kèm kiểm luật).
 */
import { variantJson, type Variant } from "./engine/specs";
import { wasmApplyDiff, wasmNotationDecode, wasmNotationEncode, wasmNotationEncodeMoves, wasmNotationHeader } from "./engine/wasm";
import { ApiError } from "./errors";
import type { GameRecord } from "./routes/games";
import { CATALOG } from "./v1/adapters/wasm/catalog";
import { engineRecordJson } from "./verify";

export interface NotationHeader {
  game: string;
  preset?: string;
  params?: Record<string, number>;
  hash?: string;
  players: number;
  chance_from_seed: boolean;
  /** `{ winner: n }` hoặc `"draw"`; thiếu khi ván chưa xong. */
  result?: { winner: number } | "draw";
  /** Số nước đã đi; chỉ có ở ván chưa xong. */
  moves?: number;
  names?: Record<string, string>;
  tags?: Record<string, string>;
}

export interface EncodeOptions {
  chance?: "auto" | "explicit" | "seed";
  pretty?: boolean;
  names?: Record<string, string>;
  tags?: Record<string, string>;
}

type Failure = { ok: false; code: string; message: string };

function fail(out: Failure): never {
  throw new ApiError(422, out.code, `Ván không hợp lệ (${out.code}): ${out.message}`);
}

const specCache = new Map<string, string[]>();

/** Các bản spec (JSON) của game, bản hiện hành đứng đầu. */
function specsOf(gameId: string): string[] {
  let specs = specCache.get(gameId);
  if (!specs) {
    const sources = CATALOG.get(gameId);
    if (!sources) throw new ApiError(422, "unknown_game", `Không có game "${gameId}".`);
    specs = sources.map((s) => ("diff" in s ? wasmApplyDiff(JSON.stringify(s.base), JSON.stringify(s.diff)) : JSON.stringify(s)));
    specCache.set(gameId, specs);
  }
  return specs;
}

/** Thử từng bản spec tới bản khớp mã băm của ván; không bản nào khớp thì báo lỗi của bản hiện hành. */
function withSpec<T extends { ok: true }>(gameId: string, run: (spec: string) => T | Failure): T {
  let first: ApiError | undefined;
  for (const spec of specsOf(gameId)) {
    let out: T | Failure;
    try {
      out = run(spec);
    } catch (e) {
      first ??= new ApiError(422, "bad_variant", `Biến thể không hợp lệ: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    if (out.ok) return out;
    if (out.code !== "spec_hash_mismatch") fail(out);
    first ??= new ApiError(422, out.code, `Ván không hợp lệ (${out.code}): ${out.message}`);
  }
  throw first!;
}

/**
 * Ghi record thành GMN1; engine phát lại từng nước và đối chiếu kết quả. `result: null` = ván chưa xong (ghi `M<n>`).
 * Sai luật → ApiError 422.
 */
export function encodeRecord(
  record: Pick<GameRecord, "gameId" | "specHash" | "seed" | "players" | "moves" | "result" | "preset" | "params">,
  options: EncodeOptions = {},
): string {
  const variant = variantJson({ preset: record.preset, params: record.params });
  const opts = JSON.stringify(options);
  return withSpec(record.gameId, (spec): { ok: true; text: string } | Failure => {
    if (record.result !== null) return JSON.parse(wasmNotationEncode(spec, variant, engineRecordJson(record), opts));
    const out = JSON.parse(wasmNotationEncodeMoves(spec, variant, record.seed, record.players, JSON.stringify(record.moves), opts)) as
      | { ok: true; text: string }
      | Failure;
    // `notationEncodeMoves` không nhận mã băm: so với mã băm rút gọn trong header.
    if (out.ok && parseHeader(out.text).hash !== record.specHash.slice(0, 8)) {
      return { ok: false, code: "spec_hash_mismatch", message: record.specHash };
    }
    return out;
  }).text;
}

export function parseHeader(text: string): NotationHeader {
  const out = JSON.parse(wasmNotationHeader(text)) as { ok: true; header: NotationHeader } | Failure;
  if (!out.ok) fail(out);
  return out.header;
}

/** Ván xong thì header GMN1 có `W<ghế>` hoặc `W-`. */
export function headerResult(notation: string): { finished: boolean; winner: number | null } {
  const w = /\sW(\d+|-)(?=\s|$)/.exec(notation.split("\n", 1)[0]!)?.[1];
  return { finished: w !== undefined, winner: w === undefined || w === "-" ? null : Number(w) };
}

/**
 * Kết quả của một ván đã lưu (bảng ván lưu không có cột `returns`), `null` khi ván chưa xong. Engine chỉ kết thúc bằng một
 * ghế thắng hoặc hoà cả bàn, nên `returns` ở đây chỉ giữ thứ tự: thắng 1, thua -1, hoà 0.
 */
export function savedResult(notation: string, players: number): { winner: number | null; returns: number[] } | null {
  const { finished, winner } = headerResult(notation);
  if (!finished) return null;
  return { winner, returns: Array.from({ length: players }, (_, seat) => (winner === null ? 0 : seat === winner ? 1 : -1)) };
}

/** Seed u64 lấy thẳng từ dòng header (JSON của engine là số, JS không giữ đủ 64 bit). */
export function headerSeed(text: string): string {
  const line = text.split("\n", 1)[0] ?? "";
  return /(?:^|\s)S(\d{1,20})~?(?=\s|$)/.exec(line)?.[1] ?? "0";
}

export interface DecodedGame {
  header: NotationHeader;
  variant: { preset: string | null; params: Record<string, number> };
  /** GameRecord theo hình của API (seed dạng chuỗi); `result` là null khi ván chưa xong. */
  record: GameRecord;
  moveCount: number;
  winner: number | null;
}

/** Đọc GMN1 và phát lại bằng engine. Ván chưa xong phải ghi `M<n>`. Sai → ApiError 422 với mã lỗi của engine. */
export function decodeNotation(text: string): DecodedGame {
  const header = parseHeader(text);
  const out = withSpec(
    header.game,
    (spec) =>
      JSON.parse(wasmNotationDecode(spec, text)) as
        | {
            ok: true;
            variant: { preset?: string; params?: Record<string, number> };
            spec_hash: string;
            moves: GameRecord["moves"];
            record: { result: { winner: number | null; returns: number[] } } | null;
          }
        | Failure,
  );
  const result = out.record?.result ?? null;
  if (!result && header.moves === undefined) {
    throw new ApiError(422, "not_terminal", "Ván chưa kết thúc và không ghi số nước (M).");
  }
  const variant: Variant = {};
  if (out.variant.preset) variant.preset = out.variant.preset;
  if (out.variant.params && Object.keys(out.variant.params).length > 0) variant.params = out.variant.params;
  const record: GameRecord = {
    gameId: header.game,
    specHash: out.spec_hash,
    seed: headerSeed(text),
    players: header.players,
    moves: out.moves,
    result,
    ...variant,
  };
  return {
    header,
    variant: { preset: variant.preset ?? null, params: variant.params ?? {} },
    record,
    moveCount: out.moves.length,
    winner: result?.winner ?? null,
  };
}
