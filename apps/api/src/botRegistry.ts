/** Danh sách bot (`games/bots.json`): mỗi phiên bản là một cấu hình; số major là thuật toán. */
import registry from "../../../games/bots.json";

export const CONFIG_LEVELS = ["easy", "medium", "hard"] as const;
export type ConfigLevel = (typeof CONFIG_LEVELS)[number];
export const RANDOM_VERSION = "0.1";

/** Các bot đã đăng ký của một game. Game có nhiều thang điểm (mnk) dùng chung một bộ phiên bản. */
export function botsOf(gameId: string) {
  return registry.games.find((g) => g.game === gameId)?.bots ?? [];
}

/** Phiên bản mặc định của một mức: bot mang tag mức đó. */
export function defaultVersion(gameId: string, level: ConfigLevel): string | undefined {
  return botsOf(gameId).find((b) => b.tags.includes(level))?.version;
}
