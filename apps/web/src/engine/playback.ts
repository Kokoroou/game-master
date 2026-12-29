/**
 * Đổi các thế trung gian engine trả về (`WasmEngine.trace`) thành từng bước rải hạt, từng ô đi của quân, để phát lại. Không có logic luật:
 * chỉ so hai thế liền nhau xem ô nào đổi.
 */
import type { Snapshot } from './WasmEngine';
import type { GameId } from './specs';

const SOWING: readonly GameId[] = ['kalah', 'oware', 'congkak', 'o-an-quan'];
/** Mảng theo ô của các game rải hạt (`quan` chỉ có ở Ô ăn quan, cùng chỉ số ô với `cells`). */
const ARRAYS = ['board', 'cells', 'quan'];
const TAKEN = ['dan', 'quan_won', 'score'];

/** Game đua: quân đi từng ô theo đường. */
const RACING: readonly GameId[] = ['ludo', 'snakes-and-ladders', 'royal-game-of-ur', 'game-of-the-goose'];
/** Tổng xúc xắc lớn nhất; đi xa hơn (thang, ô đặc biệt) thì nhảy thẳng. */
const MAX_WALK = 12;

/** Game được phát lại nước đi từng bước. */
export function isStepped(gameId: GameId): boolean {
  return SOWING.includes(gameId) || RACING.includes(gameId);
}

export interface SowStep {
  /** Thế để vẽ ở bước này (giữ lượt của người đang đi). */
  snap: Snapshot;
  /** Ô (hố) vừa đổi; -1 với quân đi trên đường. */
  cell: number;
  /** `pickup`: bốc cả ô lên; `drop`: rải thêm vào ô; `capture`: ăn quân; `hop`: quân sang ô. */
  kind: 'pickup' | 'drop' | 'capture' | 'hop';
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

/**
 * Quân đi trên đường: nước đi đầu tiên của người đang đi qua lần lượt từng ô; thang, rắn, ô nhảy và quân bị đá về
 * thì chuyển thẳng.
 */
function raceSteps(before: Snapshot, frames: readonly Snapshot[]): SowStep[] {
  const out: SowStep[] = [];
  let prev = before;
  let walked = false;
  const push = (frame: Snapshot) =>
    out.push({ snap: { ...frame, current_player: before.current_player, terminal: false, winner: null, returns: null }, cell: -1, kind: 'hop', hand: 0 });
  for (const frame of frames) {
    const i = (frame.pieces ?? []).findIndex((p, k) => p.progress !== prev.pieces?.[k]?.progress);
    if (i >= 0) {
      const piece = frame.pieces![i]!;
      const from = prev.pieces![i]!.progress;
      const distance = piece.progress - from;
      if (!walked && piece.owner === before.current_player && distance > 0 && distance <= MAX_WALK) {
        walked = true;
        for (let at = from + 1; at < piece.progress; at++) {
          push({ ...frame, pieces: frame.pieces!.map((p, k) => (k === i ? { ...p, progress: at, cell: null, finished: false } : p)) });
        }
      }
      push(frame);
    }
    prev = frame;
  }
  return out;
}

/** Các bước phát lại của một nước. */
export function playSteps(gameId: GameId, before: Snapshot, frames: readonly Snapshot[]): SowStep[] {
  return RACING.includes(gameId) ? raceSteps(before, frames) : sowSteps(before, frames);
}
