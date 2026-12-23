/** Trần và giá của Studio. Một "ngày" là ngày UTC. */
export const DAY_MS = 24 * 60 * 60 * 1000;
export const DAILY_CREDITS = 20;
export const CONVERT_COST = 1;
export const EVALUATE_COST = 5;
/** Lượt chuyển đổi bằng AI của cả hệ thống mỗi ngày (mỗi lượt gọi mô hình tối đa `1 + MAX_REPAIRS` lần). */
export const DEFAULT_AI_DAILY_LIMIT = 100;
export const MAX_REPAIRS = 2;
export const MAX_RULES_CHARS = 8000;
export const MAX_TITLE = 80;
export const MAX_SPEC_CHARS = 64 * 1024;
export const MAX_REPORT_CHARS = 16 * 1024;
export const MAX_DRAFTS = 20;
export const MAX_OPEN_JOBS = 3;
/** Trần hàng đợi của cả hệ thống, để D1 không đầy. */
export const MAX_QUEUED_JOBS = 200;
export const MAX_JOB_ATTEMPTS = 3;
export const LEASE_MS = 10 * 60 * 1000;
/** Bản nháp và việc bị xoá sau chừng này kể từ lần đổi cuối. */
export const KEEP_MS = 30 * DAY_MS;
/** Bản nháp còn "đang chuyển đổi" quá lâu là request đã đứt: đánh hỏng và hoàn credit. */
export const STUCK_CONVERT_MS = 15 * 60 * 1000;

export const dayOf = (now: number) => Math.floor(now / DAY_MS);
