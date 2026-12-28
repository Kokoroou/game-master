import { V1Error } from "./errors";
import { movetextBody } from "./transcript";

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export const SESSION_TTL_MS = DAY_MS;
/** Chỉ gia hạn khi lần gia hạn trước đã quá 1 giờ, để đỡ lượt ghi. */
export const SESSION_REFRESH_MS = HOUR_MS;
export const MAX_SESSIONS = 10;

export const DAILY_CALLS = 5000;
export const DAILY_CREDITS = 1000;

/** Hạn mức riêng của một tài khoản; `null` hoặc bỏ trống = dùng hằng số chung ở trên. */
export interface QuotaOverride {
  calls?: number | null;
  credits?: number | null;
}

export const dailyLimits = (override: QuotaOverride = {}) => ({
  calls: override.calls ?? DAILY_CALLS,
  credits: override.credits ?? DAILY_CREDITS,
});
/** Lần dùng gần nhất của khoá chỉ ghi lại sau chừng này, để đỡ lượt ghi. */
export const LAST_USED_STEP_MS = 60 * 1000;
/** Giữ bộ đếm của vài ngày gần nhất. */
export const USAGE_KEEP_DAYS = 7;

export const MAX_BODY_BYTES = 128 * 1024;
/** Gợi ý bằng bot chỉ kèm vài nước mới: CPU của request phải chừa cho bot. */
export const MAX_BOT_MOVES = 2;

/** Cứ chừng này nước lại giữ một bản chụp thế cờ, để lùi không phải dựng lại cả ván. */
export const CHECKPOINT_EVERY = 50;

/**
 * Trần CPU (10 ms mỗi request ở gói miễn phí). Đọc hay áp một nước tốn thời gian gần tỉ lệ với cỡ bàn (số ô, hoặc số nước
 * hợp lệ nếu nhiều hơn), cộng một phần cố định, vì engine sinh mã cho mọi nước hợp lệ ở từng thế cờ. Số nước tối đa là
 * `WORK / (cỡ bàn + OVERHEAD)`. Số đo: `test/v1/cpu.test.ts`, ADR 0013 mục 14.
 */
export const MAX_BOARD_CELLS = 625;
/**
 * Khôi phục ván chạy lại cả luật ở từng nước. Trên bàn lớn có luật quét cả bàn (lật quân) mức 5000 vượt ngân sách,
 * nên từ `largeCells` dùng `largeWork`.
 */
const TRANSCRIPT = { work: 5000, largeWork: 3500, largeCells: 256, overhead: 60 };
const BATCH = { work: 4500, overhead: 55 };

export const maxTranscriptMoves = (size: number) =>
  Math.floor((size < TRANSCRIPT.largeCells ? TRANSCRIPT.work : TRANSCRIPT.largeWork) / (size + TRANSCRIPT.overhead));
export const maxBatchMoves = (size: number) => Math.floor(BATCH.work / (size + BATCH.overhead));

export function checkBoard(cells: number): void {
  if (cells > MAX_BOARD_CELLS) {
    throw new V1Error(422, "bad_variant", `Bàn có ${cells} ô; API nhận tối đa ${MAX_BOARD_CELLS} ô.`);
  }
}

export function checkTranscript(text: string, moves: number | null, size: number): void {
  // Thiếu `M<n>` thì ước lượng theo độ dài: hầu hết mã nước dài từ hai ký tự.
  const count = moves ?? Math.ceil(movetextBody(text).replace(/ /g, "").length / 2);
  const max = maxTranscriptMoves(size);
  if (count > max) {
    throw new V1Error(413, "too_large", `transcript dài quá: bàn này nhận tối đa ${max} nước. Tạo ván mới rồi gửi các nước theo lô.`);
  }
}

export function checkBatch(moves: number, size: number): void {
  const max = maxBatchMoves(size);
  if (moves > max) {
    throw new V1Error(413, "too_large", `Quá nhiều nước mới trong một request: bàn này nhận tối đa ${max} nước mỗi lô.`);
  }
}
