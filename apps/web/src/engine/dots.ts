/**
 * Hiển thị Nối điểm tạo ô (`games/dots-and-boxes`) từ State của engine. Mảng `edges` dài
 * `(rows+1)·cols + rows·(cols+1)`: cạnh ngang (hàng r, cột c) là `r·cols + c`, cạnh dọc (hàng r, cột c) là
 * `(rows+1)·cols + r·(cols+1) + c`; giá trị 0 = chưa nối, `ghế + 1` = người nối. Mảng `boxes` dài `rows·cols`:
 * 0 = chưa ai giành, `ghế + 1` = chủ ô (ADR 0008). File này chỉ đổi toạ độ ↔ chỉ số cạnh; cạnh nào còn nối được,
 * ô nào khép, ai đi tiếp đều do engine quyết định.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import type { Snapshot } from './WasmEngine';

export interface Edge {
  index: number;
  orient: 'h' | 'v';
  /** Cạnh ngang: hàng điểm r (0..rows), cột ô c (0..cols-1). Cạnh dọc: hàng ô r (0..rows-1), cột điểm c (0..cols). */
  r: number;
  c: number;
}

export function horizontalCount(rows: number, cols: number): number {
  return (rows + 1) * cols;
}

export function edgeCount(rows: number, cols: number): number {
  return (rows + 1) * cols + rows * (cols + 1);
}

export function hEdge(r: number, c: number, cols: number): number {
  return r * cols + c;
}

export function vEdge(r: number, c: number, rows: number, cols: number): number {
  return horizontalCount(rows, cols) + r * (cols + 1) + c;
}

/** Toạ độ của cạnh số `index`. */
export function edgeAt(index: number, rows: number, cols: number): Edge {
  const h = horizontalCount(rows, cols);
  if (index < h) return { index, orient: 'h', r: Math.floor(index / cols), c: index % cols };
  const k = index - h;
  return { index, orient: 'v', r: Math.floor(k / (cols + 1)), c: k % (cols + 1) };
}

/** Bốn cạnh của ô `b` (trên, dưới, trái, phải). */
export function boxEdges(b: number, rows: number, cols: number): [number, number, number, number] {
  const r = Math.floor(b / cols);
  const c = b % cols;
  return [hEdge(r, c, cols), hEdge(r + 1, c, cols), vEdge(r, c, rows, cols), vEdge(r, c + 1, rows, cols)];
}

export interface DotsView {
  rows: number;
  cols: number;
  edges: readonly number[];
  boxes: readonly number[];
  score: [number, number];
}

export function dotsView(snap: Snapshot, rows: number, cols: number): DotsView {
  const arr = snap.vars.arrays ?? {};
  const score = snap.vars.per_player['score'];
  return {
    rows,
    cols,
    edges: arr['edges'] ?? new Array<number>(edgeCount(rows, cols)).fill(0),
    boxes: arr['boxes'] ?? new Array<number>(rows * cols).fill(0),
    score: [score?.[0] ?? 0, score?.[1] ?? 0],
  };
}

/** Cạnh nối được (chỉ số) → nước `draw` hợp lệ. */
export function dotsTargets(legal: readonly Move[]): Map<number, Move> {
  const out = new Map<number, Move>();
  for (const m of legal) {
    if (m.action !== 'draw') continue;
    const e = Number(m.args['edge']);
    if (Number.isInteger(e) && e >= 0) out.set(e, m);
  }
  return out;
}

/** Ô vừa có chủ giữa hai State. */
export function newBoxes(before: readonly number[], after: readonly number[]): number[] {
  return after.flatMap((v, i) => (v > 0 && (before[i] ?? 0) === 0 ? [i] : []));
}

/** "cạnh ngang ở hàng điểm 1, giữa cột 2 và 3" — vị trí cạnh theo hai điểm đầu mút, đếm từ 1. */
export function edgeText(e: Edge, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  if (e.orient === 'h') {
    return en
      ? `horizontal line on dot row ${e.r + 1}, between columns ${e.c + 1} and ${e.c + 2}`
      : `cạnh ngang ở hàng điểm ${e.r + 1}, giữa cột ${e.c + 1} và ${e.c + 2}`;
  }
  return en
    ? `vertical line on dot column ${e.c + 1}, between rows ${e.r + 1} and ${e.r + 2}`
    : `cạnh dọc ở cột điểm ${e.c + 1}, giữa hàng ${e.r + 1} và ${e.r + 2}`;
}

/** Câu mô tả một nước (không chủ ngữ): "nối cạnh ngang ở hàng điểm 1, giữa cột 2 và 3, khép 1 ô". */
export function describeDotsMove(before: Snapshot, move: Move, after: Snapshot, rows: number, cols: number, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const e = edgeAt(Number(move.args['edge']), rows, cols);
  const closed = newBoxes(dotsView(before, rows, cols).boxes, dotsView(after, rows, cols).boxes).length;
  let text = en ? `drew the ${edgeText(e, locale)}` : `nối ${edgeText(e, locale)}`;
  if (closed > 0) text += en ? `, closed ${closed} ${closed === 1 ? 'box' : 'boxes'}` : `, khép ${closed} ô`;
  return text;
}
