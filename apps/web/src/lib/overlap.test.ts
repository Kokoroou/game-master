import { describe, expect, it } from 'vitest';
import catalog from '../../../../games/catalog.json';
import { MECHANICS_EN } from '../i18n/overlap';
import { buildOverlap, guideSlug } from './overlap';

describe('cơ chế chung', () => {
  it('mọi cơ chế của danh mục có tên và định nghĩa tiếng Anh', () => {
    const ids = catalog.mechanics.map((m) => m.id);
    expect(Object.keys(MECHANICS_EN).sort()).toEqual([...ids].sort());
    for (const g of catalog.games) for (const m of g.mechanics) expect(ids).toContain(m);
  });

  it('mỗi game nằm đúng một hàng; hàng đông trước, hàng không cơ chế phổ biến ở cuối', () => {
    const { columns, rows } = buildOverlap(catalog.games);
    expect(rows.flatMap((r) => r.games.map((x) => x.game.id)).sort()).toEqual(catalog.games.map((g) => g.id).sort());
    expect(columns.every((c) => c.total >= 5)).toBe(true);
    expect(rows.at(-1)!.mechanics).toEqual([]);
    const sizes = rows.slice(0, -1).map((r) => r.games.length);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  });

  it('cơ chế hiếm đi theo game, không tách hàng', () => {
    const games = [
      { id: 'a', mechanics: ['x', 'rare'] },
      { id: 'b', mechanics: ['x'] },
      { id: 'c', mechanics: ['other'] },
    ];
    const { rows } = buildOverlap(games, 2);
    expect(rows.map((r) => [r.mechanics, r.games.map((g) => [g.game.id, g.rare])])).toEqual([
      [['x'], [['a', ['rare']], ['b', []]]],
      [[], [['c', ['other']]]],
    ]);
  });

  it('tìm trang hướng dẫn theo slug rồi theo game máy', () => {
    const guides = [{ id: 'caro', game: 'mnk' }, { id: 'renju' }];
    expect(guideSlug({ id: 'renju' }, guides)).toBe('renju');
    expect(guideSlug({ id: 'gomoku', node: 'mnk/gomoku-freestyle' }, guides)).toBe('caro');
    expect(guideSlug({ id: 'go' }, guides)).toBeUndefined();
    expect(guideSlug({ id: 'chess' }, [{ id: 'co-vua', game: 'chess' }])).toBe('co-vua');
  });
});
