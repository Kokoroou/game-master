export interface Bindings {
  DB: D1Database;
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Email admin, phân tách bằng dấu phẩy (secret). Thiếu = không ai vào được /api/admin. */
  ADMIN_EMAILS?: string;
  /** Binding Workers AI (`[ai]` trong wrangler.toml); thiếu thì Studio không chuyển đổi được. */
  AI?: { run(model: string, input: object): Promise<unknown> };
  /** Ghi đè mô hình Workers AI mặc định. */
  AI_MODEL?: string;
  /** Trần lượt chuyển đổi bằng AI mỗi ngày của cả hệ thống. */
  STUDIO_AI_DAILY_LIMIT?: string;
  /** Bucket R2 chứa dữ liệu đấu bot (ADR 0015). Thiếu = còn ghi vào D1 như cũ; workflow deploy thêm binding. */
  BOT_DATA?: R2Bucket;
}

export interface SessionUser {
  id: string;
  displayName: string;
  handle: string | null;
  avatarUrl: string | null;
  sessionId: string;
}

export interface Variables {
  auth: SessionUser | null;
}

export type AppEnv = { Bindings: Bindings; Variables: Variables };

declare global {
  namespace Cloudflare {
    interface Env extends Bindings {}
  }
}
