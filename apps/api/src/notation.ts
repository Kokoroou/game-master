/**
 * Ký hiệu ghi ván GMN1 (ADR 0005) qua engine WASM: ghi GameRecord thành văn bản gọn và đọc lại (kèm kiểm luật).
 */
import { getSpec, variantJson, type Variant } from "./engine/specs";
import { wasmNotationDecode, wasmNotationEncode, wasmNotationHeader } from "./engine/wasm";
import { ApiError } from "./errors";
import type { GameRecord } from "./routes/games";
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

/** Ghi record thành GMN1; engine phát lại từng nước và đối chiếu kết quả. Sai luật → ApiError 422. */
export function encodeRecord(
  record: Pick<GameRecord, "gameId" | "specHash" | "seed" | "players" | "moves" | "result" | "preset" | "params">,
  options: EncodeOptions = {},
): string {
  const spec = getSpec(record.gameId);
  if (!spec) throw new ApiError(422, "unknown_game", `Không có game "${record.gameId}".`);
  let raw: string;
  try {
    raw = wasmNotationEncode(
      spec.json,
      variantJson({ preset: record.preset, params: record.params }),
      engineRecordJson(record),
      JSON.stringify(options),
    );
  } catch (e) {
    throw new ApiError(422, "bad_variant", `Biến thể không hợp lệ: ${e instanceof Error ? e.message : String(e)}`);
  }
  const out = JSON.parse(raw) as { ok: true; text: string } | Failure;
  if (!out.ok) fail(out);
  return out.text;
}

export function parseHeader(text: string): NotationHeader {
  const out = JSON.parse(wasmNotationHeader(text)) as { ok: true; header: NotationHeader } | Failure;
  if (!out.ok) fail(out);
  return out.header;
}

/** Seed u64 lấy thẳng từ dòng header (JSON của engine là số, JS không giữ đủ 64 bit). */
export function headerSeed(text: string): string {
  const line = text.split("\n", 1)[0] ?? "";
  return /(?:^|\s)S(\d{1,20})~?(?=\s|$)/.exec(line)?.[1] ?? "0";
}

export interface DecodedGame {
  header: NotationHeader;
  variant: { preset: string | null; params: Record<string, number> };
  /** GameRecord theo hình của API (seed dạng chuỗi). */
  record: GameRecord;
  moveCount: number;
  winner: number | null;
}

/** Đọc GMN1 và phát lại bằng engine. Chỉ nhận ván đã kết thúc. Sai → ApiError 422 với mã lỗi của engine. */
export function decodeNotation(text: string): DecodedGame {
  const header = parseHeader(text);
  const spec = getSpec(header.game);
  if (!spec) throw new ApiError(422, "unknown_game", `Không có game "${header.game}".`);
  let raw: string;
  try {
    raw = wasmNotationDecode(spec.json, text);
  } catch (e) {
    throw new ApiError(422, "bad_spec", e instanceof Error ? e.message : String(e));
  }
  const out = JSON.parse(raw) as
    | {
        ok: true;
        variant: { preset?: string; params?: Record<string, number> };
        spec_hash: string;
        moves: GameRecord["moves"];
        finished: boolean;
        record: { result: { winner: number | null; returns: number[] } } | null;
      }
    | Failure;
  if (!out.ok) fail(out);
  if (!out.finished || !out.record) {
    throw new ApiError(422, "not_terminal", "Ván chưa kết thúc; chỉ nhập được ván đã xong.");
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
    result: out.record.result,
    ...variant,
  };
  return {
    header,
    variant: { preset: variant.preset ?? null, params: variant.params ?? {} },
    record,
    moveCount: out.moves.length,
    winner: out.record.result.winner,
  };
}
