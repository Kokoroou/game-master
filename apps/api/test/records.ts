import { loadGame, type Variant } from "../src/engine/specs";
import type { WasmGame } from "../src/engine/wasm";

export interface Move {
  action: string;
  args: Record<string, number>;
}

export interface ApiRecord {
  gameId: string;
  specHash: string;
  seed: string;
  players: number;
  moves: Move[];
  result: { winner: number | null; returns: number[] };
  preset?: string;
  params?: Record<string, number>;
  seats?: { userId: string | null; botLevel: number | null }[];
}

/** Tic-tac-toe: X đi 0,1,2 thắng hàng trên; O đi 3,4. */
export function tictactoeRecord(extra: Partial<ApiRecord> = {}): ApiRecord {
  const game = loadGame("mnk", { preset: "tictactoe" });
  return {
    gameId: "mnk",
    preset: "tictactoe",
    specHash: game.specHash(),
    seed: "1",
    players: 2,
    moves: [0, 3, 1, 4, 2].map((cell) => ({ action: "place", args: { cell } })),
    result: { winner: 0, returns: [1, -1] },
    ...extra,
  };
}

/** xorshift32: chọn nước tất định cho test, không phụ thuộc Math.random. */
function picker(seed: number) {
  let x = seed >>> 0 || 1;
  return (n: number) => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x % n;
  };
}

/** Chơi ngẫu nhiên tới hết ván bằng engine; nút may rủi giải bằng `sampleChance` (theo seed của ván). */
export function randomRecord(gameId: string, variant: Variant, players: number, seed: bigint, pickSeed = 7): ApiRecord {
  return playRandom(loadGame(gameId, variant), gameId, variant, players, seed, pickSeed);
}

export function playRandom(game: WasmGame, gameId: string, variant: Variant, players: number, seed: bigint, pickSeed = 7): ApiRecord {
  const pick = picker(pickSeed);
  let state = game.newGame(seed, players);
  const moves: Move[] = [];
  while (!game.isTerminal(state)) {
    const chance = game.sampleChance(state);
    const mv = chance ?? (() => {
      const legal = JSON.parse(game.legalMoves(state)) as Move[];
      return JSON.stringify(legal[pick(legal.length)]);
    })();
    moves.push(JSON.parse(mv) as Move);
    state = game.apply(state, mv);
  }
  const s = JSON.parse(state) as { winner: number | null; returns: number[] };
  return {
    gameId,
    ...(variant.preset ? { preset: variant.preset } : {}),
    ...(variant.params ? { params: variant.params } : {}),
    specHash: game.specHash(),
    seed: seed.toString(),
    players,
    moves,
    result: { winner: s.winner, returns: s.returns },
  };
}
