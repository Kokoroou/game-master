/**
 * Hiển thị Cờ đam (`games/draughts`) từ State của engine: bàn 8×8, ô = hàng × 8 + cột, quân chỉ đứng ở ô có hàng + cột
 * lẻ. Nước đi ghi ô xuất phát và hướng (ADR 0009); file này đổi hướng thành ô đích để bấm được trên bàn. Bắt buộc ăn,
 * ăn tiếp, phong vua đều do engine quyết định: giao diện đọc từ nước hợp lệ và biến `chain`.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import { cellText } from './mnk';
import type { Snapshot } from './WasmEngine';

export const DRAUGHTS_SIZE = 8;
/** Độ dời chỉ số ô theo `dir`: 0 xuống phải, 1 xuống trái, 2 lên trái, 3 lên phải. */
const DIR_OFFSET = [9, 7, -9, -7] as const;

export function isDarkSquare(cell: number): boolean {
  return (Math.floor(cell / DRAUGHTS_SIZE) + (cell % DRAUGHTS_SIZE)) % 2 === 1;
}

/** Ô đi, ô đến và ô bị ăn (null nếu không ăn) của một nước. */
export function draughtsPath(move: Move): { from: number; to: number; captured: number | null } {
  const from = Number(move.args['from']);
  const step = DIR_OFFSET[Number(move.args['dir'])] ?? 0;
  return move.action === 'jump' ? { from, to: from + 2 * step, captured: from + step } : { from, to: from + step, captured: null };
}

export interface DraughtsPiece {
  owner: number;
  king: boolean;
}

export interface DraughtsView {
  cells: readonly (DraughtsPiece | null)[];
  men: [number, number];
  kings: [number, number];
  /** Ô của quân đang phải ăn tiếp, hoặc null. */
  chain: number | null;
}

export function draughtsView(snap: Snapshot): DraughtsView {
  const cells = snap.board.cells.map((c) => (c ? { owner: c.owner, king: c.piece === 'king' } : null));
  const count = (seat: number, king: boolean) => cells.filter((c) => c?.owner === seat && c.king === king).length;
  const chain = snap.vars.global['chain'] ?? -1;
  return {
    cells,
    men: [count(0, false), count(1, false)],
    kings: [count(0, true), count(1, true)],
    chain: snap.phase === 'chain' && chain >= 0 ? chain : null,
  };
}

export interface DraughtsTargets {
  /** Ô đang đứng → (ô đến → nước đi). */
  moves: Map<number, Map<number, Move>>;
  /** Mọi nước hợp lệ đều là nước ăn (luật bắt buộc ăn). */
  mustCapture: boolean;
}

export function draughtsTargets(legal: readonly Move[]): DraughtsTargets {
  const moves = new Map<number, Map<number, Move>>();
  for (const m of legal) {
    if (m.action !== 'step' && m.action !== 'jump') continue;
    const { from, to } = draughtsPath(m);
    const dest = moves.get(from) ?? new Map<number, Move>();
    dest.set(to, m);
    moves.set(from, dest);
  }
  return { moves, mustCapture: legal.length > 0 && legal.every((m) => m.action === 'jump') };
}

/** Ô tối kế tiếp theo hướng mũi tên: ngang thì cùng hàng, dọc thì sang hàng bên cạnh, giữ thứ tự ô tối trong hàng. */
export function draughtsStep(cell: number, dr: number, dc: number): number | null {
  const n = DRAUGHTS_SIZE;
  const r = Math.floor(cell / n) + dr;
  const k = Math.floor((cell % n) / 2) + dc;
  if (r < 0 || r >= n || k < 0 || k >= n / 2) return null;
  return r * n + 2 * k + (r % 2 === 0 ? 1 : 0);
}

/** Câu mô tả một nước (không chủ ngữ): "nhảy từ hàng 3, cột 2 tới hàng 5, cột 4, ăn 1 quân, được phong vua". */
export function describeDraughtsMove(before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const { from, to, captured } = draughtsPath(move);
  const a = cellText(from, DRAUGHTS_SIZE, locale);
  const b = cellText(to, DRAUGHTS_SIZE, locale);
  let text: string;
  if (captured !== null) {
    const king = before.board.cells[captured]?.piece === 'king';
    text = en ? `jumped from ${a} to ${b}, capturing a ${king ? 'king' : 'man'}` : `nhảy từ ${a} tới ${b}, ăn 1 ${king ? 'vua' : 'quân'}`;
  } else {
    text = en ? `moved from ${a} to ${b}` : `đi từ ${a} tới ${b}`;
  }
  if (before.board.cells[from]?.piece === 'man' && after.board.cells[to]?.piece === 'king') text += en ? ', crowned a king' : ', được phong vua';
  return text;
}
