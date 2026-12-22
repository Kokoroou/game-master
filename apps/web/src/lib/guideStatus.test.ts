import { describe, expect, it } from 'vitest';
import { GAME_IDS } from '../engine/specs';
import { guideStatus } from './guideStatus';

const pages = import.meta.glob<string>('../content/guide/*/*.mdx', { eager: true, query: '?raw', import: 'default' });
const slugs = (lang: string) =>
  Object.keys(pages)
    .filter((p) => p.includes(`/guide/${lang}/`))
    .map((p) => p.split('/').at(-1)!.replace('.mdx', ''))
    .sort();

describe('guideStatus', () => {
  it('phân biệt chơi được, có Rule Spec, chỉ có luật', () => {
    expect(guideStatus({ id: 'caro', data: { game: 'mnk' } })).toBe('web');
    expect(guideStatus({ id: 'chess', data: {} })).toBe('spec');
    expect(guideStatus({ id: 'go', data: {} })).toBe('rules');
  });

  it('hai ngôn ngữ có cùng bộ trang', () => {
    expect(slugs('en')).toEqual(slugs('vi'));
  });

  it('mọi game chơi được trên web đều có trang gắn `game`', () => {
    const linked = new Set(Object.values(pages).map((src) => /^game:\s*(\S+)/m.exec(src)?.[1]));
    for (const id of GAME_IDS) expect(linked.has(id), id).toBe(true);
  });
});
