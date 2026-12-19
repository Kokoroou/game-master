/**
 * Lõi đồng bộ quanh gói `gm-wasm` (dùng trong Web Worker, và trực tiếp trong test Node).
 * Không có logic luật: mọi câu hỏi chuyển cho engine Rust. State luôn là chuỗi JSON do engine sinh.
 */
import type { GameParams } from './EngineClient';
import { variantOf } from './variant';

interface WasmGameLike {
  specHash(): string;
  newGame(seed: unknown, players: number): string;
  legalMoves(state: string): string;
  apply(state: string, move: string): string;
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
}

export type EngineRequest =
  | { op: 'specHash'; gameId: string; params: GameParams }
  | { op: 'newGame'; gameId: string; params: GameParams; seed: number; players: number }
  | { op: 'legalMoves' | 'isTerminal' | 'returns' | 'isChanceNode' | 'sampleChance'; gameId: string; params: GameParams; state: string }
  | { op: 'apply'; gameId: string; params: GameParams; state: string; move: string }
  | { op: 'botMove'; gameId: string; params: GameParams; state: string; level: string; seed: number; seat: number }
  | { op: 'replay'; gameId: string; params: GameParams; record: string };

export class WasmCore {
  private games = new Map<string, WasmGameLike>();

  constructor(
    private readonly mod: WasmModule,
    private readonly specs: Readonly<Record<string, string>>,
  ) {}

  private variantJson(params: GameParams): string {
    return JSON.stringify(variantOf(params));
  }

  private game(gameId: string, params: GameParams): WasmGameLike {
    const variant = this.variantJson(params);
    const key = `${gameId}\n${variant}`;
    let g = this.games.get(key);
    if (!g) {
      const spec = this.specs[gameId];
      if (spec === undefined) throw new Error(`Không có game "${gameId}"`);
      g = this.mod.WasmGame.fromSpec(spec, variant);
      if (this.games.size > 16) {
        for (const old of this.games.values()) old.free();
        this.games.clear();
      }
      this.games.set(key, g);
    }
    return g;
  }

  handle(req: EngineRequest): unknown {
    if (req.op === 'replay') {
      const spec = this.specs[req.gameId];
      if (spec === undefined) throw new Error(`Không có game "${req.gameId}"`);
      return this.mod.replay(spec, this.variantJson(req.params), req.record);
    }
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
