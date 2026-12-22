/**
 * Xuất/nhập ván. Định dạng tệp là `GameRecord` của gm-core (ADR 0002, `gm replay` đọc được), thêm `seat_kinds`
 * (ai ngồi ghế nào trên web; engine bỏ qua khoá lạ). Gửi lên API thì đổi sang hình `GameRecord` của `apps/api`.
 */
import { LEVEL_NUMBER, LEVELS, type SeatKind } from './bots';
import type { Move } from './EngineClient';
import { effectiveParams, GAME_IDS, isGameId, SPECS, type GameId } from './specs';

export interface CoreRecord {
  spec_hash: string;
  seed: number;
  players: number;
  moves: Move[];
  result: { winner: number | null; returns: number[] };
  game: GameId;
  params: Record<string, number>;
  seat_kinds?: SeatKind[];
}

export interface RecordInput {
  gameId: GameId;
  params: Record<string, unknown>;
  specHash: string;
  seed: number;
  players: number;
  moves: Move[];
  /** null khi ván chưa xong. */
  result: { winner: number | null; returns: number[] } | null;
  seats: SeatKind[];
}

export function buildRecord(input: RecordInput): CoreRecord {
  return {
    spec_hash: input.specHash,
    seed: input.seed,
    players: input.players,
    moves: input.moves,
    result: input.result ?? { winner: null, returns: new Array<number>(input.players).fill(0) },
    game: input.gameId,
    params: effectiveParams(input.gameId, input.params),
    seat_kinds: input.seats,
  };
}

export interface ParsedRecord {
  gameId: GameId;
  params: Record<string, number>;
  specHash: string;
  seed: number;
  players: number;
  moves: Move[];
  seats: SeatKind[] | null;
}

/** Đọc tệp ván; ném Error với thông báo tiếng Việt nếu sai hình. Tính hợp lệ của nước đi do engine kiểm. */
export function parseRecord(text: string): ParsedRecord {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Tệp không phải JSON hợp lệ.');
  }
  const r = raw as Partial<CoreRecord> & { gameId?: unknown };
  const gameId = r.game ?? r.gameId;
  if (!isGameId(gameId)) throw new Error(`Tệp không ghi game (cần "game" là một trong: ${GAME_IDS.map((g) => `"${g}"`).join(', ')}).`);
  if (typeof r.spec_hash !== 'string') throw new Error('Thiếu "spec_hash".');
  if (typeof r.seed !== 'number' || !Number.isSafeInteger(r.seed) || r.seed < 0) throw new Error('"seed" phải là số nguyên không âm.');
  const spec = SPECS[gameId];
  if (typeof r.players !== 'number' || r.players < spec.players.min || r.players > spec.players.max) {
    throw new Error(`"players" phải từ ${spec.players.min} đến ${spec.players.max}.`);
  }
  if (!Array.isArray(r.moves) || !r.moves.every((m) => m && typeof m.action === 'string' && typeof m.args === 'object' && m.args !== null)) {
    throw new Error('"moves" phải là danh sách nước đi {action, args}.');
  }
  const params: Record<string, number> = {};
  for (const [k, v] of Object.entries(r.params ?? {})) {
    if (typeof v !== 'number' || !Number.isInteger(v)) throw new Error(`Tham số "${k}" phải là số nguyên.`);
    params[k] = v;
  }
  effectiveParams(gameId, params);
  const kinds = r.seat_kinds;
  const seats =
    Array.isArray(kinds) && kinds.length === r.players && kinds.every((k) => k === 'human' || (LEVELS as readonly string[]).includes(k))
      ? kinds
      : null;
  return { gameId, params, specHash: r.spec_hash, seed: r.seed, players: r.players, moves: r.moves, seats };
}

/** Số nước tối đa API nhận (`apps/api`, MAX_MOVES). */
export const API_MAX_MOVES = 2000;

/**
 * Body cho `POST /api/games`. Ghế người đầu tiên là người đăng nhập; các ghế người khác (chơi chung máy) là khách.
 * Ván có bot không tính hạng (API tự xử lý).
 */
export function apiPayload(rec: CoreRecord, seats: readonly SeatKind[], userId: string) {
  const firstHuman = seats.indexOf('human');
  return {
    gameId: rec.game,
    specHash: rec.spec_hash,
    seed: String(rec.seed),
    players: rec.players,
    moves: rec.moves,
    result: rec.result,
    seats: seats.map((k, i) =>
      k === 'human' ? { userId: i === firstHuman ? userId : null, botLevel: null } : { userId: null, botLevel: LEVEL_NUMBER[k] },
    ),
  };
}
