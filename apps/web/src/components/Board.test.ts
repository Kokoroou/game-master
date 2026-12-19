import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cellLabel } from './Board';

describe('cellLabel', () => {
  it('đọc vị trí và trạng thái ô', () => {
    expect(cellLabel(4, 3, -1)).toBe('Hàng 2, cột 2, trống');
    expect(cellLabel(0, 3, 0)).toBe('Hàng 1, cột 1, quân X');
  });
  it('báo nước vừa đi và đường thắng', () => {
    expect(cellLabel(2, 3, 1, { last: true, win: true })).toBe('Hàng 1, cột 3, quân O, nước vừa đi, thuộc đường thắng');
  });
});

describe('cấu hình tĩnh', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  it('CSP không còn cho phép avatar GitHub', () => {
    expect(read('../../public/_headers')).not.toContain('githubusercontent');
  });
  it('layout không trỏ tới repo riêng tư và có lang="vi"', () => {
    const base = read('../layouts/Base.astro');
    expect(base).not.toContain('github.com/kokoroou');
    expect(base).toContain('<html lang="vi">');
  });
});
