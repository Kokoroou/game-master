import type { GameRecord } from "./routes/games";

/**
 * TODO GĐ1: phát lại ván bằng engine Rust biên dịch sang WASM (crates/gm-wasm) và so kết quả với `record.result`.
 * Hiện chưa có engine trong Worker nên mọi ván đều chưa được kiểm chứng (verified = 0, ranked = 0).
 */
export async function verifyRecord(_record: GameRecord): Promise<{ verified: boolean }> {
  return { verified: false };
}
