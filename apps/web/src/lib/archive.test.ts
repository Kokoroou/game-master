import { describe, expect, it } from 'vitest';
import { parseRecord } from '../engine/record';
import { coreRecordText, recordKey } from './archive';

const apiRecord = {
  gameId: 'mnk',
  specHash: 'a'.repeat(64),
  seed: '42',
  players: 2,
  moves: [0, 3, 1, 4, 2].map((cell) => ({ action: 'place', args: { cell } })),
  result: { winner: 0, returns: [1, -1] },
  preset: 'tictactoe',
};

describe('lib/archive', () => {
  it('đổi GameRecord của API sang tệp CoreRecord mà /play mở được', () => {
    const text = coreRecordText(apiRecord, [
      { userId: 'u1', botLevel: null },
      { userId: null, botLevel: 3 },
    ]);
    const rec = parseRecord(text);
    expect(rec).toMatchObject({ gameId: 'mnk', seed: 42, players: 2, params: { m: 3, n: 3, k: 3 }, seats: ['human', 'hard'] });
    expect(rec.moves).toEqual(apiRecord.moves);
  });

  it('từ chối game lạ và seed vượt số nguyên an toàn', () => {
    expect(() => coreRecordText({ ...apiRecord, gameId: 'shogi' })).toThrow();
    expect(() => coreRecordText({ ...apiRecord, seed: '18446744073709551615' })).toThrow();
  });

  it('khoá ván phân biệt nước đi', () => {
    const a = JSON.parse(coreRecordText(apiRecord));
    const b = { ...a, moves: a.moves.slice(0, 4) };
    expect(recordKey(a)).not.toBe(recordKey(b));
    expect(recordKey(a)).toBe(recordKey(JSON.parse(coreRecordText(apiRecord))));
  });
});
