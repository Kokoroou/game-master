import { describe, expect, it, vi } from 'vitest';
import { asPosition, isKeyShaped, tryCall } from './tryApi';

const reply = (body: string, status = 200) => vi.fn<typeof fetch>(async () => new Response(body, { status }));

describe('tryCall', () => {
  it('gọi đường dẫn tương đối, khoá chỉ nằm trong Authorization', async () => {
    const f = reply('{"games":[]}');
    const r = await tryCall('gmk_abc', 'GET', 'games', undefined, f);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/v1/games');
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store' });
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer gmk_abc' });
    expect(init?.body).toBeUndefined();
    expect(r).toMatchObject({ status: 200, path: '/api/v1/games', text: '{\n  "games": []\n}' });
  });

  it('giữ nguyên văn phản hồi không phải JSON và không ném khi mất mạng', async () => {
    expect(await tryCall('k', 'GET', 'games', undefined, reply('<b>x</b>', 502))).toMatchObject({ status: 502, text: '<b>x</b>', body: null });
    const down = vi.fn<typeof fetch>(async () => {
      throw new TypeError('down');
    });
    expect(await tryCall('k', 'GET', 'games', undefined, down)).toMatchObject({ status: 0, text: '' });
  });

  it('nhận dạng khoá và thế cờ', () => {
    expect(isKeyShaped('gmk_a1')).toBe(true);
    expect(isKeyShaped('khoá')).toBe(false);
    expect(isKeyShaped('a b')).toBe(false);
    expect(asPosition({ session_id: 's', legal_moves: [] })).not.toBeNull();
    expect(asPosition({ error: {} })).toBeNull();
    expect(asPosition(null)).toBeNull();
  });
});
