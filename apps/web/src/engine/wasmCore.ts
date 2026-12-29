/**
 * Lõi đồng bộ quanh gói `gm-wasm` (dùng trong Web Worker, và trực tiếp trong test Node).
 * Không có logic luật: mọi câu hỏi chuyển cho engine Rust. State luôn là chuỗi JSON do engine sinh.
 */
import type { GameParams } from './EngineClient';
import { checkProbeSpec, reopenedState, ROYAL, type RoyalStatus } from './royal';
import { variantOf } from './variant';

interface WasmGameLike {
  specHash(): string;
  newGame(seed: unknown, players: number): string;
  legalMoves(state: string): string;
  apply(state: string, move: string): string;
  trace(state: string, move: string): string;
  isTerminal(state: string): boolean;
  returns(state: string): string;
  isChanceNode(state: string): boolean;
  sampleChance(state: string): string | undefined;
  botMove(state: string, bot: string, seed: unknown): string;
  free(): void;
}

export interface WasmModule {
  WasmGame: { fromSpec(spec: string, variant: string): WasmGameLike };
  botSeed(gameSeed: unknown, seat: number): string;
  replay(spec: string, variant: string, record: string): string;
  checkSpec(spec: string, maxStepCost: number): string;
}

export type EngineRequest =
  | { op: 'specHash'; gameId: string; params: GameParams }
  | { op: 'newGame'; gameId: string; params: GameParams; seed: number; players: number }
  | { op: 'legalMoves' | 'isTerminal' | 'returns' | 'isChanceNode' | 'sampleChance'; gameId: string; params: GameParams; state: string }
  | { op: 'apply' | 'trace'; gameId: string; params: GameParams; state: string; move: string }
  | { op: 'botMove'; gameId: string; params: GameParams; state: string; level: string; seed: number; seat: number }
  /** Bị chiếu, hết nước (chỉ game trong `ROYAL`); trả JSON `RoyalStatus`. */
  | { op: 'royalStatus'; gameId: string; params: GameParams; state: string }
  | { op: 'replay'; gameId: string; params: GameParams; record: string }
  /**
   * Nạp spec bản nháp của Studio dưới tên `gameId`, sau khi nó qua `checkSpec` như ở máy chủ (`base`: game gốc của
   * biến thể, để nới trần chi phí theo game đó).
   */
  | { op: 'loadDraft'; gameId: string; spec: string; base: string | null };

export class WasmCore {
  private games = new Map<string, WasmGameLike>();
  private draft: { gameId: string; spec: string } | null = null;

  constructor(
    private readonly mod: WasmModule,
    private readonly specs: Readonly<Record<string, string>>,
  ) {}

  private variantJson(params: GameParams): string {
    return JSON.stringify(variantOf(params));
  }

  /** `probe`: spec phụ chỉ để hỏi "vua có bị tấn công không" (`royal.ts`). */
  private game(gameId: string, params: GameParams, probe = false): WasmGameLike {
    const variant = this.variantJson(params);
    const key = `${gameId}\n${variant}\n${probe}`;
    let g = this.games.get(key);
    if (!g) {
      const spec = this.draft?.gameId === gameId ? this.draft.spec : this.specs[gameId];
      if (spec === undefined) throw new Error(`Không có game "${gameId}"`);
      g = this.mod.WasmGame.fromSpec(probe ? checkProbeSpec(spec, ROYAL[gameId]!) : spec, variant);
      if (this.games.size > 16) {
        for (const old of this.games.values()) old.free();
        this.games.clear();
      }
      this.games.set(key, g);
    }
    return g;
  }

  private royalStatus(gameId: string, params: GameParams, state: string): RoyalStatus {
    const ask = (probe: boolean) => {
      const g = this.game(gameId, params, probe);
      return JSON.parse(g.legalMoves(reopenedState(state, g.specHash()))) as { args: Record<string, unknown> }[];
    };
    const [checked] = ask(true);
    return { check: checked ? Number(checked.args['cell']) : null, stuck: ask(false).length === 0 };
  }

  private loadDraft(gameId: string, spec: string, base: string | null): void {
    const check = (json: string, cap: number) => JSON.parse(this.mod.checkSpec(json, cap)) as { ok: boolean; info: { step_cost: number } | null };
    const like = base === null ? undefined : this.specs[base];
    const cap = like === undefined ? 0 : (check(like, Number.MAX_VALUE).info?.step_cost ?? 0) * 4;
    if (!check(spec, cap).ok) throw new Error('draft_rejected');
    for (const old of this.games.values()) old.free();
    this.games.clear();
    this.draft = { gameId, spec };
  }

  handle(req: EngineRequest): unknown {
    if (req.op === 'loadDraft') return this.loadDraft(req.gameId, req.spec, req.base);
    if (req.op === 'replay') {
      const spec = this.specs[req.gameId];
      if (spec === undefined) throw new Error(`Không có game "${req.gameId}"`);
      return this.mod.replay(spec, this.variantJson(req.params), req.record);
    }
    if (req.op === 'royalStatus') return JSON.stringify(this.royalStatus(req.gameId, req.params, req.state));
    const g = this.game(req.gameId, req.params);
    switch (req.op) {
      case 'specHash':
        return g.specHash();
      case 'newGame':
        return g.newGame(req.seed, req.players);
      case 'legalMoves':
        return g.legalMoves(req.state);
      case 'apply':
        return g.apply(req.state, req.move);
      case 'trace':
        return g.trace(req.state, req.move);
      case 'isTerminal':
        return g.isTerminal(req.state);
      case 'returns':
        return g.returns(req.state);
      case 'isChanceNode':
        return g.isChanceNode(req.state);
      case 'sampleChance':
        return g.sampleChance(req.state) ?? null;
      case 'botMove':
        return g.botMove(req.state, req.level, this.mod.botSeed(req.seed, req.seat));
    }
  }
}
