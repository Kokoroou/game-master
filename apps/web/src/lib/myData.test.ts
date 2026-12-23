import { describe, expect, it, vi } from 'vitest';
import { exportMyData, listSessions, myDataErrorText, signOutOtherSessions, signOutSession } from './myData';

const reply = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
  vi.fn(async (_url: string, _init?: RequestInit) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers }));
const as = (f: ReturnType<typeof reply>) => f as unknown as typeof fetch;

describe('client phiên đăng nhập và tải dữ liệu', () => {
  it('đọc danh sách phiên; phản hồi sai dạng là lỗi', async () => {
    const s = { id: 'a', createdAt: 1, expiresAt: 2, current: true };
    expect(await listSessions(as(reply(200, { sessions: [s] })))).toEqual({ ok: true, data: [s] });
    expect(await listSessions(as(reply(200, {})))).toMatchObject({ ok: false });
  });

  it('đăng xuất một phiên (mã được mã hoá trong đường dẫn) và mọi phiên khác', async () => {
    const one = reply(204);
    expect(await signOutSession('a/b', as(one))).toEqual({ ok: true, data: true });
    expect(one.mock.calls[0]).toMatchObject(['/api/me/sessions/a%2Fb', { method: 'DELETE', credentials: 'same-origin' }]);
    expect(await signOutOtherSessions(as(reply(200, { signedOut: 3 })))).toEqual({ ok: true, data: 3 });
  });

  it('tải dữ liệu bằng POST, lấy tên tệp từ máy chủ', async () => {
    const f = reply(200, { profile: {} }, { 'Content-Disposition': 'attachment; filename="game-master-data-2026-12-23.json"' });
    const r = await exportMyData(as(f));
    expect(f.mock.calls[0]).toMatchObject(['/api/me/export', { method: 'POST' }]);
    expect(r).toMatchObject({ ok: true, data: { filename: 'game-master-data-2026-12-23.json' } });
    if (r.ok) expect(await r.data.blob.text()).toBe('{"profile":{}}');
  });

  it('lỗi theo ngôn ngữ, kể cả lỗi mạng', async () => {
    const limited = await exportMyData(as(reply(429, { error: { code: 'rate_limited', message: 'Chậm lại.' } })));
    expect(limited).toMatchObject({ ok: false, status: 429 });
    if (!limited.ok) expect(myDataErrorText(limited, 'en')).toMatch(/too quickly/i);
    const offline = await listSessions((() => Promise.reject(new Error('x'))) as unknown as typeof fetch);
    if (!offline.ok) expect(myDataErrorText(offline, 'en')).toMatch(/Could not reach/);
    expect(offline.ok).toBe(false);
  });
});
