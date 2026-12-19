/** Elo cho game 2 người. Thuần tuý, không phụ thuộc D1. */

export const ELO_INITIAL = 1500;
/** K = 32 cho 30 ván đầu của người chơi (hạng còn dao động), 16 sau đó. */
export const ELO_K_NEW = 32;
export const ELO_K_ESTABLISHED = 16;
export const ELO_ESTABLISHED_AFTER = 30;

export function eloK(gamesPlayed: number): number {
  return gamesPlayed < ELO_ESTABLISHED_AFTER ? ELO_K_NEW : ELO_K_ESTABLISHED;
}

/** Xác suất kỳ vọng thắng (hoà tính 0,5) của người có điểm `a` trước người có điểm `b`. */
export function eloExpected(a: number, b: number): number {
  return 1 / (1 + 10 ** ((b - a) / 400));
}

export interface EloPlayer {
  rating: number;
  gamesPlayed: number;
}

/** `scoreA` = 1 nếu A thắng, 0,5 nếu hoà, 0 nếu thua. Trả điểm mới của A và B. */
export function eloUpdate(a: EloPlayer, b: EloPlayer, scoreA: 0 | 0.5 | 1): { a: number; b: number } {
  const ea = eloExpected(a.rating, b.rating);
  return {
    a: a.rating + eloK(a.gamesPlayed) * (scoreA - ea),
    b: b.rating + eloK(b.gamesPlayed) * (1 - scoreA - (1 - ea)),
  };
}
