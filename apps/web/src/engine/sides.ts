/**
 * Game chơi bằng quân đen và quân trắng (Cờ Mill, Cờ lật, Cờ đam, Cờ gánh, Đột phá, Cờ vua), quân đỏ và quân đen (Cờ tướng) hoặc hai bên
 * không đều quân (cáo và chó, cáo và ngỗng, hổ và dê, phe công và phe thủ): ghế nào cầm quân nào, theo mô tả trong spec. Các game khác dùng màu ghế (đỏ, xanh dương…).
 */
import type { Locale } from '../i18n';
import type { GameId } from './specs';

export type Side = 'black' | 'white' | 'red' | 'fox' | 'hound' | 'goose' | 'goat' | 'tiger' | 'attacker' | 'defender';

const SIDES: Partial<Record<GameId, readonly [Side, Side]>> = {
  'nine-mens-morris': ['white', 'black'],
  reversi: ['black', 'white'],
  draughts: ['black', 'white'],
  'co-ganh': ['black', 'white'],
  breakthrough: ['black', 'white'],
  'fox-and-hounds': ['fox', 'hound'],
  alquerque: ['black', 'white'],
  fanorona: ['white', 'black'],
  'fox-and-geese': ['goose', 'fox'],
  'bagh-chal': ['goat', 'tiger'],
  tafl: ['attacker', 'defender'],
  chess: ['white', 'black'],
  xiangqi: ['red', 'black'],
  shatranj: ['white', 'black'],
  makruk: ['white', 'black'],
};

/** Quân của ghế, hoặc null nếu game phân biệt hai bên bằng màu ghế. */
export function sideOf(gameId: GameId, seat: number): Side | null {
  return SIDES[gameId]?.[seat] ?? null;
}

const NAME_VI: Record<Side, string> = { black: 'đen', white: 'trắng', red: 'đỏ', fox: 'cáo', hound: 'chó săn', goose: 'ngỗng', goat: 'dê', tiger: 'hổ', attacker: 'phe công', defender: 'phe thủ' };

export function sideName(side: Side, locale: Locale = 'vi'): string {
  return locale === 'en' ? side : NAME_VI[side];
}
