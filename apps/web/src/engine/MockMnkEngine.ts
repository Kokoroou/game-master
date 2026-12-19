/**
 * TẠM THỜI: engine m,n,k viết bằng TypeScript thuần, chỉ dùng cho tới khi có WASM (GĐ1).
 * Khi `crates/gm-wasm` sẵn sàng, thay lớp này bằng WasmEngineClient mà không đổi EngineClient.
 */
import {
  IllegalMoveError,
  type EngineClient,
  type GameParams,
  type GameState,
  type Move,
  type MnkParams,
} from './EngineClient';

export const MNK_LIMITS = { minSize: 1, maxSize: 25, minK: 2 } as const;

/** Dữ liệu riêng của m,n,k: board[cell] = người chơi (0/1) hoặc -1 nếu trống. */
export interface MnkData {
  board: number[];
  winner: number | null;
  winLine: number[] | null;
}

export function parseMnkParams(params: GameParams): MnkParams {
  const { rows, cols, k } = params as Partial<MnkParams>;
  const ok = (v: unknown, min: number, max: number): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
  if (!ok(rows, MNK_LIMITS.minSize, MNK_LIMITS.maxSize) || !ok(cols, MNK_LIMITS.minSize, MNK_LIMITS.maxSize)) {
    throw new Error(`Kích thước bàn phải từ ${MNK_LIMITS.minSize} đến ${MNK_LIMITS.maxSize}`);
  }
  if (!ok(k, MNK_LIMITS.minK, Math.max(rows, cols))) {
    throw new Error('k phải từ 2 và không vượt quá cạnh lớn nhất của bàn');
  }
  return { rows, cols, k };
}

export function placeMove(cell: number): Move {
  return { action: 'place', args: { cell } };
}

export function dataOf(state: GameState): MnkData {
  return state.data as MnkData;
}

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

/** Tìm đường thắng đi qua ô `cell` của người `player`; trả về các ô của đường (đúng k ô đầu tiên tìm thấy, mở rộng nếu dài hơn). */
export function findWinLine(board: readonly number[], p: MnkParams, cell: number, player: number): number[] | null {
  const r0 = Math.floor(cell / p.cols);
  const c0 = cell % p.cols;
  for (const [dr, dc] of DIRECTIONS) {
    const line = [cell];
    for (const sign of [1, -1]) {
      let r = r0 + dr * sign;
      let c = c0 + dc * sign;
      while (r >= 0 && r < p.rows && c >= 0 && c < p.cols && board[r * p.cols + c] === player) {
        if (sign === 1) line.push(r * p.cols + c);
        else line.unshift(r * p.cols + c);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= p.k) return line;
  }
  return null;
}

export class MockMnkEngine implements EngineClient {
  async newGame(gameId: string, params: GameParams, seed: number, players: number): Promise<GameState> {
    if (gameId !== 'mnk') throw new Error(`Mock chưa hỗ trợ game "${gameId}"`);
    if (players !== 2) throw new Error('m,n,k chỉ có 2 người chơi');
    const p = parseMnkParams(params);
    const data: MnkData = { board: new Array<number>(p.rows * p.cols).fill(-1), winner: null, winLine: null };
    return { gameId, params: { ...p }, seed, players, currentPlayer: 0, moves: [], data };
  }

  async legalMoves(state: GameState): Promise<Move[]> {
    if (await this.isTerminal(state)) return [];
    const { board } = dataOf(state);
    const out: Move[] = [];
    board.forEach((v, cell) => {
      if (v === -1) out.push(placeMove(cell));
    });
    return out;
  }

  async apply(state: GameState, move: Move): Promise<GameState> {
    const p = parseMnkParams(state.params);
    const data = dataOf(state);
    if (data.winner !== null || !data.board.includes(-1)) throw new IllegalMoveError('Ván đã kết thúc');
    const cell = move.args['cell'];
    if (move.action !== 'place' || typeof cell !== 'number' || !Number.isInteger(cell)) {
      throw new IllegalMoveError('Nước đi không đúng định dạng');
    }
    if (cell < 0 || cell >= p.rows * p.cols) throw new IllegalMoveError('Ô nằm ngoài bàn');
    if (data.board[cell] !== -1) throw new IllegalMoveError('Ô đã có quân');

    const board = data.board.slice();
    const player = state.currentPlayer;
    board[cell] = player;
    const winLine = findWinLine(board, p, cell, player);
    const next: MnkData = { board, winner: winLine ? player : null, winLine };
    return {
      ...state,
      currentPlayer: 1 - player,
      moves: [...state.moves, { action: move.action, args: { cell } }],
      data: next,
    };
  }

  async isTerminal(state: GameState): Promise<boolean> {
    const { winner, board } = dataOf(state);
    return winner !== null || !board.includes(-1);
  }

  async returns(state: GameState): Promise<number[]> {
    const { winner } = dataOf(state);
    if (winner === null) return [0, 0];
    return winner === 0 ? [1, -1] : [-1, 1];
  }
}
