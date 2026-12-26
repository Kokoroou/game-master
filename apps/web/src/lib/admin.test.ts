import { describe, expect, it } from 'vitest';
import { banWait, dayRange, runBulk } from './admin';

describe('dayRange', () => {
  it('lấy đầu ngày và cuối ngày theo giờ máy, tính cả hai đầu', () => {
    expect(dayRange('from', '2026-03-05', 'to', '2026-03-05')).toEqual({
      from: String(new Date(2026, 2, 5).getTime()),
      to: String(new Date(2026, 2, 6).getTime() - 1),
    });
  });

  it('bỏ qua ô trống', () => {
    expect(dayRange('from', '', 'to', '')).toEqual({});
    expect(Object.keys(dayRange('from', '', 'to', '2026-12-31'))).toEqual(['to']);
  });
});

describe('banWait', () => {
  const day = 86_400_000;
  const ban = { reason: null, at: 1000, deletableAt: 1000 + 30 * day };
  it('đếm ngày trọn và chỉ đủ khi tới deletableAt', () => {
    expect(banWait(ban, 1000 + 12.9 * day)).toEqual({ days: 12, total: 30, ready: false });
    expect(banWait(ban, ban.deletableAt - 1)).toEqual({ days: 29, total: 30, ready: false });
    expect(banWait(ban, ban.deletableAt)).toEqual({ days: 30, total: 30, ready: true });
  });
  it('đồng hồ máy chậm hơn máy chủ không ra số âm', () => {
    expect(banWait(ban, 0).days).toBe(0);
  });
});

describe('runBulk', () => {
  const ids = Array.from({ length: 23 }, (_, i) => `u${i}`);
  const text = (e: unknown) => (e as Error).message;
  it('chia lô 10 theo thứ tự và gộp kết quả', async () => {
    const sizes: number[] = [];
    const progress: number[] = [];
    const out = await runBulk(ids, async (lot) => (sizes.push(lot.length), { results: lot.map((id) => ({ id, ok: true })) }), text, (n) => progress.push(n));
    expect(sizes).toEqual([10, 10, 3]);
    expect(progress).toEqual([0, 10, 20]);
    expect(out.map((r) => r.id)).toEqual(ids);
  });
  it('một lô hỏng thì dừng, không gửi các lô sau', async () => {
    let calls = 0;
    const out = await runBulk(ids, async (lot) => {
      if (++calls === 2) throw new Error('mất mạng');
      return { results: lot.map((id) => ({ id, ok: true })) };
    }, text);
    expect(calls).toBe(2);
    expect(out.filter((r) => r.ok)).toHaveLength(10);
    expect(out.filter((r) => r.message === 'mất mạng')).toHaveLength(10);
    expect(out.filter((r) => r.error === 'not_run').map((r) => r.id)).toEqual(ids.slice(20));
  });
});
