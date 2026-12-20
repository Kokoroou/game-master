import { describe, expect, it } from 'vitest';
import { summaryChips, type GameMeta } from './guideMeta';
import { buildToc } from './toc';

const meta: GameMeta = {
  players: { min: 2, max: 4 },
  duration: { min: 20, max: 45 },
  balance: 'fair',
  balanceBasis: 'measured',
  luck: 4,
  complexity: 2,
  age: 6,
};

describe('tóm tắt game', () => {
  it('render nhãn theo ngôn ngữ, mọi chip đều có chữ', () => {
    const vi = summaryChips(meta, 'vi');
    const en = summaryChips(meta, 'en');
    expect(vi.map((c) => c.key)).toEqual(['players', 'duration', 'balance', 'luck', 'complexity', 'age']);
    expect(vi[0]!.value).toBe('2-4 người');
    expect(en[0]!.value).toBe('2-4 players');
    expect(en[3]!.value).toBe('Quite a lot of luck');
    for (const c of [...vi, ...en]) expect(c.value.length).toBeGreaterThan(0);
  });
  it('giá trị gọn: thời lượng, độ tuổi, không có chú thích phụ', () => {
    expect(summaryChips(meta, 'vi')[1]!.value).toMatch(/^\d+-\d+ phút\/ván$/);
    expect(summaryChips(meta, 'vi')[5]!.value).toBe(`${meta.age}+`);
    expect(summaryChips(meta, 'en')[1]!.value).toMatch(/^\d+-\d+ min\/game$/);
    expect(summaryChips({ ...meta, players: { min: 2, max: 2 } }, 'vi')[0]!.value).toBe('2 người');
  });
});

describe('mục lục', () => {
  it('lồng h3 dưới h2 và bỏ các cấp khác', () => {
    const toc = buildToc([
      { depth: 1, slug: 't', text: 'T' },
      { depth: 2, slug: 'a', text: 'A' },
      { depth: 3, slug: 'a1', text: 'A1' },
      { depth: 4, slug: 'x', text: 'X' },
      { depth: 3, slug: 'a2', text: 'A2' },
      { depth: 2, slug: 'b', text: 'B' },
    ]);
    expect(toc.map((t) => t.slug)).toEqual(['a', 'b']);
    expect(toc[0]!.children.map((c) => c.slug)).toEqual(['a1', 'a2']);
  });
});
