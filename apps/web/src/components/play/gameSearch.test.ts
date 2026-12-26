import { describe, expect, it } from 'vitest';
import { FAMILIES } from '../../lib/families';
import { searchFamilies, suggestGames } from './gameSearch';

const ids = (q: string) => searchFamilies(q).flatMap((f) => f.games);

describe('tìm game ở màn chọn game', () => {
  it('ô trống: đủ mọi game, giữ thứ tự', () => {
    expect(ids('  ')).toEqual(FAMILIES.flatMap((f) => f.games));
  });
  it('không cần dấu, tìm được bằng cả hai ngôn ngữ', () => {
    expect(ids('co ganh')).toEqual(['co-ganh']);
    expect(ids('Đột phá')).toEqual(['breakthrough']);
    expect(ids('checkers')).toEqual(['draughts']);
  });
  it('tên họ game thì giữ cả họ', () => {
    expect(ids('rai hat')).toEqual(['o-an-quan', 'kalah', 'oware', 'congkak']);
  });
  it('không khớp gì thì rỗng', () => {
    expect(ids('zzz')).toEqual([]);
  });
});

describe('gợi ý tên game', () => {
  it('ô trống hoặc không khớp thì không gợi ý', () => {
    expect(suggestGames(' ', 'vi')).toEqual([]);
    expect(suggestGames('zzz', 'vi')).toEqual([]);
  });
  it('tên theo ngôn ngữ đang xem, tên bắt đầu bằng chữ đã gõ đứng trước', () => {
    expect(suggestGames('checkers', 'vi')).toEqual([{ id: 'draughts', title: 'Cờ đam' }]);
    const titles = suggestGames('co v', 'vi').map((s) => s.title);
    expect(titles[0]).toBe('Cờ vua');
  });
});
