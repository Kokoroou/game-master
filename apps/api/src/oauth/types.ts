import type { Bindings } from "../types";

// GĐ0 chỉ dùng Google (quyết định 2026-12-19). Thêm nhà cung cấp mới: mở rộng union này và registry.
export type ProviderName = "google";
export const PROVIDER_NAMES: readonly ProviderName[] = ["google"];

export interface ProviderProfile {
  providerUserId: string;
  displayName: string;
  avatarUrl: string | null;
  email: string | null;
  emailVerified: boolean;
}

/** Giao diện nhà cung cấp OAuth; test thay bằng bản giả để không gọi Google thật. */
export interface OAuthProvider {
  authorizationUrl(p: { state: string; codeChallenge: string; redirectUri: string }): URL;
  /** Đổi `code` lấy token rồi lấy hồ sơ người dùng. Ném lỗi nếu nhà cung cấp từ chối. */
  fetchProfile(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<ProviderProfile>;
}

export type ProviderRegistry = (env: Bindings) => Partial<Record<ProviderName, OAuthProvider>>;
