import type { OAuthProvider, ProviderProfile } from "./types";

const AUTH_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const API = "https://api.github.com";
const UA = "game-master-api";

/** GitHub OAuth: authorization code (+ PKCE), hồ sơ từ /user, email xác minh từ /user/emails. */
export function githubProvider(clientId: string, clientSecret: string, fetchImpl: typeof fetch = fetch): OAuthProvider {
  return {
    authorizationUrl({ state, codeChallenge, redirectUri }) {
      const url = new URL(AUTH_URL);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: "read:user user:email",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      }).toString();
      return url;
    },
    async fetchProfile({ code, codeVerifier, redirectUri }): Promise<ProviderProfile> {
      const tokenRes = await fetchImpl(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", "User-Agent": UA },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
        }),
      });
      if (!tokenRes.ok) throw new Error(`GitHub token endpoint trả ${tokenRes.status}`);
      const token = (await tokenRes.json()) as { access_token?: string; error?: string };
      if (!token.access_token) throw new Error(`GitHub từ chối: ${token.error ?? "không có access_token"}`);
      const headers = {
        Authorization: `Bearer ${token.access_token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": UA,
      };
      const userRes = await fetchImpl(`${API}/user`, { headers });
      if (!userRes.ok) throw new Error(`GitHub /user trả ${userRes.status}`);
      const user = (await userRes.json()) as { id: number; login: string; name: string | null; avatar_url: string | null };

      let email: string | null = null;
      const emailsRes = await fetchImpl(`${API}/user/emails`, { headers });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json()) as { email: string; primary: boolean; verified: boolean }[];
        email = emails.find((e) => e.primary && e.verified)?.email ?? null;
      }
      return {
        providerUserId: String(user.id),
        displayName: user.name || user.login,
        avatarUrl: user.avatar_url,
        email,
        emailVerified: email !== null,
      };
    },
  };
}
