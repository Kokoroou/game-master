import { fmt, localePath, type Locale } from '../i18n';
import { account } from '../i18n/account';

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

// Trang tĩnh nhiều trang: mỗi lần chuyển trang các island khởi động lại. Để không phải chờ `/api/me` mới vẽ được giao
// diện, lần trả lời gần nhất được giữ trong localStorage (chỉ thông tin hiển thị; phiên vẫn là cookie HttpOnly và máy chủ
// kiểm quyền ở mọi request). Trang dùng ngay bản nhớ rồi hỏi lại máy chủ ở nền.
const CACHE_KEY = 'gm.me';

/** Lần trả lời gần nhất: người dùng, `null` là chưa đăng nhập, `undefined` là chưa biết. */
export function cachedMe(): MeUser | null | undefined {
  try {
    const raw = globalThis.localStorage?.getItem(CACHE_KEY);
    if (!raw) return undefined;
    const user = (JSON.parse(raw) as { user?: MeUser | null }).user;
    if (user === null) return null;
    return typeof user?.id === 'string' && typeof user.displayName === 'string' && Array.isArray(user.providers) ? user : undefined;
  } catch {
    return undefined; // bị chặn lưu trữ hoặc dữ liệu hỏng
  }
}

export function rememberMe(user: MeUser | null | undefined): void {
  try {
    if (user === undefined) globalThis.localStorage?.removeItem(CACHE_KEY);
    else globalThis.localStorage?.setItem(CACHE_KEY, JSON.stringify({ user }));
  } catch {
    // Không lưu được thì lần sau hỏi lại máy chủ.
  }
}

async function requestMe(fetchImpl: typeof fetch): Promise<AuthState> {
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

let pending: Promise<AuthState> | null = null;

/** Gọi GET /api/me. Mọi lỗi (mạng, 404, JSON sai) coi là API chưa sẵn sàng. Các island cùng trang dùng chung một request. */
export function fetchMe(fetchImpl?: typeof fetch): Promise<AuthState> {
  if (!fetchImpl && pending) return pending;
  const request = requestMe(fetchImpl ?? fetch).then((state) => {
    if (state.status === 'signed-in') rememberMe(state.user);
    else if (state.status === 'anonymous') rememberMe(null);
    return state;
  });
  if (fetchImpl) return request;
  pending = request.finally(() => (pending = null));
  return pending;
}

/**
 * Trạng thái vẽ ngay từ bản nhớ, rồi trạng thái thật từ máy chủ. Máy chủ không trả lời được thì giữ bản nhớ.
 * `trustAnonymous`: tin cả câu trả lời "chưa đăng nhập" đã nhớ (nút ở header); cổng đăng nhập thì không, để người vừa
 * đăng nhập xong không thấy nhấp nháy lời mời đăng nhập.
 */
export function watchMe(set: (state: AuthState) => void, trustAnonymous = false): () => void {
  let cancelled = false;
  const cached = cachedMe();
  if (cached) set({ status: 'signed-in', user: cached });
  else if (cached === null && trustAnonymous) set({ status: 'anonymous' });
  void fetchMe().then((state) => {
    if (cancelled || (state.status === 'unavailable' && cached)) return;
    // Cùng người, cùng thông tin: không đặt lại để trang không vẽ lại vô ích.
    if (state.status === 'signed-in' && cached && JSON.stringify(state.user) === JSON.stringify(cached)) return;
    set(state);
  });
  return () => {
    cancelled = true;
  };
}

export async function logout(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    if (res.ok) rememberMe(null);
    return res.ok;
  } catch {
    return false;
  }
}

/** Rời trang sau khi đăng xuất: tải hẳn trang chủ (cùng ngôn ngữ) để không island nào còn giữ trạng thái đăng nhập. */
export function leaveAfterSignOut(locale: Locale): void {
  location.replace(localePath(locale, '/'));
}

/**
 * Cho trang đang hiện người dùng `userId`: phát hiện đăng xuất xảy ra ngoài trang này.
 * - Tab khác đăng xuất (sự kiện `storage` của bản nhớ): `onSignedOut`.
 * - Back lấy trang từ bfcache: nếu phiên không còn hoặc đã đổi người thì `onStale` (tải lại trang).
 */
export function watchSignOut(
  userId: string,
  { onSignedOut, onStale }: { onSignedOut: () => void; onStale: () => void },
  target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === CACHE_KEY && e.newValue !== null && cachedMe() === null) onSignedOut();
  };
  const onPageShow = (e: PageTransitionEvent) => {
    if (!e.persisted) return;
    const cached = cachedMe();
    if (cached !== undefined) {
      if (cached?.id !== userId) onStale();
      return;
    }
    // Không có bản nhớ (vừa đổi hồ sơ, hoặc trình duyệt chặn lưu trữ): hỏi máy chủ.
    void fetchMe().then((s) => {
      if (s.status === 'anonymous' || (s.status === 'signed-in' && s.user.id !== userId)) onStale();
    });
  };
  target.addEventListener('storage', onStorage);
  target.addEventListener('pageshow', onPageShow);
  return () => {
    target.removeEventListener('storage', onStorage);
    target.removeEventListener('pageshow', onPageShow);
  };
}

/** Đường dẫn quay lại sau đăng nhập: chỉ đường dẫn tương đối cùng origin (khớp `safeNextPath` của API).
 * Hợp lệ cả khi có tiền tố ngôn ngữ (`/en/play`); trang đăng nhập (`/login`, `/en/login`) bị loại để khỏi lặp. */
export function safeNext(raw: string | null | undefined, fallback = '/play'): string {
  if (!raw || raw.length > 200) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return fallback;
  if (raw === '/api' || raw.startsWith('/api/') || raw.startsWith('/login')) return fallback;
  if (raw === '/en/login' || /^\/en\/login(?![A-Za-z0-9_-])/.test(raw)) return fallback;
  return raw;
}

/** Link tới trang đăng nhập, giữ trang hiện tại để quay lại. */
export function loginHref(next?: string, locale: Locale = 'vi'): string {
  const n = next ? safeNext(next, '') : '';
  const login = localePath(locale, '/login');
  return n ? `${login}?next=${encodeURIComponent(n)}` : login;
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

/** Thông tin tài khoản vừa đổi: bỏ bản nhớ để trang sau hỏi lại máy chủ. */
async function forgetOnSuccess<T>(request: Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  const result = await request;
  if (result.ok) rememberMe(undefined);
  return result;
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
        // Rỗng nếu máy chủ không kèm lời: giao diện dùng `apiErrorText` để chọn chữ theo ngôn ngữ.
        message: body?.error?.message ?? '',
      };
    }
    return { ok: true, data: body };
  } catch {
    return { ok: false, status: 0, code: 'network', message: '' };
  }
}

/** Lời cho một lỗi API: lời của máy chủ nếu có, không thì chữ theo ngôn ngữ cho lỗi mạng/HTTP. */
export function apiErrorText(r: { code: string; message: string; status: number }, locale: Locale): string {
  if (r.message) return r.message;
  const t = account[locale];
  return r.code === 'network' ? t.networkError : fmt(t.httpError, { status: r.status });
}

export async function fetchSignup(fetchImpl: typeof fetch = fetch): Promise<PendingSignup | null> {
  const r = await call<{ signup: PendingSignup }>(fetchImpl, '/api/auth/signup');
  return r.ok ? r.data.signup : null;
}

export function submitSignup(body: { displayName: string; handle: string }, fetchImpl: typeof fetch = fetch) {
  return forgetOnSuccess(call<{ user: MeUser; next: string }>(fetchImpl, '/api/auth/signup', { method: 'POST', body: JSON.stringify(body) }));
}

export function cancelSignup(fetchImpl: typeof fetch = fetch) {
  return call<{ ok: true }>(fetchImpl, '/api/auth/signup', { method: 'DELETE' });
}

export function updateProfile(body: { displayName?: string; handle?: string | null }, fetchImpl: typeof fetch = fetch) {
  return forgetOnSuccess(call<{ user: MeUser }>(fetchImpl, '/api/me', { method: 'PATCH', body: JSON.stringify(body) }));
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

/** Bản đa ngôn ngữ của `AUTH_ERROR_TEXT`. */
export function authErrorText(code: string, locale: Locale): string {
  const t = account[locale];
  return t.authErrors[code] ?? t.authErrorFallback;
}

/** Chữ cái đầu cho avatar khi không có ảnh. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  return (last[0] ?? '?').toLocaleUpperCase();
}
