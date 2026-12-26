/** Hình đại diện của từng game, cùng kiểu với sơ đồ phả hệ. */
import type { GameId } from '../engine/specs';
import type { Thumb } from './lineageDetails';

export const GAME_THUMB: Record<GameId, Thumb> = {
  mnk: { kind: 'grid', rows: 7, cols: 7, line: 5 },
  'mnk-gravity': { kind: 'grid', rows: 6, cols: 7, line: 4, mark: 'gravity' },
  ludo: { kind: 'race', seats: 4, pieces: 4 },
  harvest: { kind: 'dice', badge: 10 },
  kalah: { kind: 'glyph', glyph: 'kalah' },
  'o-an-quan': { kind: 'glyph', glyph: 'o-an-quan' },
  'dots-and-boxes': { kind: 'glyph', glyph: 'dots-and-boxes' },
  'nine-mens-morris': { kind: 'glyph', glyph: 'nine-mens-morris' },
  reversi: { kind: 'glyph', glyph: 'reversi' },
  draughts: { kind: 'glyph', glyph: 'draughts' },
  'co-ganh': { kind: 'glyph', glyph: 'co-ganh' },
  oware: { kind: 'glyph', glyph: 'oware' },
  breakthrough: { kind: 'glyph', glyph: 'breakthrough' },
  'fox-and-hounds': { kind: 'glyph', glyph: 'fox-and-hounds' },
  alquerque: { kind: 'glyph', glyph: 'alquerque' },
  fanorona: { kind: 'glyph', glyph: 'fanorona' },
  'fox-and-geese': { kind: 'glyph', glyph: 'fox-and-geese' },
  'bagh-chal': { kind: 'glyph', glyph: 'bagh-chal' },
  tafl: { kind: 'glyph', glyph: 'tafl' },
  chess: { kind: 'glyph', glyph: 'chess' },
  xiangqi: { kind: 'glyph', glyph: 'xiangqi' },
  shatranj: { kind: 'glyph', glyph: 'shatranj' },
  makruk: { kind: 'glyph', glyph: 'makruk' },
  nim: { kind: 'glyph', glyph: 'nim' },
  congkak: { kind: 'glyph', glyph: 'congkak' },
  'snakes-and-ladders': { kind: 'glyph', glyph: 'snakes-and-ladders' },
  'royal-game-of-ur': { kind: 'glyph', glyph: 'royal-game-of-ur' },
  'game-of-the-goose': { kind: 'glyph', glyph: 'game-of-the-goose' },
};
