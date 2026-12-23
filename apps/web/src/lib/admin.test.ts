import { describe, expect, it } from 'vitest';
import { dayRange } from './admin';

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
