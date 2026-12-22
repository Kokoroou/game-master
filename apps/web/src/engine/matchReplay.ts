/**
 * Dựng lại các State của một ván trực tuyến ở client từ danh sách nước máy chủ trả về (kể cả nước `chance` do máy
 * chủ gieo). Client không biết seed của ván (bí mật tới khi ván xong) và không cần: nước may rủi đã ghi sẵn kết quả,
 * nên `apply` lần lượt cho ra đúng các State như máy chủ. Seed giả (0) chỉ nằm trong State ở client, không dùng để
 * gieo. Dùng để render bàn cờ, lịch sử nước và tính nước hợp lệ hiển thị; máy chủ vẫn là bên quyết định.
 */
import type { GameParams, GameState, Move } from './EngineClient';
import type { WasmEngine } from './WasmEngine';
import { snapshotOf } from './WasmEngine';

export interface ReplayTarget {
  gameId: string;
  params: GameParams;
  players: number;
  moves: readonly Move[];
}

function argsEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => a[k] === b[k]);
}

export function sameMove(a: Move, b: Move): boolean {
  return a.action === b.action && argsEqual(a.args, b.args);
}

function sameParams(a: GameParams, b: GameParams): boolean {
  return argsEqual(a, b);
}

/** `prev` dùng lại được cho `t` không: cùng game/biến thể/số người và nước của `prev` là tiền tố của `t.moves`. */
export function canExtend(prev: readonly GameState[] | null, t: ReplayTarget): prev is readonly GameState[] {
  if (!prev || prev.length === 0) return false;
  const s0 = prev[0]!;
  if (s0.gameId !== t.gameId || s0.players !== t.players || !sameParams(s0.params, t.params)) return false;
  const last = prev[prev.length - 1]!;
  if (last.moves.length > t.moves.length) return false;
  return last.moves.every((m, i) => sameMove(m, t.moves[i]!));
}

/**
 * State sau từng nước: `states[i]` là State sau `i` nước. Có `prev` khớp thì chỉ áp các nước mới.
 * Ném lỗi (của engine) nếu một nước không áp được.
 */
export async function replayMatch(
  engine: Pick<WasmEngine, 'newGame' | 'apply'>,
  t: ReplayTarget,
  prev: readonly GameState[] | null = null,
): Promise<{ states: GameState[]; rebuilt: boolean }> {
  const extend = canExtend(prev, t);
  const states: GameState[] = extend ? prev.slice() : [await engine.newGame(t.gameId, t.params, 0, t.players)];
  for (let i = states.length - 1; i < t.moves.length; i++) {
    states.push(await engine.apply(states[i]!, t.moves[i]!));
  }
  return { states, rebuilt: !extend };
}

/** State dựng ở client có khớp State máy chủ trả về không (lượt hiện tại, kết thúc, số nước). */
export function matchesServer(state: GameState, server: Record<string, unknown>): boolean {
  const snap = snapshotOf(state);
  return (
    snap.current_player === (server['current_player'] ?? null) &&
    snap.terminal === server['terminal'] &&
    (server['move_count'] === undefined || snap.move_count === server['move_count'])
  );
}
