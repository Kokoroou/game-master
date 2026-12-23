import { describe, expect, it } from 'vitest';
import { FAMILIES } from '../../lib/families';
import { searchFamilies } from './gameSearch';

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
    expect(ids('rai hat')).toEqual(['o-an-quan', 'kalah', 'oware']);
  });
  it('không khớp gì thì rỗng', () => {
    expect(ids('zzz')).toEqual([]);
  });
});
