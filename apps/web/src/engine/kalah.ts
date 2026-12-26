/**
 * Hiển thị Kalah (`games/kalah`) từ State của engine. Mảng `board` dài `2·pits + 2`: ghế 0 có hố `0..pits-1` và kho
 * `pits`; ghế 1 có hố `pits+1..2·pits` và kho `2·pits+1` (ADR 0008). Nước đi `sow {pit}` với `pit` tính từ hố đầu
 * phía người đi theo chiều rải. File này chỉ đổi chỉ số mảng ↔ nước đi và đọc số hạt; hố nào bốc được, rải tới đâu,
 * có ăn hay đi thêm lượt hay không đều do engine quyết định (nước hợp lệ lấy từ `legalMoves`, kết quả đọc từ State).
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import type { Snapshot } from './WasmEngine';

export interface KalahView {
  /** Số hố mỗi bên. */
  pits: number;
  /** Mảng `board` của engine (hố và kho). */
  board: readonly number[];
  /** Số hạt trong kho của từng ghế. */
  stores: [number, number];
  /** Chỉ số ô hạt cuối rơi vào ở nước gần nhất (`pos` của spec), -1 khi chưa đi. */
  last: number;
}

export function kalahBoard(snap: Snapshot): number[] {
  return snap.vars.arrays?.['board'] ?? [];
}

export function kalahView(snap: Snapshot): KalahView {
  const board = kalahBoard(snap);
  const pits = Math.max(1, (board.length - 2) / 2);
  return { pits, board, stores: [board[pits] ?? 0, board[2 * pits + 1] ?? 0], last: snap.vars.global['pos'] ?? -1 };
}

/** Chỉ số trong `board` của hố thứ `pit` (tính từ 0) của ghế `seat`. */
export function pitIndex(seat: number, pit: number, pits: number): number {
  return seat * (pits + 1) + pit;
}

/** Chỉ số kho của ghế `seat`. */
export function storeIndex(seat: number, pits: number): number {
  return seat * (pits + 1) + pits;
}

/** Ghế sở hữu ô `index` và vị trí trong hàng (`pit` = -1 nếu là kho). */
export function ownerOf(index: number, pits: number): { seat: number; pit: number } {
  const seat = index > pits ? 1 : 0;
  const pit = index - seat * (pits + 1);
  return { seat, pit: pit === pits ? -1 : pit };
}

/** Hố nằm đối diện hố `index` trên bàn (cùng cột khi vẽ), chỉ để tô sáng trên giao diện. */
export function oppositeIndex(index: number, pits: number): number {
  return 2 * pits - index;
}

/** Hố bấm được (chỉ số trong `board`) → nước `sow` hợp lệ của ghế đang đi. */
export function kalahTargets(legal: readonly Move[], seat: number, pits: number): Map<number, Move> {
  const out = new Map<number, Move>();
  for (const m of legal) {
    if (m.action !== 'sow') continue;
    const pit = Number(m.args['pit']);
    if (!Number.isInteger(pit) || pit < 0 || pit >= pits) continue;
    out.set(pitIndex(seat, pit, pits), m);
  }
  return out;
}

/** Ô vừa nhận thêm hạt ở nước cuối, kèm thứ tự (khoảng cách theo chiều rải từ hố xuất phát) để làm hoạt ảnh. */
export function sownOrder(before: readonly number[], after: readonly number[], origin: number): Map<number, number> {
  const n = after.length;
  const out = new Map<number, number>();
  if (n === 0 || before.length !== n || origin < 0) return out;
  for (let i = 0; i < n; i++) if ((after[i] ?? 0) > (before[i] ?? 0)) out.set(i, (i - origin + n) % n);
  return out;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * Câu mô tả một nước (không chủ ngữ), ví dụ "rải hố 3 (4 hạt), hạt cuối vào kho nên đi thêm lượt",
 * "rải hố 5 (2 hạt), ăn hạt ở hố đối diện (kho +6)". Mọi chi tiết đọc từ State trước/sau do engine tính.
 */
export function describeKalahMove(before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const seat: 0 | 1 = before.current_player === 1 ? 1 : 0;
  const b = kalahView(before);
  const a = kalahView(after);
  const pit = Number(move.args['pit']);
  const seeds = b.board[pitIndex(seat, pit, b.pits)] ?? 0;
  const gain = a.stores[seat] - b.stores[seat];
  const parts = [en ? `sowed pit ${pit + 1} (${seeds} ${plural(seeds, 'seed', 'seeds')})` : `rải hố ${pit + 1} (${seeds} hạt)`];
  if (after.terminal) {
    parts.push(en ? 'one side ran out, remaining seeds go to the stores' : 'một bên hết hạt, hạt còn lại dồn về kho');
    return parts.join(', ');
  }
  const last = a.last;
  if (last === storeIndex(seat, b.pits) && after.current_player === seat) {
    parts.push(en ? 'last seed in the store, so another turn' : 'hạt cuối vào kho nên đi thêm lượt');
  } else {
    const o = ownerOf(last, b.pits);
    if (last >= 0 && o.seat === seat && o.pit >= 0 && (a.board[last] ?? 0) === 0) {
      parts.push(en ? `captured the opposite pit (store +${gain})` : `ăn hạt ở hố đối diện (kho +${gain})`);
    } else if (gain > 0) {
      parts.push(en ? `store +${gain}` : `kho +${gain}`);
    }
  }
  return parts.join(', ');
}

/**
 * Congkak dùng cùng cách xếp mảng với Kalah nhưng rải tiếp nhiều chặng (`laps`), ví dụ "rải hố 3 (7 hạt), bốc rải tiếp 4
 * lần, hạt cuối vào hố trống bên mình (kho +9)".
 */
export function describeCongkakMove(before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const seat: 0 | 1 = before.current_player === 1 ? 1 : 0;
  const b = kalahView(before);
  const a = kalahView(after);
  const pit = Number(move.args['pit']);
  const seeds = b.board[pitIndex(seat, pit, b.pits)] ?? 0;
  const gain = a.stores[seat] - b.stores[seat];
  const relays = (after.vars.global['laps'] ?? 1) - 1;
  const parts = [en ? `sowed hole ${pit + 1} (${seeds} ${plural(seeds, 'seed', 'seeds')})` : `rải hố ${pit + 1} (${seeds} hạt)`];
  if (relays > 0) parts.push(en ? `picked up and sowed on ${relays} ${plural(relays, 'time', 'times')}` : `bốc rải tiếp ${relays} lần`);
  const plus = en ? `store +${gain}` : `kho +${gain}`;
  if (after.terminal) {
    parts.push(en ? 'one side ran out, remaining seeds go to the stores' : 'một bên hết hạt, hạt còn lại dồn về kho');
  } else if (a.last === storeIndex(seat, b.pits)) {
    parts.push(en ? `last seed in the store, so another turn (${plus})` : `hạt cuối vào kho nên đi thêm lượt (${plus})`);
  } else if (ownerOf(a.last, b.pits).seat === seat) {
    parts.push(en ? `last seed in an empty hole of their own (${plus})` : `hạt cuối vào hố trống bên mình (${plus})`);
  } else {
    parts.push(en ? `last seed in an empty hole across${gain > 0 ? ` (${plus})` : ''}` : `hạt cuối vào hố trống bên kia${gain > 0 ? ` (${plus})` : ''}`);
  }
  return parts.join(', ');
}
