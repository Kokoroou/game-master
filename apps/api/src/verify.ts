import { getSpec, variantJson } from "./engine/specs";
import { wasmReplay } from "./engine/wasm";
import { ApiError } from "./errors";
import type { GameRecord } from "./routes/games";

/** Chuỗi JSON `GameRecord` theo hợp đồng engine (ADR 0002). `seed` ghi thẳng dạng số JSON để không mất chính xác u64. */
export function engineRecordJson(record: Pick<GameRecord, "specHash" | "seed" | "players" | "moves" | "result">): string {
  if (!/^\d{1,20}$/.test(record.seed)) throw new Error("seed phải là chuỗi chữ số");
  return (
    `{"spec_hash":${JSON.stringify(record.specHash)},"seed":${record.seed},"players":${record.players},` +
    `"moves":${JSON.stringify(record.moves)},"result":${JSON.stringify(record.result)}}`
  );
}

type ReplayOutcome =
  | { ok: true; spec_hash: string; result: { winner: number | null; returns: number[] } }
  | { ok: false; code: string; message: string };

/**
 * Phát lại ván bằng engine Rust (WASM) với spec `games/<gameId>/spec.json` và biến thể (`preset`/`params`) trong record.
 * Hợp lệ → `{ verified: true }`. Sai → ném ApiError 422 với mã lỗi của engine:
 * `spec_hash_mismatch | illegal_move | not_terminal | setup_failed | result_mismatch | bad_record`,
 * hoặc `unknown_game` (không có spec) / `bad_variant` (preset/params không hợp lệ).
 */
export async function verifyRecord(record: GameRecord): Promise<{ verified: boolean }> {
  const spec = getSpec(record.gameId);
  if (!spec) throw new ApiError(422, "unknown_game", `Không có game "${record.gameId}".`);
  let raw: string;
  try {
    raw = wasmReplay(spec.json, variantJson({ preset: record.preset, params: record.params }), engineRecordJson(record));
  } catch (e) {
    // `replay` chỉ ném khi spec/biến thể không nạp được.
    throw new ApiError(422, "bad_variant", `Biến thể không hợp lệ: ${e instanceof Error ? e.message : String(e)}`);
  }
  const out = JSON.parse(raw) as ReplayOutcome;
  if (!out.ok) throw new ApiError(422, out.code, `Ván không hợp lệ (${out.code}): ${out.message}`);
  return { verified: true };
}
