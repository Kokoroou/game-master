/**
 * Tên bot: "<tên game tiếng Anh> GM Bot <phiên bản>", mỗi mức trên web là một phiên bản. Khớp `apps/api/src/bots.ts`.
 */
import type { Locale } from '../i18n';
import type { BotLevel } from './EngineClient';
import { levelLabel } from './bots';
import type { GameId } from './specs';

export const BOT_VERSION: Record<BotLevel, string> = { random: '1.0', easy: '1.1', medium: '1.2', hard: '1.3' };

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
  chess: 'Chess',
  xiangqi: 'Xiangqi',
};

/** Ví dụ "Chess GM Bot 1.1 (Dễ)". */
export function botName(
  gameId: GameId,
  variant: { preset: string | null; params: Record<string, number> },
  level: BotLevel,
  version = BOT_VERSION[level],
  locale: Locale = 'vi',
): string {
  const { m, n, k } = variant.params;
  const tictactoe = gameId === 'mnk' && (variant.preset === 'tictactoe' || (m === 3 && n === 3 && k === 3));
  return `${tictactoe ? 'TicTacToe' : GAME_NAME[gameId]} GM Bot ${version} (${levelLabel(level, locale)})`;
}
