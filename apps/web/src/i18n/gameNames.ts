/**
 * Nguồn duy nhất cho tên game và tên thang điểm trên mọi trang. Tên game là `play[locale].gameTitle`; thêm game mới chỉ cần
 * thêm ở đó. Chỉ thang nào khác tên game (một game nhiều thang, hoặc game chỉ để đánh giá) mới ghi ở `SCALE_NAMES`.
 * Tên bot ("Chess GM Bot 1.1") là tên riêng, không dịch (xem `engine/botNames.ts`).
 */
import { REGISTRY } from '../engine/botRegistry';
import { isGameId, type GameId } from '../engine/specs';
import type { Dict, Locale } from './index';
import { play } from './play';

/** Theo id thang trong `games/bots.json`. */
export const SCALE_NAMES: Record<string, Dict<string>> = {
  tictactoe: { vi: 'Tic-tac-toe 3×3', en: 'Tic-tac-toe 3×3' },
  gomoku: { vi: 'Cờ caro 15×15', en: 'Caro (Gomoku) 15×15' },
  'caro-19': { vi: 'Cờ caro 19×19', en: 'Caro (Gomoku) 19×19' },
  'gomoku-exact': { vi: 'Cờ caro đúng 5 quân', en: 'Caro, exactly five' },
  'tictactoe-misere': { vi: 'Tic-tac-toe ngược (misère)', en: 'Misère tic-tac-toe' },
  'tictactoe-no-diagonal': { vi: 'Tic-tac-toe không đường chéo', en: 'Tic-tac-toe without diagonals' },
  'tictactoe-center-first': { vi: 'Tic-tac-toe mở ở tâm', en: 'Tic-tac-toe, centre opening' },
};

/** Tên thang điểm; thang lạ (kết quả tải lên cũ) thì giữ id. */
export function scaleName(scaleId: string, locale: Locale): string {
  const game = REGISTRY.games.find((g) => g.id === scaleId)?.game;
  return SCALE_NAMES[scaleId]?.[locale] ?? (isGameId(game) ? play[locale].gameTitle[game] : scaleId);
}

/** Tên game theo id trong spec; game chỉ để đánh giá lấy tên thang của nó, id lạ thì giữ nguyên. */
export function gameName(gameId: string, locale: Locale): string {
  if (isGameId(gameId)) return play[locale].gameTitle[gameId];
  const scale = REGISTRY.games.find((g) => g.game === gameId);
  return scale ? scaleName(scale.id, locale) : gameId;
}

/** Game trên web ứng với một mục của `games/catalog.json`, nếu có. */
export function catalogGameId(g: { id: string; node?: string }): GameId | undefined {
  // Mục `gomoku` là preset của `mnk`, trang chơi gọi là "Cờ caro".
  if (g.id === 'gomoku') return 'mnk';
  const id = g.node ?? g.id;
  return isGameId(id) ? id : undefined;
}
