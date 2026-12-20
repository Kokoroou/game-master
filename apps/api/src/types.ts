export interface Bindings {
  DB: D1Database;
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Email admin, phân tách bằng dấu phẩy (secret). Thiếu = không ai vào được /api/admin. */
  ADMIN_EMAILS?: string;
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
