/**
 * Hiển thị Ô ăn quan (`games/o-an-quan`) từ State của engine. Mảng `cells` 12 ô theo vòng: ô 0 và 6 là ô quan,
 * ô 1–5 của ghế 0, ô 7–11 của ghế 1; mảng `quan` đánh dấu quan còn trên bàn (ADR 0008). Nước đi
 * `sow {cell, dir}`: `cell` 0..4 là ô dân phía người đi theo chiều tăng chỉ số, `dir` = 1 (tăng chỉ số) hoặc −1.
 *
 * Trên bàn vẽ, ghế 0 ngồi dưới: hàng dưới là ô 1→5 từ trái sang phải, ô quan 6 ở đầu phải, hàng trên là ô 7→11 từ
 * phải sang trái, ô quan 0 ở đầu trái. Vì vậy `dir = 1` là ngược chiều kim đồng hồ: hàng dưới rải sang phải, hàng
 * trên rải sang trái. Ô nào bốc được, hướng nào đi được, ăn được gì đều do engine quyết định.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import type { Snapshot } from './WasmEngine';

export const CELLS = 12;
export const QUAN_CELLS = [0, 6] as const;

export interface OAnQuanView {
  /** Số dân trong từng ô. */
  cells: readonly number[];
  /** `quan[i] = 1` nếu ô quan `i` còn quan. */
  quan: readonly number[];
  /** Dân đã ăn (sau khi trừ phần đã đem ra rải lại). */
  dan: [number, number];
  /** Số quan đã ăn. */
  quanWon: [number, number];
  /** Số dân đang nợ đối thủ (vay để rải lại). */
  debt: [number, number];
  /** Điểm cuối ván do engine tính (0 khi ván chưa xong). */
  score: [number, number];
  /** Số lượt đã đi. */
  turns: number;
}

const pair = (a: readonly number[] | undefined): [number, number] => [a?.[0] ?? 0, a?.[1] ?? 0];

export function oAnQuanView(snap: Snapshot): OAnQuanView {
  const arr = snap.vars.arrays ?? {};
  const pp = snap.vars.per_player;
  return {
    cells: arr['cells'] ?? new Array<number>(CELLS).fill(0),
    quan: arr['quan'] ?? new Array<number>(CELLS).fill(0),
    dan: pair(pp['dan']),
    quanWon: pair(pp['quan_won']),
    debt: pair(pp['debt']),
    score: pair(pp['score']),
    turns: snap.vars.global['turns'] ?? 0,
  };
}

export function isQuanCell(index: number): boolean {
  return index === 0 || index === 6;
}

/** Chỉ số trong `cells` của ô dân thứ `k` (0..4) của ghế `seat`. */
export function cellIndex(seat: number, k: number): number {
  return 1 + 6 * seat + k;
}

/** Ghế sở hữu ô dân `index` và thứ tự của ô (0..4) bên phía đó; ô quan trả `null`. */
export function cellOwner(index: number): { seat: number; k: number } | null {
  if (isQuanCell(index) || index < 0 || index >= CELLS) return null;
  return index < 6 ? { seat: 0, k: index - 1 } : { seat: 1, k: index - 7 };
}

/** Hướng trên màn hình của `dir` khi rải từ một ô của ghế `seat` (ghế 0 ngồi dưới). */
export function screenSide(seat: number, dir: number): 'left' | 'right' {
  return (seat === 0) === (dir > 0) ? 'right' : 'left';
}

export interface SowChoice {
  dir: 1 | -1;
  side: 'left' | 'right';
  move: Move;
}

/** Ô bấm được (chỉ số trong `cells`) → các hướng rải hợp lệ, lấy từ nước hợp lệ của engine; hướng trái trước. */
export function oAnQuanTargets(legal: readonly Move[], seat: number): Map<number, SowChoice[]> {
  const out = new Map<number, SowChoice[]>();
  for (const m of legal) {
    if (m.action !== 'sow') continue;
    const k = Number(m.args['cell']);
    const dir = Number(m.args['dir']);
    if (!Number.isInteger(k) || k < 0 || k > 4 || (dir !== 1 && dir !== -1)) continue;
    const idx = cellIndex(seat, k);
    const list = out.get(idx) ?? [];
    list.push({ dir, side: screenSide(seat, dir), move: m });
    list.sort((a, b) => (a.side === b.side ? 0 : a.side === 'left' ? -1 : 1));
    out.set(idx, list);
  }
  return out;
}

/** Ô vừa nhận thêm dân ở nước cuối, kèm khoảng cách theo hướng rải từ ô xuất phát (cho hoạt ảnh). */
export function sownCells(before: readonly number[], after: readonly number[], origin: number, dir: number): Map<number, number> {
  const out = new Map<number, number>();
  if (before.length !== CELLS || after.length !== CELLS || origin < 0) return out;
  for (let i = 0; i < CELLS; i++) if ((after[i] ?? 0) > (before[i] ?? 0)) out.set(i, (((i - origin) * dir) % CELLS + CELLS) % CELLS);
  return out;
}

export interface SowOutcome {
  /** Dân và quan người vừa đi ăn được trong nước này. */
  dan: number;
  quan: number;
  /** Người đi tiếp phải rải lại: số dân đặt ra và số dân phải vay. */
  refill: number;
  borrow: number;
}

/**
 * Kết quả của một nước, suy từ chênh lệch State (engine đã tính xong): dân người đi ăn được = dân tăng + dân cho
 * người kia vay (vay lấy từ dân đã ăn của người cho vay); rải lại = dân người kia bỏ ra + dân vay. Chỉ dùng khi ván
 * chưa kết thúc (cuối ván engine dồn dân và trả nợ nên chênh lệch không còn là quân ăn được).
 */
export function sowOutcome(before: Snapshot, after: Snapshot): SowOutcome {
  const seat: 0 | 1 = before.current_player === 1 ? 1 : 0;
  const other: 0 | 1 = seat === 1 ? 0 : 1;
  const b = oAnQuanView(before);
  const a = oAnQuanView(after);
  const next = after.current_player;
  const borrow = next === other ? Math.max(0, a.debt[other] - b.debt[other]) : 0;
  const refill = next === other ? Math.max(0, borrow - (a.dan[other] - b.dan[other])) : 0;
  return { dan: a.dan[seat] - b.dan[seat] + borrow, quan: a.quanWon[seat] - b.quanWon[seat], refill, borrow };
}

/** "trái"/"phải" (en: "left"/"right"). */
export function sideText(side: 'left' | 'right', locale: Locale = 'vi'): string {
  if (locale === 'en') return side;
  return side === 'left' ? 'trái' : 'phải';
}

/**
 * Câu mô tả một nước (không chủ ngữ), ví dụ "bốc ô 3 rải sang phải, ăn 6 dân và 1 quan; người kia hết dân, rải
 * lại 5 dân (vay 2)".
 */
export function describeOAnQuanMove(before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const seat = before.current_player ?? 0;
  const k = Number(move.args['cell']);
  const side = screenSide(seat, Number(move.args['dir']));
  let text = en ? `took square ${k + 1} and sowed to the ${side}` : `bốc ô ${k + 1} rải sang ${sideText(side, locale)}`;
  if (after.terminal) return text + (en ? ', the game ends' : ', ván kết thúc');
  const o = sowOutcome(before, after);
  const got: string[] = [];
  if (o.dan > 0) got.push(en ? `${o.dan} ${o.dan === 1 ? 'villager' : 'villagers'}` : `${o.dan} dân`);
  if (o.quan > 0) got.push(en ? `${o.quan} ${o.quan === 1 ? 'mandarin' : 'mandarins'}` : `${o.quan} quan`);
  if (got.length) text += en ? `, captured ${got.join(' and ')}` : `, ăn ${got.join(' và ')}`;
  if (o.refill > 0) {
    const borrow = o.borrow > 0 ? (en ? ` (borrowing ${o.borrow})` : ` (vay ${o.borrow})`) : '';
    text += en ? `; the other side was empty, ${o.refill} placed back${borrow}` : `; bên kia hết dân, rải lại ${o.refill} dân${borrow}`;
  }
  return text;
}
