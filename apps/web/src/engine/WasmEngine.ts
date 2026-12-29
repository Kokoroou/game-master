/**
 * EngineClient chạy engine Rust (gói `gm-wasm`). Mặc định gọi qua Web Worker (`engine.worker.ts`);
 * test dùng `DirectTransport` để chạy cùng lõi trong Node.
 */
import {
  IllegalMoveError,
  type BotLevel,
  type EngineClient,
  type GameParams,
  type GameState,
  type Move,
} from './EngineClient';
import { botSpec } from './bots';
import { ROYAL, type RoyalStatus } from './royal';
import type { EngineRequest, WasmCore } from './wasmCore';

/** Hình JSON của State do engine sinh (ADR 0002, ADR 0004). Chỉ đọc, không ghi lại. */
export interface Snapshot {
  game: string;
  spec_hash: string;
  seed: number;
  players: number;
  current_player: number | null;
  phase: string;
  chance: string | null;
  board: { rows: number; cols: number; cells: ({ piece: string; owner: number } | null)[] };
  /** `arrays`: biến mảng (ADR 0008), chỉ có ở game khai báo mảng (Kalah, Ô ăn quan, Nối điểm tạo ô). */
  vars: { global: Record<string, number>; per_player: Record<string, number[]>; arrays?: Record<string, number[]> };
  pieces?: PieceSnapshot[];
  /** Khoá các thế cờ đã qua (ADR 0009), chỉ có ở game hoà do lặp thế cờ (Cờ Mill, Cờ đam). Engine đọc lại từ JSON gốc. */
  history?: string[];
  move_count: number;
  last_cell: number | null;
  last_mover: number | null;
  terminal: boolean;
  winner: number | null;
  returns: number[] | null;
  /** Không thuộc State: `WasmEngine` hỏi thêm engine cho Cờ vua, Cờ tướng (vua đang bị chiếu, hết nước đi). */
  royal?: RoyalStatus;
  /** Không thuộc State: nước hợp lệ ở thế này, chỉ lấy cho Cờ vua (ký hiệu SAN cần biết quân nào cùng tới được ô). */
  legal?: Move[];
}

export interface PieceSnapshot {
  kind: string;
  owner: number;
  index: number;
  /** -1 = trong chuồng; chỉ số cuối của đường = đích. */
  progress: number;
  cell: number | null;
  finished: boolean;
}

interface WasmData {
  json: string;
  snap: Snapshot;
}

export function snapshotOf(state: GameState): Snapshot {
  return (state.data as WasmData).snap;
}

export function stateJsonOf(state: GameState): string {
  return (state.data as WasmData).json;
}

export interface Transport {
  request(req: EngineRequest): Promise<unknown>;
  cancel(): void;
}

/** Chạy lõi ngay trong luồng hiện tại (test, hoặc môi trường không có Worker). */
export class DirectTransport implements Transport {
  constructor(private readonly core: WasmCore) {}
  async request(req: EngineRequest): Promise<unknown> {
    return this.core.handle(req);
  }
  cancel(): void {}
}

/** Gọi lõi trong Web Worker. `cancel()` dừng hẳn Worker (bot đang nghĩ), lần gọi sau tạo Worker mới. */
export class WorkerTransport implements Transport {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  constructor(private readonly create: () => Worker) {}

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = this.create();
    w.onmessage = (e: MessageEvent<{ id: number; ok: boolean; value?: unknown; error?: string }>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.value);
      else p.reject(new Error(e.data.error ?? 'Lỗi engine'));
    };
    w.onerror = (e) => {
      e.preventDefault();
      this.failAll(new Error(`Không chạy được engine: ${e.message || 'lỗi Worker'}`));
      this.worker?.terminate();
      this.worker = null;
    };
    this.worker = w;
    return w;
  }

  private failAll(err: Error) {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  request(req: EngineRequest): Promise<unknown> {
    const w = this.ensure();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ id, req });
    });
  }

  cancel(): void {
    if (!this.worker) return;
    this.worker.terminate();
    this.worker = null;
    this.failAll(new DOMException('Đã dừng', 'AbortError'));
  }
}

export class WasmEngine implements EngineClient {
  constructor(private readonly transport: Transport) {}

  private async state(base: Omit<GameState, 'currentPlayer' | 'data'>, json: string): Promise<GameState> {
    const snap = JSON.parse(json) as Snapshot;
    const { gameId, params } = base;
    if (gameId in ROYAL) snap.royal = JSON.parse((await this.transport.request({ op: 'royalStatus', gameId, params, state: json })) as string) as RoyalStatus;
    if (gameId === 'chess' || gameId === 'shatranj' || gameId === 'makruk') snap.legal = JSON.parse((await this.transport.request({ op: 'legalMoves', gameId, params, state: json })) as string) as Move[];
    return { ...base, currentPlayer: snap.current_player ?? -1, data: { json, snap } satisfies WasmData };
  }

  private ref(state: GameState) {
    return { gameId: state.gameId, params: state.params, state: stateJsonOf(state) };
  }

  async newGame(gameId: string, params: GameParams, seed: number, players: number): Promise<GameState> {
    const json = (await this.transport.request({ op: 'newGame', gameId, params, seed, players })) as string;
    return this.state({ gameId, params: { ...params }, seed, players, moves: [] }, json);
  }

  async legalMoves(state: GameState): Promise<Move[]> {
    return JSON.parse((await this.transport.request({ op: 'legalMoves', ...this.ref(state) })) as string) as Move[];
  }

  async apply(state: GameState, move: Move): Promise<GameState> {
    let json: string;
    try {
      json = (await this.transport.request({ op: 'apply', ...this.ref(state), move: JSON.stringify(move) })) as string;
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.startsWith('apply:') || msg.startsWith('bad move')) throw new IllegalMoveError(msg);
      throw e;
    }
    const { gameId, params, seed, players } = state;
    return this.state({ gameId, params, seed, players, moves: [...state.moves, move] }, json);
  }

  /** Các thế trung gian của một nước (mỗi hạt rải), để phát lại từng bước; không phải thế cờ thật. */
  async trace(state: GameState, move: Move): Promise<Snapshot[]> {
    const out = (await this.transport.request({ op: 'trace', ...this.ref(state), move: JSON.stringify(move) })) as string;
    return JSON.parse(out) as Snapshot[];
  }

  async isTerminal(state: GameState): Promise<boolean> {
    return snapshotOf(state).terminal;
  }

  async returns(state: GameState): Promise<number[]> {
    return JSON.parse((await this.transport.request({ op: 'returns', ...this.ref(state) })) as string) as number[];
  }

  async isChanceNode(state: GameState): Promise<boolean> {
    return snapshotOf(state).chance !== null;
  }

  async sampleChance(state: GameState): Promise<Move | null> {
    const out = (await this.transport.request({ op: 'sampleChance', ...this.ref(state) })) as string | null;
    return out === null ? null : (JSON.parse(out) as Move);
  }

  /** Spec bản nháp (Studio) thay spec của `gameId` trong engine này; ném `draft_rejected` nếu không qua `checkSpec`. */
  async loadDraft(gameId: string, spec: string, base: string | null): Promise<void> {
    await this.transport.request({ op: 'loadDraft', gameId, spec, base });
  }

  /** `spec`: chuỗi bot thay cho cấu hình theo game (ví dụ `mcts:100` cho bản nháp). */
  async botMove(state: GameState, level: BotLevel, spec?: string): Promise<Move> {
    const seat = Math.max(0, state.currentPlayer);
    // Số mô phỏng theo cấu hình admin (`mcts:N` hoặc `guided:N`) nếu khác mặc định của mức.
    const bot = spec ?? botSpec(level, state.gameId);
    const out = (await this.transport.request({ op: 'botMove', ...this.ref(state), level: bot, seed: state.seed, seat })) as string;
    return JSON.parse(out) as Move;
  }

  async specHash(gameId: string, params: GameParams): Promise<string> {
    return (await this.transport.request({ op: 'specHash', gameId, params })) as string;
  }

  /** Phát lại một `GameRecord` (định dạng của gm-core) bằng engine; trả kết quả JSON của `replay`. */
  async replay(gameId: string, params: GameParams, recordJson: string): Promise<{ ok: boolean; code?: string; message?: string }> {
    const out = (await this.transport.request({ op: 'replay', gameId, params, record: recordJson })) as string;
    return JSON.parse(out) as { ok: boolean; code?: string; message?: string };
  }

  cancel(): void {
    this.transport.cancel();
  }
}
