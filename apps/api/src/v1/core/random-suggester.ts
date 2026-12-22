import type { Random, Suggester } from "../ports";

/** Bản đầu: chỉ có `random`, một nước hợp lệ bất kỳ. Các tier chạy bot được thêm ở suggester khác. */
export function randomSuggester(random: Random): Suggester {
  return {
    cost: (tier) => (tier === "random" ? 0 : null),
    suggest: async ({ legalMoves }) => {
      const pick = legalMoves[random.below(legalMoves.length)];
      return pick ? [{ ...pick, share: null, score: null }] : [];
    },
  };
}
