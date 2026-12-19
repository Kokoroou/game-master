/**
 * Mức bot và giới hạn theo cỡ bàn. Bot chạy trong trình duyệt của người chơi (Web Worker), nên mức quá chậm
 * với một cỡ bàn bị tắt thay vì để người chơi chờ nhiều giây mỗi nước.
 */
import type { BotLevel, GameParams } from './EngineClient';
import { effectiveParams, type GameId } from './specs';

export type SeatKind = 'human' | BotLevel;

export const LEVELS: readonly BotLevel[] = ['random', 'easy', 'medium', 'hard'];
export const LEVEL_LABEL: Record<BotLevel, string> = { random: 'Ngẫu nhiên', easy: 'Dễ', medium: 'Vừa', hard: 'Khó' };
/** Số mô phỏng MCTS mỗi nước (khớp `gm_bot::Level::iterations`). */
export const LEVEL_ITERATIONS: Record<BotLevel, number> = { random: 0, easy: 100, medium: 1000, hard: 5000 };
/** Mã số mức bot gửi lên API (`seats[].botLevel`). */
export const LEVEL_NUMBER: Record<BotLevel, number> = { random: 0, easy: 1, medium: 2, hard: 3 };
export const DEFAULT_LEVEL: BotLevel = 'medium';

/** Thời gian nghĩ tối đa chấp nhận được cho một nước, ước lượng trên máy tầm trung. */
export const THINK_BUDGET_MS = 2000;

/**
 * Thời gian một mô phỏng MCTS (ms), đo trong Node với gói wasm (opt-level 3), xem `crates/gm-wasm/README.md`:
 * caro tỉ lệ với số ô (15×15 Vừa ≈ 0,6 s/nước), cá ngựa theo số người (4 người Vừa ≈ 0,85 s/nước có lựa chọn).
 */
export function msPerIteration(gameId: GameId, params: GameParams, players: number): number {
  if (gameId === 'mnk') {
    const p = effectiveParams('mnk', params);
    return p['m']! * p['n']! * 0.0027;
  }
  const pieces = effectiveParams('ludo', params)['pieces']!;
  return 0.28 * (players - 1) * (pieces / 4);
}

export function estimateMs(level: BotLevel, gameId: GameId, params: GameParams, players: number): number {
  return LEVEL_ITERATIONS[level] * msPerIteration(gameId, params, players);
}

export function levelAllowed(level: BotLevel, gameId: GameId, params: GameParams, players: number): boolean {
  return estimateMs(level, gameId, params, players) <= THINK_BUDGET_MS;
}

/** Mức cao nhất được phép, không vượt `level`. */
export function clampLevel(level: BotLevel, gameId: GameId, params: GameParams, players: number): BotLevel {
  for (let i = LEVELS.indexOf(level); i > 0; i--) {
    if (levelAllowed(LEVELS[i]!, gameId, params, players)) return LEVELS[i]!;
  }
  return 'random';
}

export function seatKindLabel(kind: SeatKind): string {
  return kind === 'human' ? 'Người' : `Bot ${LEVEL_LABEL[kind]}`;
}

/** "khoảng 0,7 giây" / "dưới 0,1 giây". */
export function formatSeconds(ms: number): string {
  if (ms < 100) return 'dưới 0,1 giây';
  return `khoảng ${(ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây`;
}
