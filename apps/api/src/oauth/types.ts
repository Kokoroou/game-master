import type { Bindings } from "../types";

export type ProviderName = "google" | "github";
export const PROVIDER_NAMES: readonly ProviderName[] = ["google", "github"];

export interface ProviderProfile {
  providerUserId: string;
  displayName: string;
  avatarUrl: string | null;
  email: string | null;
  emailVerified: boolean;
}

/** Giao diện nhà cung cấp OAuth; test thay bằng bản giả để không gọi Google/GitHub thật. */
export interface OAuthProvider {
  authorizationUrl(p: { state: string; codeChallenge: string; redirectUri: string }): URL;
  /** Đổi `code` lấy token rồi lấy hồ sơ người dùng. Ném lỗi nếu nhà cung cấp từ chối. */
  fetchProfile(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<ProviderProfile>;
}

export type ProviderRegistry = (env: Bindings) => Partial<Record<ProviderName, OAuthProvider>>;
