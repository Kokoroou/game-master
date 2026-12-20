import { describe, expect, it } from 'vitest';
import { baseId, entriesForLocale, gameKey, guideSlug, needsFallback, type GuideEntryLike } from './gameList';

const e = (id: string, game?: string): GuideEntryLike => ({ id, data: { title: id, summary: '', order: 1, status: 'available', game } });

describe('gameList', () => {
  const flat = [e('mnk'), e('ludo')];
  const split = [e('vi/caro', 'mnk'), e('en/caro', 'mnk'), e('vi/ludo', 'ludo'), e('en/ludo', 'ludo')];

  it('cấu trúc hiện tại (không tiền tố): giữ nguyên', () => {
    expect(entriesForLocale(flat, 'en')).toEqual(flat);
    expect(needsFallback(flat[0]!, 'en')).toBe(true);
    expect(needsFallback(flat[0]!, 'vi')).toBe(false);
  });
  it('cấu trúc vi/ en/: lọc theo ngôn ngữ', () => {
    expect(entriesForLocale(split, 'en').map((x) => x.id)).toEqual(['en/caro', 'en/ludo']);
    expect(entriesForLocale(split, 'vi').map((x) => x.id)).toEqual(['vi/caro', 'vi/ludo']);
    expect(needsFallback(split[1]!, 'en')).toBe(false);
  });
  it('gameKey: ưu tiên frontmatter, fallback theo id', () => {
    expect(gameKey(e('en/caro', 'mnk'))).toBe('mnk');
    expect(gameKey(e('mnk'))).toBe('mnk');
    expect(gameKey(e('ludo'))).toBe('ludo');
    expect(gameKey(e('vi/ludo'))).toBe('ludo');
  });
  it('guideSlug: bỏ tiền tố, mnk → caro', () => {
    expect(baseId('en/caro')).toBe('caro');
    expect(guideSlug(e('mnk'))).toBe('caro');
    expect(guideSlug(e('en/caro'))).toBe('caro');
    expect(guideSlug(e('ludo'))).toBe('ludo');
  });
});
