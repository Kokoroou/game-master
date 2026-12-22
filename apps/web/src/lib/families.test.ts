import { describe, expect, it } from 'vitest';
import { GAME_IDS } from '../engine/specs';
import { FAMILIES } from './families';

describe('dòng game', () => {
  it('mỗi game chơi được thuộc đúng một dòng, có đủ tên hai ngôn ngữ', () => {
    expect(FAMILIES.flatMap((f) => f.games).sort()).toEqual([...GAME_IDS].sort());
    for (const f of FAMILIES) {
      expect(f.name.vi && f.name.en && f.about.vi && f.about.en).toBeTruthy();
    }
  });
});
