import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import Donut from './Donut';
import Icon, { ICONS, type IconName } from './Icon';
import IconButton from './IconButton';
import Meter from './Meter';

describe('Icon', () => {
  it.each(Object.keys(ICONS) as IconName[])('%s nằm trong khung 24×24', (name) => {
    // Mọi toạ độ tuyệt đối bắt đầu nét phải ở trong khung.
    for (const [, x, y] of ICONS[name].matchAll(/M([\d.]+) ([\d.]+)/g)) {
      expect(Number(x)).toBeLessThanOrEqual(24);
      expect(Number(y)).toBeLessThanOrEqual(24);
    }
  });
  it('trang trí thì ẩn với trình đọc màn hình, có nhãn thì là ảnh có tên', () => {
    expect(render(h(Icon, { name: 'play' }))).toContain('aria-hidden="true"');
    expect(render(h(Icon, { name: 'play', label: 'Chơi' }))).toContain('role="img" aria-label="Chơi"');
  });
});

describe('IconButton', () => {
  it('luôn có tên và chú thích khi rê chuột; có href thì là liên kết', () => {
    expect(render(h(IconButton, { icon: 'trash', label: 'Xoá' }))).toMatch(/^<button type="button".*aria-label="Xoá" title="Xoá"/);
    expect(render(h(IconButton, { icon: 'book', label: 'Luật', href: '/guide' }))).toMatch(/^<a href="\/guide".*aria-label="Luật" title="Luật"/);
  });
});

describe('Donut', () => {
  const dashes = (html: string) => [...html.matchAll(/stroke-dasharray="([\d.]+) /g)].map((m) => Number(m[1]));
  const ring = Math.PI * 80; // size 100, thickness 20
  it('phần bằng 0 không vẽ; các phần chia theo tỉ lệ, có khe', () => {
    const html = render(h(Donut, { label: 'x', size: 100, thickness: 20, segments: [{ value: 3, color: 'win' }, { value: 0, color: 'draw' }, { value: 1, color: 'loss' }] }));
    const [a, b, ...rest] = dashes(html);
    expect(rest).toEqual([]);
    expect(a).toBeCloseTo(ring * 0.75 - 2);
    expect(b).toBeCloseTo(ring * 0.25 - 2);
  });
  it('`max` để lại rãnh trống', () => {
    const html = render(h(Donut, { label: '12/30', size: 100, thickness: 20, max: 30, segments: [{ value: 12, color: 'warn' }] }));
    expect(dashes(html)[0]).toBeCloseTo(ring * 0.4);
  });
  it('không có số liệu vẫn vẽ được', () => {
    expect(dashes(render(h(Donut, { label: 'trống', segments: [] })))).toEqual([]);
  });
});

describe('Meter', () => {
  it('không vượt quá giới hạn', () => {
    const html = render(h(Meter, { value: 30, max: 20, label: 'Credit' }));
    expect(html).toContain('aria-valuenow="20"');
    expect(html).toContain('width:100%');
    expect(html).toContain('aria-valuetext="30/20"');
  });
});
