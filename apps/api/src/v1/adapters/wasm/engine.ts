/** Port `Engine` bằng gói gm-wasm. Nơi gọi tự nạp `.wasm` theo nền tảng rồi truyền `GmWasm` vào. */
import type { WasmGame } from "../../../engine/wasm";
import { V1Error } from "../../core/errors";
import type { CodedMove, Engine, GameInfo, LoadedGame, Move, StateView, Variant } from "../../ports";
import type { SpecSource } from "./catalog";

export interface GmWasm {
  fromSpec(specJson: string, variantJson: string): WasmGame;
  applyDiff(baseSpecJson: string, diffJson: string): string;
  notationHeader(text: string): string;
  notationDecode(specJson: string, text: string): string;
  notationEncodeMoves(specJson: string, variantJson: string, seed: string, players: number, movesJson: string, optionsJson: string): string;
}

interface Spec {
  json: string;
  info: GameInfo;
}

interface SpecJson {
  id: string;
  name: string;
  description: string;
  players: { min: number; max: number };
  parameters?: GameInfo["params"];
  presets?: Record<string, { description: string; params?: Record<string, number> }>;
  chance?: unknown[];
}

type Failure = { ok: false; code: string; message: string };

// Game đã biên dịch được giữ trong isolate; có trần vì params do người gọi chọn. Không `free()` khi bỏ khỏi cache:
// request khác có thể còn giữ game qua một `await`, FinalizationRegistry của wasm-bindgen sẽ thu hồi.
const CACHE_LIMIT = 32;

const SEED = "0"; // game được hỗ trợ không có ngẫu nhiên nên seed không ảnh hưởng gì

export function wasmEngine(wasm: GmWasm, catalog: ReadonlyMap<string, readonly [SpecSource, ...SpecSource[]]>): Engine {
  const specs = new Map<SpecSource, Spec>();
  const cache = new Map<string, WasmLoadedGame>();

  function specOf(source: SpecSource): Spec {
    let spec = specs.get(source);
    if (!spec) {
      const json =
        "diff" in source ? wasm.applyDiff(JSON.stringify(source.base), JSON.stringify(source.diff)) : JSON.stringify(source);
      spec = { json, info: infoOf(JSON.parse(json) as SpecJson) };
      specs.set(source, spec);
    }
    return spec;
  }

  function versions(gameId: string): Spec[] {
    const sources = catalog.get(gameId);
    if (!sources) throw new V1Error(422, "unknown_game", "Không có game này.");
    const list = sources.map(specOf);
    if (!list[0]!.info.supported) {
      throw new V1Error(422, "game_not_supported", "Game này chưa được API hỗ trợ.");
    }
    return list;
  }

  function compile(gameId: string, version: number, spec: Spec, variant: string): WasmLoadedGame {
    const key = `${gameId}\u0000${version}\u0000${variant}`;
    let game = cache.get(key);
    if (!game) {
      game = new WasmLoadedGame(wasm, gameId, spec.json, variant, wasm.fromSpec(spec.json, variant));
      if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
      cache.set(key, game);
    }
    return game;
  }

  return {
    games: () => [...catalog.values()].map(([current]) => specOf(current).info),

    load(gameId, variant, specHash) {
      const text = variantJson(variant);
      let compiled = false;
      let failure: unknown;
      for (const [i, spec] of versions(gameId).entries()) {
        try {
          const game = compile(gameId, i, spec, text);
          if (specHash === undefined || game.specHash.startsWith(specHash)) return game;
          compiled = true;
        } catch (e) {
          failure ??= e;
        }
      }
      if (compiled) throw new V1Error(422, "spec_hash_mismatch", "Luật của ván này không còn trên máy chủ.");
      throw new V1Error(422, "bad_variant", `Biến thể không hợp lệ: ${failure instanceof Error ? failure.message : String(failure)}`);
    },

    players(gameId, requested) {
      const { min_players: min, max_players: max } = versions(gameId)[0]!.info;
      if (requested !== undefined && (requested < min || requested > max)) {
        throw new V1Error(422, "bad_players", `Số người phải từ ${min} tới ${max}.`);
      }
      return requested ?? min;
    },

    readHeader(transcript) {
      const out = JSON.parse(wasm.notationHeader(transcript)) as
        | { ok: true; header: { game: string; preset?: string; params?: Record<string, number>; players: number; hash?: string; moves?: number } }
        | Failure;
      if (!out.ok) throw badTranscript(out);
      const { game, preset, params, players, hash, moves } = out.header;
      return { gameId: game, variant: { preset, params }, players, specHash: hash, moves: moves ?? null };
    },
  };
}

function infoOf(spec: SpecJson): GameInfo {
  const random = (spec.chance?.length ?? 0) > 0;
  return {
    id: spec.id,
    name: spec.name,
    description: spec.description,
    min_players: spec.players.min,
    max_players: spec.players.max,
    supported: !random,
    ...(random ? { unsupported_reason: "randomness" as const } : {}),
    params: (spec.parameters ?? []).map(({ name, description, default: value, min, max }) => ({ name, description, default: value, min, max })),
    presets: Object.entries(spec.presets ?? {}).map(([name, p]) => ({ name, description: p.description, params: p.params ?? {} })),
  };
}

/** Khoá params sắp xếp để làm khoá cache ổn định. */
function variantJson({ preset, params = {} }: Variant): string {
  const sorted = Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify({ preset, ...(sorted.length > 0 ? { params: Object.fromEntries(sorted) } : {}) });
}

function badTranscript({ code, message }: Failure): V1Error {
  if (code === "spec_hash_mismatch") return new V1Error(422, code, "Luật của ván này không còn trên máy chủ.");
  if (code === "bad_variant") return new V1Error(422, code, `Biến thể không hợp lệ: ${message}`);
  return new V1Error(422, "bad_transcript", `Không đọc được transcript: ${message}`);
}

class WasmLoadedGame implements LoadedGame {
  readonly specHash: string;
  private readonly headers = new Map<number, string>();

  constructor(
    private readonly wasm: GmWasm,
    readonly id: string,
    private readonly spec: string,
    private readonly variant: string,
    private readonly game: WasmGame,
  ) {
    this.specHash = game.specHash();
  }

  start(players: number): string {
    return this.game.newGame(SEED, players);
  }

  view(state: string): StateView {
    const s = JSON.parse(state) as {
      board: { cells: unknown[] };
      vars: unknown;
      current_player: number | null;
      terminal: boolean;
      winner?: number | null;
      returns?: number[] | null;
    };
    return {
      cells: s.board.cells.length,
      toMove: s.current_player,
      terminal: s.terminal,
      winner: s.terminal ? (s.winner ?? null) : null,
      returns: s.terminal ? (s.returns ?? null) : null,
      board: { board: s.board, vars: s.vars },
    };
  }

  legalMoves(state: string): CodedMove[] {
    return JSON.parse(this.game.codedMoves(state)) as CodedMove[];
  }

  moveFromCode(state: string, code: string): Move | null {
    // Mã không chỉ tới nước hợp lệ nào thì engine trả `bad_token`.
    const out = JSON.parse(this.game.moveFromCode(state, code)) as { ok: true; coded: CodedMove } | Failure;
    return out.ok ? out.coded.move : null;
  }

  apply(state: string, move: Move): string {
    return this.game.apply(state, JSON.stringify(move));
  }

  search(state: string, bot: string): { best: Move; moves: { move: Move; visits: number; value: number }[] } {
    const out = JSON.parse(this.game.botSearch(state, bot, SEED)) as { move: Move; moves: { move: Move; visits: number; value: number }[] };
    return { best: out.move, moves: out.moves };
  }

  decode(transcript: string): Move[] {
    const out = JSON.parse(this.wasm.notationDecode(this.spec, transcript)) as { ok: true; moves: Move[] } | Failure;
    if (!out.ok) throw badTranscript(out);
    return out.moves;
  }

  header(players: number): string {
    let header = this.headers.get(players);
    if (header === undefined) {
      header = this.encode(players, [])[0]!.replace(/ M0$/, "");
      this.headers.set(players, header);
    }
    return header;
  }

  movetext(players: number, moves: Move[]): string {
    return this.encode(players, moves).slice(1).join(" ").trim();
  }

  private encode(players: number, moves: Move[]): string[] {
    const out = JSON.parse(
      this.wasm.notationEncodeMoves(this.spec, this.variant, SEED, players, JSON.stringify(moves), "{}"),
    ) as { ok: true; text: string } | Failure;
    if (!out.ok) throw new Error(`notationEncodeMoves: ${out.code}: ${out.message}`);
    return out.text.split("\n");
  }
}
