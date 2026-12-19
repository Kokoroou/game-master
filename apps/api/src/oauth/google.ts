import type { OAuthProvider, ProviderProfile } from "./types";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const part = jwt.split(".")[1];
  if (!part) throw new Error("id_token sai định dạng");
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
  const json = new TextDecoder().decode(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)));
  return JSON.parse(json) as Record<string, unknown>;
}

/**
 * Google OIDC, authorization code + PKCE. id_token nhận trực tiếp từ token endpoint qua TLS
 * nên chỉ cần kiểm claims (iss, aud, exp), không cần kiểm chữ ký (OIDC Core 3.1.3.7).
 */
export function googleProvider(clientId: string, clientSecret: string, fetchImpl: typeof fetch = fetch): OAuthProvider {
  return {
    authorizationUrl({ state, codeChallenge, redirectUri }) {
      const url = new URL(AUTH_URL);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid profile email",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      }).toString();
      return url;
    },
    async fetchProfile({ code, codeVerifier, redirectUri }): Promise<ProviderProfile> {
      const res = await fetchImpl(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          code_verifier: codeVerifier,
        }),
      });
      if (!res.ok) throw new Error(`Google token endpoint trả ${res.status}`);
      const body = (await res.json()) as { id_token?: string };
      if (!body.id_token) throw new Error("Thiếu id_token");
      const claims = decodeJwtPayload(body.id_token);
      const aud = claims.aud;
      const audOk = Array.isArray(aud) ? aud.includes(clientId) : aud === clientId;
      const issOk = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";
      if (!audOk || !issOk || typeof claims.exp !== "number" || claims.exp * 1000 < Date.now()) {
        throw new Error("id_token không hợp lệ");
      }
      if (typeof claims.sub !== "string") throw new Error("Thiếu sub");
      const email = typeof claims.email === "string" ? claims.email : null;
      return {
        providerUserId: claims.sub,
        displayName: typeof claims.name === "string" && claims.name ? claims.name : (email ?? "Người chơi"),
        avatarUrl: typeof claims.picture === "string" ? claims.picture : null,
        email,
        emailVerified: claims.email_verified === true,
      };
    },
  };
}
