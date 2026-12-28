import { describe, expect, it } from 'vitest';
import { botName } from '../engine/botNames';
import { parseRecord } from '../engine/record';
import { coreRecordText, savePayload } from './archive';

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

  it('ván dở dang: gửi result null, mở lại được', () => {
    const rec = JSON.parse(coreRecordText({ ...apiRecord, moves: apiRecord.moves.slice(0, 2), result: null }));
    expect(parseRecord(JSON.stringify(rec)).moves).toHaveLength(2);
    const body = savePayload('id-1', rec, false, ['human', 'easy'], [1200.4, 30], 'u1');
    expect(body).toMatchObject({ id: 'id-1', result: null, seed: '42', params: { m: 3, n: 3, k: 3 } });
    expect(body.seats).toEqual([
      { userId: 'u1', botLevel: null, thinkMs: 1200 },
      { userId: null, botLevel: 1, botVersion: '9.1', thinkMs: 30 },
    ]);
    expect(savePayload('id-1', rec, true, ['human', 'easy'], [], 'u1').result).toEqual(rec.result);
    expect(savePayload('id-1', rec, true, ['human', 'easy'], [], 'u1', [3, 2]).seats.map((x) => 'moveCount' in x && x.moveCount)).toEqual([3, 2]);
  });

  it('tên bot theo game và phiên bản', () => {
    expect(botName('chess', { preset: null, params: {} }, 'easy')).toBe('Chess GM Bot 11.1 (Dễ)');
    expect(botName('mnk', { preset: null, params: { m: 3, n: 3, k: 3 } }, 'hard', '11.0', 'en')).toBe('TicTacToe GM Bot 11.0 (Hard)');
  });
});
