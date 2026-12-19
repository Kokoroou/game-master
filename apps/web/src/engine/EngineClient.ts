/**
 * Giao diện web <-> engine (ROADMAP mục 5). Mọi hàm trả Promise vì engine chạy trong Web Worker.
 * Move JSON là hợp đồng chung với engine Rust (ADR 0002): `{ action, args }`.
 * - Caro m,n,k: `{ action: "place", args: { cell } }`, `cell = row * cols + col`.
 * - Cờ cá ngựa: `roll`, `enter {piece}`, `move {piece}`, `pass`; nút may rủi: `chance {outcome}`.
 */

export interface Move {
  action: string;
  args: Record<string, unknown>;
}

/**
 * Tham số game = biến thể của spec: tên tham số trong spec (`m`, `n`, `k`, `pieces`…) và tuỳ chọn
 * `preset` (tên preset trong spec, ví dụ `"dan-gian"`).
 */
export type GameParams = Record<string, unknown>;

export interface GameState {
  gameId: string;
  params: GameParams;
  seed: number;
  players: number;
  /** Người đi lượt tiếp theo (0-based); -1 khi ván đã xong. */
  currentPlayer: number;
  /** Các nước đã đi, theo thứ tự (kể cả kết quả xúc xắc `chance`). */
  moves: Move[];
  /** Dữ liệu riêng của engine; client không nên giả định cấu trúc (xem `snapshotOf` của WasmEngine). */
  data: unknown;
}

/** Mức bot của `gm-bot` (ADR 0003): Random = bậc 0, còn lại MCTS 100 / 1.000 / 5.000 mô phỏng. */
export type BotLevel = 'random' | 'easy' | 'medium' | 'hard';

export interface EngineClient {
  newGame(gameId: string, params: GameParams, seed: number, players: number): Promise<GameState>;
  legalMoves(state: GameState): Promise<Move[]>;
  /** Ném lỗi nếu nước đi không hợp lệ. */
  apply(state: GameState, move: Move): Promise<GameState>;
  isTerminal(state: GameState): Promise<boolean>;
  /** Điểm từng người (số nguyên): caro thắng 1, thua -1, hoà 0; cá ngựa người thắng 1, còn lại 0. */
  returns(state: GameState): Promise<number[]>;

  // ---- Tuỳ chọn (engine WASM có; mock cũ không có) ----

  /** Đang chờ kết quả may rủi (xúc xắc)? Khi đó `legalMoves` trả các nước `chance`. */
  isChanceNode?(state: GameState): Promise<boolean>;
  /** Kết quả may rủi do seed của ván quyết định (tất định); `null` nếu không ở nút may rủi. */
  sampleChance?(state: GameState): Promise<Move | null>;
  /**
   * Nước của bot cho ghế đang đi. Seed của bot suy từ seed ván và ghế (giống mô phỏng hàng loạt của gm-bot),
   * nên cùng ván + cùng mức bot luôn ra cùng nước. Ở nút may rủi trả kết quả theo seed ván.
   */
  botMove?(state: GameState, level: BotLevel): Promise<Move>;
  /** Mã băm nội dung của spec sau khi áp biến thể (để ghi `GameRecord`). */
  specHash?(gameId: string, params: GameParams): Promise<string>;
  /** Dừng việc đang chạy (ví dụ bot đang nghĩ); các lời gọi đang chờ bị từ chối với `AbortError`. */
  cancel?(): void;
}

export class IllegalMoveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalMoveError';
  }
}
