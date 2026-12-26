import { env } from "cloudflare:workers";
import { createApp } from "../src";
import { sha256Hex } from "../src/crypto";
import type { OAuthProvider, ProviderName, ProviderProfile, ProviderRegistry } from "../src/oauth/types";

export const ORIGIN = "https://game.kokoroou.com";

/** Bản giả: `code` chính là khoá tra hồ sơ; code lạ bị từ chối. */
export class FakeProvider implements OAuthProvider {
  profiles = new Map<string, ProviderProfile>();
  lastVerifier: string | null = null;
  constructor(private readonly name: ProviderName) {}
  authorizationUrl({ state, codeChallenge, redirectUri }: { state: string; codeChallenge: string; redirectUri: string }): URL {
    const url = new URL(`https://fake.${this.name}.test/authorize`);
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("redirect_uri", redirectUri);
    return url;
  }
  async fetchProfile({ code, codeVerifier }: { code: string; codeVerifier: string }): Promise<ProviderProfile> {
    this.lastVerifier = codeVerifier;
    const p = this.profiles.get(code);
    if (!p) throw new Error("bad code");
    return p;
  }
}

export function makeApp(options: Pick<Parameters<typeof createApp>[0] & object, "rateLimits"> = {}) {
  const google = new FakeProvider("google");
  const providers: ProviderRegistry = () => ({ google });
  const app = createApp({ ...options, providers });
  const fetchApp = (path: string, init: RequestInit = {}) => app.fetch(new Request(`${ORIGIN}${path}`, init), env);
  return { app, fetchApp, google };
}

export function cookieJar() {
  const jar = new Map<string, string>();
  return {
    absorb(res: Response) {
      for (const line of res.headers.getSetCookie()) {
        const [pair = ""] = line.split(";");
        const eq = pair.indexOf("=");
        const name = pair.slice(0, eq);
        const value = pair.slice(eq + 1);
        if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(line) || value === "") jar.delete(name);
        else jar.set(name, value);
      }
    },
    header(): string {
      return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => void jar.set(name, value),
  };
}

export async function clearDb() {
  for (const t of ["rate_limits", "match_result_seats", "match_results", "archived_games", "pending_signups", "match_seats", "matches", "rating_events", "ratings", "games", "sessions", "oauth_accounts", "users"]) {
    await env.DB.prepare(`DELETE FROM game_master_${t}`).run();
  }
}

export async function insertSession(userId: string, token: string, expiresAt: number) {
  await env.DB.prepare("INSERT INTO game_master_sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(token), userId, expiresAt, Date.now())
    .run();
}

export async function insertUser(id: string, name = "Test") {
  await env.DB.prepare("INSERT INTO game_master_users (id, display_name, avatar_url, created_at) VALUES (?, ?, NULL, ?)")
    .bind(id, name, Date.now())
    .run();
}
