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

export type Algorithm = 'random' | 'mcts' | 'guided' | 'theory' | 'greedy' | 'alphabeta' | 'retro' | 'expectiminimax';
export const algorithmOf = (bot: string) => bot.split(':')[0] as Algorithm;
/** Tìm kiếm cây Monte Carlo (`mcts:N`, `guided:N`): mức nào dùng bot họ này thì N là số vòng của mức. */
export const usesIterations = (bot: string) => ['mcts', 'guided'].includes(algorithmOf(bot));
/** Ngân sách của bot đếm theo số thế cờ, không phải số vòng. */
export const countsPositions = (algorithm: Algorithm) => ['alphabeta', 'retro', 'expectiminimax'].includes(algorithm);
/** Ngân sách tìm kiếm mỗi nước: số vòng của `mcts`/`guided`, số thế của bot đếm theo thế, 0 nếu không có. */
export const iterationsOf = (bot: string) => Number(bot.split(':')[1] ?? 0);
/**
 * Ngân sách quy về số vòng `guided`, để ước lượng thời gian. Một vòng chấm mọi con của một lá nên đáng giá nhiều thế;
 * tính 5 thế một vòng là ước lượng dư (chậm hơn thật) ở các game đã đăng ký. `retro` không giải được thì đã tốn công liệt kê rồi mới
 * chạy `guided` mức Khó (5.000 vòng), nên tính gấp đôi.
 */
export const searchCost = (bot: string) => {
  const algorithm = algorithmOf(bot);
  if (algorithm === 'retro') return 10_000;
  return countsPositions(algorithm) ? iterationsOf(bot) / 5 : iterationsOf(bot);
};

/** Các bot đã đăng ký của một game. Game có nhiều thang điểm (mnk) dùng chung một bộ phiên bản. */
export function botsOf(gameId: string): RegisteredBot[] {
  return REGISTRY.games.find((g) => g.game === gameId)?.bots ?? [];
}

export function defaultVersion(gameId: string, level: BotTag | 'random'): string {
  if (level === 'random') return RANDOM_VERSION;
  return botsOf(gameId).find((b) => b.tags.includes(level))?.version ?? RANDOM_VERSION;
}
