/**
 * Giao diện web <-> engine (ROADMAP mục 5). Mọi hàm trả Promise vì engine sẽ chạy trong Web Worker.
 * Move JSON là hợp đồng chung với engine Rust: `{ action, args }`.
 * Với m,n,k: `{ action: "place", args: { cell } }`, `cell = row * cols + col`.
 */

export interface Move {
  action: string;
  args: Record<string, unknown>;
}

export interface MnkParams {
  rows: number;
  cols: number;
  k: number;
}

/** Tham số game: với m,n,k là MnkParams; game khác có thể có tham số khác. */
export type GameParams = Record<string, unknown>;

export interface GameState {
  gameId: string;
  params: GameParams;
  seed: number;
  players: number;
  /** Người đi lượt tiếp theo (0-based). */
  currentPlayer: number;
  /** Các nước đã đi, theo thứ tự. */
  moves: Move[];
  /** Dữ liệu riêng của từng game; client không nên giả định cấu trúc. */
  data: unknown;
}

export interface EngineClient {
  newGame(gameId: string, params: GameParams, seed: number, players: number): Promise<GameState>;
  legalMoves(state: GameState): Promise<Move[]>;
  /** Ném lỗi nếu nước đi không hợp lệ. */
  apply(state: GameState, move: Move): Promise<GameState>;
  isTerminal(state: GameState): Promise<boolean>;
  /** Điểm từng người (số nguyên): thắng 1, thua -1, hoà 0 với game 2 người. */
  returns(state: GameState): Promise<number[]>;
}

export class IllegalMoveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalMoveError';
  }
}
