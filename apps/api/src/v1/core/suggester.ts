import type { BotInfo, Random, Suggester, Suggestion } from "../ports";

/** Bot đã cấu hình cho một tier; `null` = tier chưa mở cho game và bàn này. */
export type BotResolver = (gameId: string, cells: number, tier: "realtime" | "standard" | "deep") => Promise<{ version: string; bot: string } | null>;

/** Credit mỗi lần gợi ý bằng bot. */
export const TIER_CREDITS = { random: 0, realtime: 1, standard: 10, deep: 60 } as const;

/** Các phiên bản đã đăng ký và bản nào chạy được trên bàn `cells` ô. */
export interface BotCatalog {
  list(gameId: string): { version: string; bot: string; available: boolean }[];
  find(gameId: string, version: string, cells: number): { version: string; bot: string } | null;
}

const NO_BOTS: BotCatalog = { list: () => [], find: () => null };

/** Giá của một bản chọn đích danh: bản nào chạy được cũng nghĩ dưới 1 giây, nên tính như `realtime`. */
const priceOf = (bot: string) => (bot === "random" ? TIER_CREDITS.random : TIER_CREDITS.realtime);

/** `random`: một nước hợp lệ bất kỳ. Tier khác chạy bot mà `resolve` chỉ tới. */
export function botSuggester(random: Random, resolve: BotResolver = async () => null, catalog: BotCatalog = NO_BOTS): Suggester {
  return {
    bots: (gameId) =>
      catalog.list(gameId).map(({ version, bot, available }): BotInfo => ({ version, algorithm: bot.split(":")[0]!, available, credits: priceOf(bot) })),
    async exact({ game, cells, version }) {
      const found = catalog.find(game.id, version, cells);
      return found && { ...found, cost: priceOf(found.bot), tier: found.bot === "random" ? "random" : "realtime" };
    },
    async select({ game, cells, tier }) {
      if (tier === "random") return { bot: null, version: null, cost: 0 };
      const found = await resolve(game.id, cells, tier);
      return found && { ...found, cost: TIER_CREDITS[tier] };
    },
    async suggest({ choice, game, state, legalMoves, top }) {
      const anyMove = (): Suggestion[] => {
        const pick = legalMoves[random.below(legalMoves.length)];
        return pick ? [{ ...pick, share: null, score: null }] : [];
      };
      if (choice.bot === null || choice.bot === "random" || legalMoves.length <= 1) return anyMove();
      const { best, moves } = game.search(state, choice.bot);
      const total = moves.reduce((n, m) => n + m.visits, 0);
      const coded = (move: unknown) => legalMoves.find((m) => JSON.stringify(m.move) === JSON.stringify(move));
      const ranked = moves.flatMap(({ move, visits, value }): Suggestion[] => {
        const hit = coded(move);
        return hit ? [{ ...hit, share: total > 0 ? visits / total : null, score: Math.min(1, Math.max(0, value)) }] : [];
      });
      // Nước bot chọn đứng đầu; bot không có thống kê (lý thuyết, tham lam…) chỉ trả nước đó.
      const first = coded(best);
      if (!first) return anyMove();
      const head = ranked.find((m) => m.code === first.code) ?? { ...first, share: null, score: null };
      return [head, ...ranked.filter((m) => m.code !== first.code)].slice(0, top);
    },
  };
}
