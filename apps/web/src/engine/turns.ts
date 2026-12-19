/** Gom nước đi thành lượt và viết câu mô tả cho danh sách nước và thông báo `aria-live`. */
import type { SeatKind } from './bots';
import type { GameState } from './EngineClient';
import { capitalize, colorName, describeLudoMove, joinTurnParts } from './ludo';
import { cellText, MARK } from './mnk';
import type { GameId } from './specs';
import { snapshotOf } from './WasmEngine';

export interface Turn {
  seat: number;
  /** Lượt gồm các nước làm `states[start]` thành `states[end]`. */
  start: number;
  end: number;
  /** Câu không chủ ngữ, ví dụ "gieo được 6, ra ngựa số 1". */
  text: string;
}

export function symbolOf(gameId: GameId, seat: number): string {
  return gameId === 'mnk' ? (MARK[seat] ?? '?') : colorName(seat);
}

/** "Bạn (X)", "Bot (O)", "Người chơi đỏ", "Bot xanh lá"… (viết thường chữ đầu nếu là "bot"/"người"). */
export function whoName(gameId: GameId, seat: number, seats: readonly SeatKind[]): string {
  const humans = seats.filter((k) => k === 'human').length;
  const sym = symbolOf(gameId, seat);
  if (seats[seat] === 'human') return humans === 1 ? `bạn (${sym})` : `người chơi ${sym}`;
  return gameId === 'mnk' ? `bot (${sym})` : `bot ${sym}`;
}

function describe(gameId: GameId, states: readonly GameState[], i: number): string {
  const before = snapshotOf(states[i - 1]!);
  const after = snapshotOf(states[i]!);
  const move = states[i]!.moves[i - 1]!;
  if (gameId === 'mnk') return `đặt quân ở ${cellText(Number(move.args['cell']), before.board.cols)}`;
  return describeLudoMove(before, move, after);
}

function seatBefore(states: readonly GameState[], i: number): number {
  return Math.max(0, snapshotOf(states[i - 1]!).current_player ?? 0);
}

/**
 * Lượt của cả ván. Tăng dần: truyền `prev` (lượt đã tính cho tiền tố của `states`) để chỉ tính lại lượt cuối.
 */
export function buildTurns(gameId: GameId, states: readonly GameState[], prev: readonly Turn[] = []): Turn[] {
  const keep = prev.filter((t) => t.end < states.length).slice(0, -1);
  let i = keep.length ? keep[keep.length - 1]!.end + 1 : 1;
  const out = keep.slice();
  while (i < states.length) {
    const seat = seatBefore(states, i);
    const start = i - 1;
    const parts = [];
    while (i < states.length && seatBefore(states, i) === seat) {
      parts.push({ move: states[i]!.moves[i - 1]!, text: describe(gameId, states, i) });
      i++;
    }
    out.push({ seat, start, end: i - 1, text: joinTurnParts(parts) });
  }
  return out;
}

export function turnSentence(gameId: GameId, turn: Turn, seats: readonly SeatKind[]): string {
  return `${capitalize(whoName(gameId, turn.seat, seats))} ${turn.text}.`;
}
