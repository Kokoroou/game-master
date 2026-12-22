/**
 * Game chơi bằng quân đen và quân trắng (Cờ Mill, Cờ lật, Cờ đam): ghế nào cầm màu nào, theo mô tả trong spec. Các game
 * khác dùng màu ghế (đỏ, xanh dương…).
 */
import type { Locale } from '../i18n';
import type { GameId } from './specs';

export type Side = 'black' | 'white';

const SIDES: Partial<Record<GameId, readonly [Side, Side]>> = {
  'nine-mens-morris': ['white', 'black'],
  reversi: ['black', 'white'],
  draughts: ['black', 'white'],
};

/** Màu quân của ghế, hoặc null nếu game không chơi bằng quân đen trắng. */
export function sideOf(gameId: GameId, seat: number): Side | null {
  return SIDES[gameId]?.[seat] ?? null;
}

export function sideName(side: Side, locale: Locale = 'vi'): string {
  if (locale === 'en') return side;
  return side === 'black' ? 'đen' : 'trắng';
}
