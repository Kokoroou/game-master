/** Danh sách bot (`games/bots.json`): mỗi phiên bản là một cấu hình; số major là thuật toán. */
import registryJson from '../../../../games/bots.json';

export type BotTag = 'easy' | 'medium' | 'hard' | 'released';
export interface RegisteredBot {
  version: string;
  bot: string;
  tags: BotTag[];
}
export interface BotRegistry {
  games: { id: string; name: string; game: string; preset?: string; bots: RegisteredBot[] }[];
}
export const REGISTRY = registryJson as BotRegistry;
export const RANDOM_VERSION = '0.1';

export type Algorithm = 'random' | 'mcts' | 'guided' | 'theory';
export const algorithmOf = (bot: string) => bot.split(':')[0] as Algorithm;
/** Thuật toán tìm kiếm có ngân sách vòng (`mcts:N`, `guided:N`). Thuật toán khác không có số vòng. */
export const usesIterations = (bot: string) => ['mcts', 'guided'].includes(algorithmOf(bot));
export const iterationsOf = (bot: string) => (usesIterations(bot) ? Number(bot.split(':')[1] ?? 0) : 0);

/** Các bot đã đăng ký của một game. Game có nhiều thang điểm (mnk) dùng chung một bộ phiên bản. */
export function botsOf(gameId: string): RegisteredBot[] {
  return REGISTRY.games.find((g) => g.game === gameId)?.bots ?? [];
}

export function defaultVersion(gameId: string, level: BotTag | 'random'): string {
  if (level === 'random') return RANDOM_VERSION;
  return botsOf(gameId).find((b) => b.tags.includes(level))?.version ?? RANDOM_VERSION;
}
