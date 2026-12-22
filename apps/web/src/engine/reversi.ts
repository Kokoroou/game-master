/**
 * Hiển thị Cờ lật (`games/reversi`) từ State của engine: lưới vuông cạnh `2·half`, ô = hàng × số cột + cột. Ô nào đặt
 * được, quân nào bị lật và khi nào phải bỏ lượt đều do engine quyết định (ADR 0009); file này chỉ đọc và so State.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import { cellText } from './mnk';
import type { Snapshot } from './WasmEngine';

export interface ReversiView {
  size: number;
  /** Chủ của từng ô: ghế, hoặc -1 nếu trống. */
  owners: readonly number[];
  /** Số quân trên bàn của từng ghế. */
  count: [number, number];
}

export function reversiView(snap: Snapshot): ReversiView {
  const owners = snap.board.cells.map((c) => c?.owner ?? -1);
  const count = (seat: number) => owners.filter((o) => o === seat).length;
  return { size: snap.board.cols, owners, count: [count(0), count(1)] };
}

export interface ReversiTargets {
  place: Map<number, Move>;
  /** Nước bỏ lượt, chỉ có khi engine không cho đặt ở đâu. */
  pass: Move | null;
}

export function reversiTargets(legal: readonly Move[]): ReversiTargets {
  const place = new Map<number, Move>();
  let pass: Move | null = null;
  for (const m of legal) {
    if (m.action === 'place') place.set(Number(m.args['cell']), m);
    else if (m.action === 'pass') pass = m;
  }
  return { place, pass };
}

/** Các ô đổi chủ giữa hai State (quân bị lật). */
export function flippedCells(before: Snapshot, after: Snapshot): number[] {
  const a = after.board.cells;
  return before.board.cells.flatMap((c, i) => (c && a[i] && a[i]!.owner !== c.owner ? [i] : []));
}

/** Khoảng cách (số ô, tính cả đường chéo) giữa hai ô, để lật lan dần từ quân vừa đặt. */
export function gridDistance(a: number, b: number, cols: number): number {
  return Math.max(Math.abs(Math.floor(a / cols) - Math.floor(b / cols)), Math.abs((a % cols) - (b % cols)));
}

/** Câu mô tả một nước (không chủ ngữ): "đặt quân ở hàng 3, cột 4, lật 1 quân". */
export function describeReversiMove(before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  if (move.action === 'pass') return en ? 'had no legal move and passed' : 'không có ô nào đặt được nên bỏ lượt';
  const where = cellText(Number(move.args['cell']), before.board.cols, locale);
  const n = flippedCells(before, after).length;
  return en ? `placed at ${where}, flipping ${n} ${n === 1 ? 'disc' : 'discs'}` : `đặt quân ở ${where}, lật ${n} quân`;
}
