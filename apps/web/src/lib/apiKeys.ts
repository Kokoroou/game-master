/**
 * Client của `/api/me/api-keys`, `/api/me/api-usage` và `/api/me/api-sessions` (ADR 0013), dùng phiên đăng nhập. Khoá đầy đủ chỉ có trong phản hồi tạo khoá:
 * nơi gọi giữ nó trong bộ nhớ của trang, không ghi vào storage, URL hay log. Không phụ thuộc React để test được.
 */
import type { Locale } from '../i18n';
import { apiKeys } from '../i18n/apiKeys';
import { apiErrorText } from './auth';

/** Khớp `MAX_API_KEYS` ở `apps/api/src/routes/api-keys.ts`; máy chủ mới là bên chặn. */
export const MAX_API_KEYS = 5;
export const MAX_KEY_NAME = 40;

export interface ApiKey {
  id: string;
  name: string;
  /** Bốn ký tự cuối của khoá. */
  hint: string;
  createdAt: number;
  /** Lần gọi API gần nhất (ms), `null` nếu chưa dùng. */
  lastUsedAt: number | null;
}

export interface ApiUsage {
  /** Hạn mức mỗi ngày UTC. */
  limits: { calls: number; credits: number };
  resetsAt: number;
  /** Hôm nay đứng đầu; `date` là ngày UTC `YYYY-MM-DD`, `credits` là số đã dùng. */
  days: { date: string; calls: number; credits: number }[];
}

export interface ApiSession {
  id: string;
  gameId: string;
  ply: number;
  terminal: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface ApiSessions {
  sessions: ApiSession[];
  maxSessions: number;
}

export type KeyResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; message: string };

const BASE = '/api/me/api-keys';

async function call<T>(
  fetchImpl: typeof fetch,
  path: string,
  init: RequestInit,
  parse: (status: number, body: unknown) => T | null,
): Promise<KeyResult<T>> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch {
    return { ok: false, status: 0, code: 'network', message: '' };
  }
  const body: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.ok) {
    const data = parse(res.status, body);
    if (data !== null) return { ok: true, data };
  }
  const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
  return { ok: false, status: res.status, code: err?.code ?? 'http_error', message: err?.message ?? '' };
}

export function listApiKeys(fetchImpl: typeof fetch = fetch) {
  return call<ApiKey[]>(fetchImpl, BASE, {}, (_status, body) => {
    const list = (body as { apiKeys?: unknown } | null)?.apiKeys;
    return Array.isArray(list) ? (list as ApiKey[]) : null;
  });
}

export function createApiKey(name: string, fetchImpl: typeof fetch = fetch) {
  return call<{ apiKey: ApiKey; key: string }>(fetchImpl, BASE, { method: 'POST', body: JSON.stringify({ name }) }, (_status, body) => {
    const b = body as { apiKey?: ApiKey; key?: unknown } | null;
    return b?.apiKey && typeof b.key === 'string' ? { apiKey: b.apiKey, key: b.key } : null;
  });
}

export function revokeApiKey(id: string, fetchImpl: typeof fetch = fetch) {
  return call<true>(fetchImpl, `${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' }, (status) => (status === 204 ? true : null));
}

export function renameApiKey(id: string, name: string, fetchImpl: typeof fetch = fetch) {
  return call<ApiKey>(fetchImpl, `${BASE}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }, (_status, body) =>
    (body as { apiKey?: ApiKey } | null)?.apiKey ?? null,
  );
}

export function getApiUsage(fetchImpl: typeof fetch = fetch) {
  return call<ApiUsage>(fetchImpl, '/api/me/api-usage', {}, (_status, body) => {
    const b = body as Partial<ApiUsage> | null;
    return b?.limits && Array.isArray(b.days) && b.days.length > 0 ? (b as ApiUsage) : null;
  });
}

export function listApiSessions(fetchImpl: typeof fetch = fetch) {
  return call<ApiSessions>(fetchImpl, '/api/me/api-sessions', {}, (_status, body) => {
    const b = body as Partial<ApiSessions> | null;
    return Array.isArray(b?.sessions) ? (b as ApiSessions) : null;
  });
}

export function deleteApiSession(id: string, fetchImpl: typeof fetch = fetch) {
  return call<true>(fetchImpl, `/api/me/api-sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }, (status) =>
    status === 204 ? true : null,
  );
}

/** Lời lỗi theo ngôn ngữ cho các mã đã biết (lời của máy chủ chỉ có tiếng Việt), còn lại theo `apiErrorText`. */
export function keyErrorText(r: { code: string; message: string; status: number }, locale: Locale): string {
  return apiKeys[locale].errors[r.code] ?? apiErrorText(r, locale);
}
