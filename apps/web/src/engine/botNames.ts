/**
 * Tên bot: "<tên game tiếng Anh> GM Bot <phiên bản>", mỗi mức trên web dùng một phiên bản. Khớp `apps/api/src/bots.ts`.
 */
import type { Locale } from '../i18n';
import type { BotLevel } from './EngineClient';
import { defaultVersion } from './botRegistry';
import { levelLabel } from './bots';
import type { GameId } from './specs';


const GAME_NAME: Record<GameId, string> = {
  mnk: 'Gomoku',
  'mnk-gravity': 'Gravity Four',
  ludo: 'Ludo',
  harvest: 'Harvest',
  kalah: 'Kalah',
  'o-an-quan': 'O An Quan',
  'dots-and-boxes': 'Dots and Boxes',
  'nine-mens-morris': "Nine Men's Morris",
  reversi: 'Reversi',
  draughts: 'Checkers',
  'co-ganh': 'Co Ganh',
  oware: 'Oware',
  breakthrough: 'Breakthrough',
  'fox-and-hounds': 'Fox and Hounds',
  alquerque: 'Alquerque',
  fanorona: 'Fanorona',
  'fox-and-geese': 'Fox and Geese',
  'bagh-chal': 'Bagh-chal',
  tafl: 'Tafl',
  chess: 'Chess',
  xiangqi: 'Xiangqi',
  shatranj: 'Shatranj',
  makruk: 'Makruk',
  nim: 'Nim',
  congkak: 'Congkak',
  'snakes-and-ladders': 'Snakes and Ladders',
  'royal-game-of-ur': 'Royal Game of Ur',
  'game-of-the-goose': 'Game of the Goose',
};

/** Ví dụ "Chess GM Bot 1.1 (Dễ)". */
export function botName(
  gameId: GameId,
  variant: { preset: string | null; params: Record<string, number> },
  level: BotLevel,
  version = defaultVersion(gameId, level),
  locale: Locale = 'vi',
): string {
  const { m, n, k } = variant.params;
  const tictactoe = gameId === 'mnk' && (variant.preset === 'tictactoe' || (m === 3 && n === 3 && k === 3));
  return `${tictactoe ? 'TicTacToe' : GAME_NAME[gameId]} GM Bot ${version} (${levelLabel(level, locale)})`;
}
