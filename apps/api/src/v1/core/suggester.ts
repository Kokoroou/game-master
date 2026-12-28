import type { Random, Suggester, Suggestion } from "../ports";

/** Bot đã cấu hình cho một tier; `null` = tier chưa mở cho game và bàn này. */
export type BotResolver = (gameId: string, cells: number, tier: "realtime" | "standard" | "deep") => Promise<{ version: string; bot: string } | null>;

/** Credit mỗi lần gợi ý bằng bot. */
export const TIER_CREDITS = { random: 0, realtime: 1, standard: 10, deep: 60 } as const;

/** `random`: một nước hợp lệ bất kỳ. Tier khác chạy bot mà `resolve` chỉ tới. */
export function botSuggester(random: Random, resolve: BotResolver = async () => null): Suggester {
  return {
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
