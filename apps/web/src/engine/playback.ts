/**
 * Đổi các thế trung gian engine trả về (`WasmEngine.trace`) thành từng bước rải hạt để phát lại. Không có logic luật:
 * chỉ so hai thế liền nhau xem ô nào đổi.
 */
import type { Snapshot } from './WasmEngine';
import type { GameId } from './specs';

const SOWING: readonly GameId[] = ['kalah', 'oware', 'congkak', 'o-an-quan'];
/** Mảng theo ô của các game rải hạt (`quan` chỉ có ở Ô ăn quan, cùng chỉ số ô với `cells`). */
const ARRAYS = ['board', 'cells', 'quan'];
const TAKEN = ['dan', 'quan_won', 'score'];

/** Game được phát lại nước đi từng bước. */
export function isStepped(gameId: GameId): boolean {
  return SOWING.includes(gameId);
}

export interface SowStep {
  /** Thế để vẽ ở bước này (giữ lượt của người đang đi). */
  snap: Snapshot;
  /** Ô vừa đổi. */
  cell: number;
  /** `pickup`: bốc cả ô lên; `drop`: rải thêm vào ô; `capture`: ăn quân. */
  kind: 'pickup' | 'drop' | 'capture';
  /** Số hạt còn cầm trên tay sau bước này. */
  hand: number;
}

function changes(a: Snapshot, b: Snapshot): { cell: number; delta: number }[] {
  const out: { cell: number; delta: number }[] = [];
  for (const name of ARRAYS) {
    const x = a.vars.arrays?.[name] ?? [];
    (b.vars.arrays?.[name] ?? []).forEach((v, cell) => {
      if (v !== x[cell]) out.push({ cell, delta: v - (x[cell] ?? 0) });
    });
  }
  return out;
}

const takenSum = (s: Snapshot) => TAKEN.reduce((sum, k) => sum + (s.vars.per_player[k] ?? []).reduce((a, b) => a + b, 0), 0);

export function sowSteps(before: Snapshot, frames: readonly Snapshot[]): SowStep[] {
  const out: SowStep[] = [];
  let prev = before;
  let hand = 0;
  frames.forEach((frame, i) => {
    const [change] = changes(prev, frame);
    const gained = takenSum(frame) > takenSum(prev);
    prev = frame;
    if (!change) return;
    const { cell, delta } = change;
    let kind: SowStep['kind'];
    if (delta > 0) {
      // Cả đống hạt vào một lúc (kho Kalah) là ăn quân, không phải rải.
      kind = delta === 1 ? 'drop' : 'capture';
      if (delta === 1) hand = Math.max(0, hand - 1);
    } else {
      // Bốc để rải thì bước ngay sau đặt một hạt vào ô khác.
      const next = frames[i + 1] ? changes(frame, frames[i + 1]!)[0] : undefined;
      kind = !gained && next?.delta === 1 && next.cell !== cell ? 'pickup' : 'capture';
      hand = kind === 'pickup' ? -delta : 0;
    }
    const step: SowStep = { snap: { ...frame, current_player: before.current_player, terminal: false, winner: null, returns: null }, cell, kind, hand };
    const last = out[out.length - 1];
    // Ăn ô quan đổi cả dân lẫn quan của cùng một ô: gộp thành một bước.
    if (kind === 'capture' && last?.kind === 'capture' && last.cell === cell) out[out.length - 1] = step;
    else out.push(step);
  });
  return out;
}
