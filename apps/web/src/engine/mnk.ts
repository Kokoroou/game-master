/** Hiển thị cờ caro m,n,k từ State của engine. Chỉ để vẽ; thắng thua do engine quyết định. */
import type { Locale } from '../i18n';
import type { Snapshot } from './WasmEngine';

export const MNK_LIMITS = { minSize: 3, maxSize: 25, minK: 3 } as const;
export const MARK = ['X', 'O'] as const;

/** board[cell] = ghế (0/1) hoặc -1 nếu trống. */
export function boardOf(snap: Snapshot): number[] {
  return snap.board.cells.map((c) => (c ? c.owner : -1));
}

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

/** Đường thắng đi qua ô `cell` của `player` (để tô), hoặc null. */
export function findWinLine(board: readonly number[], rows: number, cols: number, k: number, cell: number, player: number): number[] | null {
  const r0 = Math.floor(cell / cols);
  const c0 = cell % cols;
  for (const [dr, dc] of DIRECTIONS) {
    const line = [cell];
    for (const sign of [1, -1]) {
      let r = r0 + dr * sign;
      let c = c0 + dc * sign;
      while (r >= 0 && r < rows && c >= 0 && c < cols && board[r * cols + c] === player) {
        if (sign === 1) line.push(r * cols + c);
        else line.unshift(r * cols + c);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= k) return line;
  }
  return null;
}

/** Đường thắng của ván đã xong (dựa trên nước cuối), hoặc null. */
export function winLineOf(snap: Snapshot, k: number): number[] | null {
  if (!snap.terminal || snap.winner === null || snap.last_cell === null) return null;
  return findWinLine(boardOf(snap), snap.board.rows, snap.board.cols, k, snap.last_cell, snap.winner);
}

export function cellText(cell: number, cols: number, locale: Locale = 'vi'): string {
  const r = Math.floor(cell / cols) + 1;
  const c = (cell % cols) + 1;
  return locale === 'en' ? `row ${r}, column ${c}` : `hàng ${r}, cột ${c}`;
}

/** "thả quân vào cột 4 (rơi xuống hàng 6)" — mô tả nước của caro thả quân. */
export function dropText(cell: number, cols: number, locale: Locale = 'vi'): string {
  const r = Math.floor(cell / cols) + 1;
  const c = (cell % cols) + 1;
  return locale === 'en' ? `dropped into column ${c} (landed on row ${r})` : `thả quân vào cột ${c} (rơi xuống hàng ${r})`;
}

/** Ngắn gọn cho danh sách nước: "cột 4" / "column 4". */
export function columnText(cell: number, cols: number, locale: Locale = 'vi'): string {
  const c = (cell % cols) + 1;
  return locale === 'en' ? `column ${c}` : `cột ${c}`;
}

/** Dữ liệu ô hợp lệ cho thiết lập tuỳ chọn. */
export function mnkParamError(p: { m: number; n: number; k: number }, locale: Locale = 'vi'): string | null {
  const en = locale === 'en';
  const ok = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
  if (!ok(p.m, MNK_LIMITS.minSize, MNK_LIMITS.maxSize) || !ok(p.n, MNK_LIMITS.minSize, MNK_LIMITS.maxSize)) {
    return en
      ? `Board size must be between ${MNK_LIMITS.minSize} and ${MNK_LIMITS.maxSize}`
      : `Kích thước bàn phải từ ${MNK_LIMITS.minSize} đến ${MNK_LIMITS.maxSize}`;
  }
  if (!ok(p.k, MNK_LIMITS.minK, Math.max(p.m, p.n))) {
    return en
      ? `k must be at least ${MNK_LIMITS.minK} and no larger than the longest side of the board`
      : `k phải từ ${MNK_LIMITS.minK} và không vượt quá cạnh lớn nhất của bàn`;
  }
  return null;
}
