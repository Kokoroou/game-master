import { describe, expect, it } from 'vitest';
import { API_CHANGELOG } from './apiChangelog';

const code = (s: string) => (s.match(/`[^`]+`/g) ?? []).sort();

describe('nhật ký thay đổi API', () => {
  it('ngày hợp lệ, không trùng, mới nhất đứng đầu', () => {
    const dates = API_CHANGELOG.map((c) => c.date);
    for (const d of dates) expect(new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10), d).toBe(d);
    expect(dates).toEqual([...new Set(dates)].sort().reverse());
  });

  it('vi và en khớp nhau từng dòng', () => {
    for (const { date, vi, en } of API_CHANGELOG) {
      expect(vi.length, date).toBeGreaterThan(0);
      expect(en.length, date).toBe(vi.length);
      vi.forEach((line, i) => {
        const other = en[i] ?? '';
        expect(line.trim() && other.trim(), date).toBeTruthy();
        expect(code(other), `${date} #${i}`).toEqual(code(line));
      });
    }
  });
});
