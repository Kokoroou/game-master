export interface MeUser {
  id: string;
  displayName: string;
  handle?: string | null;
  avatarUrl: string | null;
  providers: string[];
  isAdmin?: boolean;
}

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'signed-in'; user: MeUser }
  | { status: 'unavailable' };

const JSON_HEADERS = { Accept: 'application/json' };

/** Gọi GET /api/me. Mọi lỗi (mạng, 404, JSON sai) coi là API chưa sẵn sàng. */
export async function fetchMe(fetchImpl: typeof fetch = fetch): Promise<AuthState> {
  try {
    const res = await fetchImpl('/api/me', { credentials: 'same-origin', headers: JSON_HEADERS });
    if (!res.ok) return { status: 'unavailable' };
    const type = res.headers.get('content-type') ?? '';
    if (!type.includes('json')) return { status: 'unavailable' };
    const body = (await res.json()) as { user?: MeUser | null };
    if (body && body.user && typeof body.user.id === 'string') return { status: 'signed-in', user: body.user };
    if (body && body.user === null) return { status: 'anonymous' };
    return { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}

export async function logout(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    return res.ok;
  } catch {
    return false;
  }
}

/** Đường dẫn quay lại sau đăng nhập: chỉ đường dẫn tương đối cùng origin (khớp `safeNextPath` của API). */
export function safeNext(raw: string | null | undefined, fallback = '/play'): string {
  if (!raw || raw.length > 200) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;
  if (raw === '/api' || raw.startsWith('/api/') || raw.startsWith('/login')) return fallback;
  return raw;
}

/** Link tới trang đăng nhập, giữ trang hiện tại để quay lại. */
export function loginHref(next?: string): string {
  const n = next ? safeNext(next, '') : '';
  return n ? `/login?next=${encodeURIComponent(n)}` : '/login';
}

/** Link bắt đầu OAuth với nhà cung cấp; API giữ `next` trong cookie qua vòng chuyển hướng. */
export function providerLoginHref(provider: string, next: string): string {
  return `/api/auth/${encodeURIComponent(provider)}/login?next=${encodeURIComponent(safeNext(next))}`;
}

export interface AuthMethod {
  id: string;
  kind: 'oauth' | 'email';
  label: string;
}

export async function fetchMethods(fetchImpl: typeof fetch = fetch): Promise<AuthMethod[] | null> {
  try {
    const res = await fetchImpl('/api/auth/methods', { credentials: 'same-origin', headers: JSON_HEADERS });
    if (!res.ok) return null;
    const body = (await res.json()) as { methods?: AuthMethod[] };
    return Array.isArray(body.methods) ? body.methods : null;
  } catch {
    return null;
  }
}

export interface PendingSignup {
  provider: string;
  displayName: string;
  avatarUrl: string | null;
  email: string | null;
  suggestedHandle: string;
  expiresAt: number;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string; status: number };

async function call<T>(fetchImpl: typeof fetch, path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  try {
    const res = await fetchImpl(path, {
      credentials: 'same-origin',
      ...init,
      headers: { ...JSON_HEADERS, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
    const body = (await res.json().catch(() => null)) as (T & { error?: { code?: string; message?: string } }) | null;
    if (!res.ok || !body) {
      return {
        ok: false,
        status: res.status,
        code: body?.error?.code ?? 'http_error',
        message: body?.error?.message ?? `Máy chủ trả lỗi ${res.status}.`,
      };
    }
    return { ok: true, data: body };
  } catch {
    return { ok: false, status: 0, code: 'network', message: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.' };
  }
}

export async function fetchSignup(fetchImpl: typeof fetch = fetch): Promise<PendingSignup | null> {
  const r = await call<{ signup: PendingSignup }>(fetchImpl, '/api/auth/signup');
  return r.ok ? r.data.signup : null;
}

export function submitSignup(body: { displayName: string; handle: string }, fetchImpl: typeof fetch = fetch) {
  return call<{ user: MeUser; next: string }>(fetchImpl, '/api/auth/signup', { method: 'POST', body: JSON.stringify(body) });
}

export function cancelSignup(fetchImpl: typeof fetch = fetch) {
  return call<{ ok: true }>(fetchImpl, '/api/auth/signup', { method: 'DELETE' });
}

export function updateProfile(body: { displayName?: string; handle?: string | null }, fetchImpl: typeof fetch = fetch) {
  return call<{ user: MeUser }>(fetchImpl, '/api/me', { method: 'PATCH', body: JSON.stringify(body) });
}

export async function checkHandle(handle: string, fetchImpl: typeof fetch = fetch): Promise<{ available: boolean; message: string | null } | null> {
  const r = await call<{ available: boolean; message: string | null }>(fetchImpl, `/api/me/handle-available?handle=${encodeURIComponent(handle)}`);
  return r.ok ? r.data : null;
}

/** Thông báo cho mã lỗi `auth_error` mà API gắn khi chuyển về /login. */
export const AUTH_ERROR_TEXT: Record<string, string> = {
  access_denied: 'Bạn đã huỷ đăng nhập với Google.',
  invalid_state: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Hãy thử lại.',
  oauth_failed: 'Không đăng nhập được với Google. Hãy thử lại.',
  account_already_linked: 'Tài khoản Google này đã gắn với một người dùng khác.',
  account_locked: 'Tài khoản của bạn đã bị khoá. Liên hệ quản trị viên nếu bạn nghĩ đây là nhầm lẫn.',
};

/** Chữ cái đầu cho avatar khi không có ảnh. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  return (last[0] ?? '?').toLocaleUpperCase('vi');
}
