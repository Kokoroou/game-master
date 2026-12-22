/**
 * Game chơi bằng quân đen và quân trắng (Cờ Mill, Cờ lật, Cờ đam, Cờ gánh, Đột phá) hoặc cáo và chó: ghế nào cầm quân
 * nào, theo mô tả trong spec. Các game khác dùng màu ghế (đỏ, xanh dương…).
 */
import type { Locale } from '../i18n';
import type { GameId } from './specs';

export type Side = 'black' | 'white' | 'fox' | 'hound';

const SIDES: Partial<Record<GameId, readonly [Side, Side]>> = {
  'nine-mens-morris': ['white', 'black'],
  reversi: ['black', 'white'],
  draughts: ['black', 'white'],
  'co-ganh': ['black', 'white'],
  breakthrough: ['black', 'white'],
  'fox-and-hounds': ['fox', 'hound'],
};

/** Quân của ghế, hoặc null nếu game phân biệt hai bên bằng màu ghế. */
export function sideOf(gameId: GameId, seat: number): Side | null {
  return SIDES[gameId]?.[seat] ?? null;
}

const NAME_VI: Record<Side, string> = { black: 'đen', white: 'trắng', fox: 'cáo', hound: 'chó săn' };

export function sideName(side: Side, locale: Locale = 'vi'): string {
  return locale === 'en' ? side : NAME_VI[side];
}
