import headers from '../../public/_headers?raw';
import baseLayout from '../layouts/Base.astro?raw';
import { describe, expect, it } from 'vitest';
import globalCss from '../styles/global.css?raw';
import { cellLabel, cellSize, MIN_CELL } from './Board';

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
  it('CSP không còn cho phép avatar GitHub', () => {
    expect(headers).not.toContain('githubusercontent');
  });
  it('layout không trỏ tới repo riêng tư và có thuộc tính lang theo ngôn ngữ', () => {
    const base = baseLayout;
    expect(base).not.toContain('github.com/kokoroou');
    expect(base).toContain('<html lang={locale}>');
  });
});

describe('giao diện', () => {
  it('ô bàn cờ không nhỏ hơn đích chạm 24 px (WCAG 2.5.8)', () => {
    expect(MIN_CELL).toBeGreaterThanOrEqual(24);
    expect(cellSize(25, 25)).toBeGreaterThanOrEqual(MIN_CELL);
    expect(cellSize(3, 3)).toBeGreaterThan(cellSize(15, 15));
  });
  it('chuyển động chỉ bật khi không yêu cầu giảm chuyển động', () => {
    const outside = globalCss.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/, '');
    expect(outside).not.toMatch(/animation:|transition:/);
  });
});
