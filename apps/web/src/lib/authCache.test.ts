import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cachedMe, fetchMe, logout, rememberMe, watchMe, watchSignOut, type AuthState, type MeUser } from './auth';

const user: MeUser = { id: 'u1', displayName: 'An', avatarUrl: null, providers: ['google'] };
const reply = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('bản nhớ đăng nhập', () => {
  it('nhớ câu trả lời của máy chủ, quên khi đăng xuất', async () => {
    expect(cachedMe()).toBeUndefined();
    await fetchMe(() => reply({ user }));
    expect(cachedMe()).toEqual(user);
    await logout(() => reply({ ok: true }));
    expect(cachedMe()).toBeNull();
  });

  it('máy chủ lỗi thì không đổi bản nhớ', async () => {
    rememberMe(user);
    await fetchMe(() => reply({}, 500));
    expect(cachedMe()).toEqual(user);
  });

  it('bỏ qua dữ liệu hỏng', () => {
    localStorage.setItem('gm.me', '{"user":{"id":1}}');
    expect(cachedMe()).toBeUndefined();
  });

  it('vẽ ngay từ bản nhớ rồi sửa theo máy chủ, hai island dùng chung một request', async () => {
    rememberMe(user);
    const fetch = vi.fn(() => reply({ user: null }));
    vi.stubGlobal('fetch', fetch);
    const a: AuthState[] = [];
    const b: AuthState[] = [];
    watchMe((s) => a.push(s));
    watchMe((s) => b.push(s), true);
    expect(a).toEqual([{ status: 'signed-in', user }]);
    await settle();
    await settle();
    expect(a.at(-1)).toEqual({ status: 'anonymous' });
    expect(b.at(-1)).toEqual({ status: 'anonymous' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('cổng đăng nhập không tin "chưa đăng nhập" đã nhớ', async () => {
    rememberMe(null);
    vi.stubGlobal('fetch', () => reply({ user }));
    const seen: AuthState[] = [];
    watchMe((s) => seen.push(s));
    expect(seen).toEqual([]);
    await settle();
    await settle();
    expect(seen).toEqual([{ status: 'signed-in', user }]);
  });
});

describe('đăng xuất ngoài trang đang mở', () => {
  const setup = () => {
    const target = new EventTarget();
    const onSignedOut = vi.fn();
    const onStale = vi.fn();
    const stop = watchSignOut(user.id, { onSignedOut, onStale }, target as unknown as Window);
    const storage = (key: string, newValue: string | null) => target.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }));
    const pageshow = (persisted: boolean) => target.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
    return { onSignedOut, onStale, stop, storage, pageshow };
  };

  it('tab khác đăng xuất thì báo; đổi hồ sơ hay khoá khác thì không', () => {
    const t = setup();
    rememberMe(undefined);
    t.storage('gm.me', null);
    rememberMe(user);
    t.storage('gm.me', JSON.stringify({ user }));
    rememberMe(null);
    t.storage('khac', '1');
    expect(t.onSignedOut).not.toHaveBeenCalled();
    t.storage('gm.me', '{"user":null}');
    expect(t.onSignedOut).toHaveBeenCalledTimes(1);
    t.stop();
    t.storage('gm.me', '{"user":null}');
    expect(t.onSignedOut).toHaveBeenCalledTimes(1);
  });

  it('Back từ bfcache: tải lại khi đã đăng xuất hoặc đổi người', () => {
    const t = setup();
    rememberMe(user);
    t.pageshow(true);
    rememberMe(null);
    t.pageshow(false);
    expect(t.onStale).not.toHaveBeenCalled();
    t.pageshow(true);
    rememberMe({ ...user, id: 'u2' });
    t.pageshow(true);
    expect(t.onStale).toHaveBeenCalledTimes(2);
  });

  it('không có bản nhớ thì hỏi máy chủ', async () => {
    const t = setup();
    vi.stubGlobal('fetch', () => reply({ user: null }));
    t.pageshow(true);
    await settle();
    await settle();
    expect(t.onStale).toHaveBeenCalledTimes(1);
  });
});
