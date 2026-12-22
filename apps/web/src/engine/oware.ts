/**
 * Hiển thị Oware (`games/oware`) từ State của engine. Mảng `board` 12 hố theo vòng rải (ghế 0: 0–5, ghế 1: 6–11), hạt
 * ăn được nằm riêng ở biến `score` (ADR 0012). File này xếp lại theo khuôn của Kalah (hố, "kho" ở hai đầu) để dùng chung
 * bàn `KalahBoard`; rải tới đâu, ăn hố nào, khi nào phải nuôi đối thủ đều do engine quyết định.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import { ownerOf, pitIndex, type KalahView } from './kalah';
import type { Snapshot } from './WasmEngine';

export const OWARE_PITS = 6;

const seedsOf = (snap: Snapshot) => snap.vars.arrays?.['board'] ?? new Array<number>(OWARE_PITS * 2).fill(0);

/** Cùng khuôn với `kalahView`: mỗi ghế 6 hố rồi tới ô hạt ăn được. */
export function owareView(snap: Snapshot): KalahView {
  const b = seedsOf(snap);
  const score = snap.vars.per_player['score'];
  const stores: [number, number] = [score?.[0] ?? 0, score?.[1] ?? 0];
  const pos = snap.move_count > 0 ? (snap.vars.global['pos'] ?? -1) : -1;
  return {
    pits: OWARE_PITS,
    board: [...b.slice(0, OWARE_PITS), stores[0], ...b.slice(OWARE_PITS), stores[1]],
    stores,
    last: pos < 0 ? -1 : pitIndex(Math.floor(pos / OWARE_PITS), pos % OWARE_PITS, OWARE_PITS),
  };
}

/** Các hố (chỉ số theo `owareView`) vừa bị ăn ở nước cuối: từ hố hạt cuối ngược lại, bên đối thủ của `mover`. */
export function owareCaptured(snap: Snapshot, mover: number): number[] {
  if ((snap.vars.global['gain'] ?? 0) <= 0) return [];
  const v = owareView(snap);
  const out: number[] = [];
  for (let i = v.last; i >= 0 && ownerOf(i, v.pits).seat !== mover && ownerOf(i, v.pits).pit >= 0 && v.board[i] === 0; i--) out.push(i);
  return out;
}

/** Bên đối thủ của người tới lượt đã hết hạt: phải chọn nước đưa hạt sang. */
export function mustFeed(snap: Snapshot): boolean {
  const seat = snap.current_player;
  if (snap.terminal || seat === null) return false;
  const from = (1 - seat) * OWARE_PITS;
  return seedsOf(snap).slice(from, from + OWARE_PITS).every((n) => n === 0);
}

/** Câu mô tả một nước (không chủ ngữ): "rải hố 3 (4 hạt), ăn 5 hạt". */
export function describeOwareMove(before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const seat = before.current_player === 1 ? 1 : 0;
  const pit = Number(move.args['pit']);
  const word = (n: number) => (en ? `${n} ${n === 1 ? 'seed' : 'seeds'}` : `${n} hạt`);
  const seeds = seedsOf(before)[seat * OWARE_PITS + pit] ?? 0;
  const gain = after.vars.global['gain'] ?? 0;
  const parts = [en ? `sowed pit ${pit + 1} (${word(seeds)})` : `rải hố ${pit + 1} (${word(seeds)})`];
  if (gain > 0) parts.push(en ? `captured ${word(gain)}` : `ăn ${word(gain)}`);
  const total = (s: Snapshot) => owareView(s).stores.reduce((a, b) => a + b, 0);
  if (after.terminal && total(after) - total(before) > gain) {
    parts.push(en ? 'each side takes the seeds left on its own side' : 'mỗi bên nhận hạt còn lại phía mình');
  }
  return parts.join(', ');
}
