/**
 * Client của phiên đăng nhập và tải dữ liệu (`/api/me/sessions`, `/api/me/export`), dùng cookie phiên.
 * Không phụ thuộc React để test được.
 */
import type { Locale } from '../i18n';
import { account } from '../i18n/account';
import { apiErrorText } from './auth';
import { rememberMe } from './auth';

export interface LoginSession {
  /** Mã để chọn phiên cần đăng xuất; không phải token. */
  id: string;
  createdAt: number;
  expiresAt: number;
  current: boolean;
}

export type DataResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; message: string };

async function call<T>(
  fetchImpl: typeof fetch,
  path: string,
  method: string,
  parse: (res: Response) => Promise<T | null>,
  body?: unknown,
): Promise<DataResult<T>> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (res.ok) {
      const data = await parse(res);
      if (data !== null) return { ok: true, data };
    }
  } catch {
    return { ok: false, status: 0, code: 'network', message: '' };
  }
  const failed = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  return { ok: false, status: res.status, code: failed?.error?.code ?? 'http_error', message: failed?.error?.message ?? '' };
}

export function listSessions(fetchImpl: typeof fetch = fetch) {
  return call<LoginSession[]>(fetchImpl, '/api/me/sessions', 'GET', async (res) => {
    const list = ((await res.json()) as { sessions?: unknown }).sessions;
    return Array.isArray(list) ? (list as LoginSession[]) : null;
  });
}

export function signOutSession(id: string, fetchImpl: typeof fetch = fetch) {
  return call<true>(fetchImpl, `/api/me/sessions/${encodeURIComponent(id)}`, 'DELETE', async (res) => (res.status === 204 ? true : null));
}

export function signOutOtherSessions(fetchImpl: typeof fetch = fetch) {
  return call<number>(fetchImpl, '/api/me/sessions', 'DELETE', async (res) => {
    const n = ((await res.json()) as { signedOut?: unknown }).signedOut;
    return typeof n === 'number' ? n : null;
  });
}

export function exportMyData(fetchImpl: typeof fetch = fetch) {
  return call<{ blob: Blob; filename: string }>(fetchImpl, '/api/me/export', 'POST', async (res) => {
    const name = /filename="([\w.-]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1];
    return { blob: await res.blob(), filename: name ?? 'game-master-data.json' };
  });
}

/** Xoá hẳn tài khoản của mình; `confirm` là tên hiển thị. */
export function deleteMyAccount(confirm: string, fetchImpl: typeof fetch = fetch) {
  return call<true>(
    fetchImpl,
    '/api/me',
    'DELETE',
    async (res) => {
      if (!res.ok) return null;
      rememberMe(null); // tab khác thấy và rời trang
      return true;
    },
    { confirm },
  );
}

/** Lời lỗi theo ngôn ngữ cho các mã đã biết (lời của máy chủ chỉ có tiếng Việt), còn lại theo `apiErrorText`. */
export function myDataErrorText(r: { code: string; message: string; status: number }, locale: Locale): string {
  return account[locale].dataErrors[r.code] ?? apiErrorText(r, locale);
}
