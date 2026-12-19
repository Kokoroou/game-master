export interface Bindings {
  DB: D1Database;
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
}

export interface SessionUser {
  id: string;
  displayName: string;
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
