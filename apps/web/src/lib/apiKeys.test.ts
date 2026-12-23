import { describe, expect, it, vi } from 'vitest';
import { createApiKey, deleteApiSession, getApiUsage, keyErrorText, listApiKeys, listApiSessions, renameApiKey, revokeApiKey } from './apiKeys';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fake = (res: Response) => vi.fn<typeof fetch>().mockResolvedValue(res);
const KEY = { id: 'k1', name: 'Máy chủ', hint: 'x7Qd', createdAt: 1, lastUsedAt: null };

describe('client khoá API', () => {
  it('liệt kê bằng phiên đăng nhập, không dùng cache', async () => {
    const f = fake(json({ apiKeys: [KEY] }));
    await expect(listApiKeys(f)).resolves.toEqual({ ok: true, data: [KEY] });
    expect(f).toHaveBeenCalledWith('/api/me/api-keys', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }));
  });

  it('tạo khoá gửi đúng một trường name', async () => {
    const f = fake(json({ apiKey: KEY, key: 'gmk_thu' }, 201));
    await expect(createApiKey('Máy chủ', f)).resolves.toEqual({ ok: true, data: { apiKey: KEY, key: 'gmk_thu' } });
    expect(f.mock.calls[0]![1]).toMatchObject({ method: 'POST', body: '{"name":"Máy chủ"}' });
  });

  it('thu hồi: 204 là thành công, id được mã hoá', async () => {
    const f = fake(new Response(null, { status: 204 }));
    await expect(revokeApiKey('a/b', f)).resolves.toEqual({ ok: true, data: true });
    expect(f).toHaveBeenCalledWith('/api/me/api-keys/a%2Fb', expect.objectContaining({ method: 'DELETE' }));
  });

  it('giữ mã lỗi của máy chủ; lỗi mạng và phản hồi sai dạng', async () => {
    const full = fake(json({ error: { code: 'too_many_api_keys', message: 'tối đa 5' } }, 409));
    await expect(createApiKey('x', full)).resolves.toEqual({ ok: false, status: 409, code: 'too_many_api_keys', message: 'tối đa 5' });
    await expect(listApiKeys(vi.fn<typeof fetch>().mockRejectedValue(new Error('x')))).resolves.toMatchObject({ code: 'network' });
    await expect(listApiKeys(fake(new Response('<html>', { status: 200 })))).resolves.toMatchObject({ ok: false, code: 'http_error' });
    await expect(createApiKey('x', fake(json({ apiKey: KEY }, 201)))).resolves.toMatchObject({ ok: false });
  });

  it('đổi tên gửi PATCH một trường name', async () => {
    const f = fake(json({ apiKey: KEY }));
    await expect(renameApiKey('k1', 'Mới', f)).resolves.toEqual({ ok: true, data: KEY });
    expect(f).toHaveBeenCalledWith('/api/me/api-keys/k1', expect.objectContaining({ method: 'PATCH', body: '{"name":"Mới"}' }));
  });

  it('mức dùng và phiên ván: nhận đúng dạng, xoá phiên mã hoá id', async () => {
    const usage = { limits: { calls: 5000, credits: 1000 }, resetsAt: 1, days: [{ date: '2026-12-23', calls: 1, credits: 0 }] };
    await expect(getApiUsage(fake(json(usage)))).resolves.toEqual({ ok: true, data: usage });
    await expect(getApiUsage(fake(json({ ...usage, days: [] })))).resolves.toMatchObject({ ok: false });
    const open = { sessions: [], maxSessions: 10 };
    await expect(listApiSessions(fake(json(open)))).resolves.toEqual({ ok: true, data: open });
    await expect(listApiSessions(fake(json({})))).resolves.toMatchObject({ ok: false });
    const f = fake(new Response(null, { status: 204 }));
    await expect(deleteApiSession('a/b', f)).resolves.toEqual({ ok: true, data: true });
    expect(f).toHaveBeenCalledWith('/api/me/api-sessions/a%2Fb', expect.objectContaining({ method: 'DELETE' }));
  });

  it('lời lỗi theo ngôn ngữ', () => {
    const full = { code: 'too_many_api_keys', message: 'Từ máy chủ', status: 409 };
    expect(keyErrorText(full, 'en')).toMatch(/up to 5 keys/);
    expect(keyErrorText(full, 'vi')).toMatch(/tối đa 5 khoá/);
    expect(keyErrorText({ code: 'rate_limited', message: 'Thử lại sau.', status: 429 }, 'en')).toBe('Thử lại sau.');
  });
});
