import { readdirSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GAME_IDS } from '../../engine/specs';
import { ART, artSlug } from './art';
import GameArt from './GameArt';

const slugs = (locale: 'vi' | 'en') =>
  readdirSync(new URL(`../../content/guide/${locale}/`, import.meta.url))
    .map((f) => f.replace(/\.mdx?$/, ''))
    .sort();
const render = (id: string) => renderToStaticMarkup(createElement(GameArt, { id }));

describe('GameArt', () => {
  it('mọi trang Hướng dẫn (cả hai ngôn ngữ) và mọi game engine đều có hình', () => {
    for (const id of [...slugs('vi'), ...slugs('en'), ...GAME_IDS]) {
      expect(artSlug(id), id).toBeDefined();
      expect(render(id), id).toContain('<svg');
    }
  });

  it('không có hình thừa, và hai game khác nhau không dùng chung một hình', () => {
    expect(Object.keys(ART).sort()).toEqual(slugs('vi'));
    const seen = new Map<string, string>();
    for (const id of Object.keys(ART)) {
      const svg = render(id).replace(/ data-art="[^"]*"/, '');
      expect(seen.get(svg), `${id} trùng hình`).toBeUndefined();
      seen.set(svg, id);
    }
  });

  it('mặc định là trang trí; có nhãn thì là ảnh có tên; id lạ không vẽ gì', () => {
    expect(render('phom')).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(createElement(GameArt, { id: 'phom', label: 'Phỏm' }))).toContain('role="img" aria-label="Phỏm"');
    expect(render('khong-co')).toBe('');
  });
});
