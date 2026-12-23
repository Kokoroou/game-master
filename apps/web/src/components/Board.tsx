import { useCallback, useMemo, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type { Locale } from '../i18n';

export interface BoardProps {
  rows: number;
  cols: number;
  /** board[cell] = 0 | 1 | -1 (trống). */
  cells: readonly number[];
  winLine: readonly number[] | null;
  lastCell: number | null;
  /** Ô chỉ bấm được khi true. */
  interactive: boolean;
  onPlace: (cell: number) => void;
  /** Quân của người đang tới lượt, để vẽ bóng mờ khi rê chuột/focus vào ô trống. */
  turnMark?: number | null;
  /**
   * Chế độ thả quân theo cột (caro thả quân): cột → ô đích, lấy từ nước hợp lệ của engine (`engine/drop.ts`).
   * Bấm ô nào trong cột cũng đặt vào ô đích của cột đó; cột không có trong map là cột đã đầy.
   */
  dropTargets?: ReadonlyMap<number, number> | null;
  /** Các ô chọn được theo nước hợp lệ của engine, khi luật không chỉ là "ô trống" (bản nháp của Studio). */
  legal?: ReadonlyMap<number, unknown> | null;
  locale?: Locale;
}

const MARK = ['X', 'O'] as const;
/** Cạnh ô tối thiểu (px): lớn hơn đích chạm 24 px của WCAG 2.5.8; bàn rộng hơn khung thì cuộn ngang. */
export const MIN_CELL = 34;
const MAX_CELL = 104;
/** Cạnh ô nhỏ nhất khi phải thu bàn cho vừa chiều cao màn hình (màn rộng, chuột). */
const DENSE_CELL = 28;
const PAD = 4;

export function cellLabel(cell: number, cols: number, value: number, extra: { last?: boolean; win?: boolean } = {}, locale: Locale = 'vi'): string {
  const row = Math.floor(cell / cols) + 1;
  const col = (cell % cols) + 1;
  if (locale === 'en') {
    const state = value === -1 ? 'empty' : MARK[value];
    const notes = [extra.last ? 'last move' : '', extra.win ? 'part of the winning line' : ''].filter(Boolean);
    return `Row ${row}, column ${col}, ${state}${notes.length ? ', ' + notes.join(', ') : ''}`;
  }
  const state = value === -1 ? 'trống' : `quân ${MARK[value]}`;
  const notes = [extra.last ? 'nước vừa đi' : '', extra.win ? 'thuộc đường thắng' : ''].filter(Boolean);
  return `Hàng ${row}, cột ${col}, ${state}${notes.length ? ', ' + notes.join(', ') : ''}`;
}

/** Câu đọc thêm cho ô bấm được ở chế độ thả quân. */
export function dropHint(col: number, locale: Locale = 'vi'): string {
  return locale === 'en' ? `Drop into column ${col + 1}` : `Thả quân vào cột ${col + 1}`;
}

/** Cỡ ô tự nhiên theo cỡ bàn: bàn nhỏ ô to, bàn lớn ô nhỏ nhưng không dưới MIN_CELL. */
export function cellSize(rows: number, cols: number): number {
  return Math.max(MIN_CELL, Math.min(MAX_CELL, Math.floor(600 / Math.max(rows, cols))));
}

function Mark({ value, x, y, size, className }: { value: number; x: number; y: number; size: number; className: string }) {
  const w = Math.max(2.5, size * 0.075);
  if (value === 0) {
    const a = size * 0.27;
    const b = size - a;
    return <path className={`${className} mark-x`} strokeWidth={w} d={`M${x + a} ${y + a}L${x + b} ${y + b}M${x + b} ${y + a}L${x + a} ${y + b}`} />;
  }
  return <circle className={`${className} mark-o`} strokeWidth={w} cx={x + size / 2} cy={y + size / 2} r={size * 0.27} />;
}

export default function Board({ rows, cols, cells, winLine, lastCell, interactive, onPlace, turnMark = null, dropTargets = null, legal = null, locale = 'vi' }: BoardProps) {
  const size = cellSize(rows, cols);
  /** Ô thực sự được đặt khi chọn `cell` (null nếu không chơi được ô đó). */
  const targetOf = (cell: number): number | null => {
    if (!interactive) return null;
    if (dropTargets) return dropTargets.get(cell % cols) ?? null;
    if (legal) return legal.has(cell) ? cell : null;
    return cells[cell] === -1 ? cell : null;
  };
  const root = useRef<SVGSVGElement>(null);
  const win = useMemo(() => new Set(winLine ?? []), [winLine]);
  const tabCell = lastCell ?? Math.floor((rows * cols) / 2);

  const focusCell = useCallback((cell: number) => {
    root.current?.querySelector<SVGGElement>(`[data-cell="${cell}"]`)?.focus();
  }, []);

  function onKey(e: KeyboardEvent<SVGGElement>, cell: number) {
    const r = Math.floor(cell / cols);
    const c = cell % cols;
    let nr = r;
    let nc = c;
    switch (e.key) {
      case 'ArrowUp': nr = r - 1; break;
      case 'ArrowDown': nr = r + 1; break;
      case 'ArrowLeft': nc = c - 1; break;
      case 'ArrowRight': nc = c + 1; break;
      case 'Home': nc = 0; break;
      case 'End': nc = cols - 1; break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        {
          const t = targetOf(cell);
          if (t !== null) onPlace(t);
        }
        return;
      default:
        return;
    }
    e.preventDefault();
    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) focusCell(nr * cols + nc);
  }

  const width = cols * size + PAD * 2;
  const height = rows * size + PAD * 2;
  const center = (cell: number) => ({ x: (cell % cols) * size + size / 2, y: Math.floor(cell / cols) * size + size / 2 });
  const winEnds = winLine && winLine.length > 1 ? [Math.min(...winLine), Math.max(...winLine)].map(center) : null;

  return (
    <div className="board-wrap">
      <svg
        ref={root}
        className={`board${dropTargets ? ' is-drop' : ''}`}
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        // `--board-h` (chỉ có trên /play màn rộng): thu bàn cho vừa chiều cao màn hình, ô không nhỏ hơn DENSE_CELL.
        style={{
          maxWidth: `min(100%, var(--board-h, 100000px) * ${width / height})`,
          minWidth: `min(${cols * MIN_CELL + PAD * 2}px, max(${cols * DENSE_CELL + PAD * 2}px, var(--board-h, 100000px) * ${width / height}))`,
        }}
        role="group"
        aria-label={locale === 'en' ? `Board, ${rows} rows by ${cols} columns` : `Bàn cờ ${rows} hàng, ${cols} cột`}
      >
        <g transform={`translate(${PAD} ${PAD})`}>
          <rect className="board-paper" width={cols * size} height={rows * size} />
          {cells.map((v, cell) => {
            const x = (cell % cols) * size;
            const y = Math.floor(cell / cols) * size;
            const free = v === -1;
            const target = targetOf(cell);
            const canPlay = target !== null;
            const ghost = canPlay && target === cell && turnMark !== null;
            const base = cellLabel(cell, cols, v, { last: cell === lastCell, win: win.has(cell) }, locale);
            const label = dropTargets && canPlay ? `${base}. ${dropHint(cell % cols, locale)}` : base;
            return (
              <g
                key={cell}
                className="board-cell-btn"
                data-cell={cell}
                role="button"
                tabIndex={cell === tabCell ? 0 : -1}
                aria-label={label}
                aria-disabled={canPlay ? undefined : 'true'}
                onClick={() => target !== null && onPlace(target)}
                onKeyDown={(e) => onKey(e, cell)}
              >
                <rect className={`board-cell${win.has(cell) ? ' win' : ''}`} x={x} y={y} width={size} height={size} />
                {!free && <Mark value={v} x={x} y={y} size={size} className="mark" />}
                {ghost && <Mark value={turnMark} x={x} y={y} size={size} className="ghost" />}
                {cell === lastCell && <circle className="last-move" cx={x + size - size * 0.14} cy={y + size * 0.14} r={Math.max(3, size * 0.065)} />}
              </g>
            );
          })}
          <rect className="board-frame" width={cols * size} height={rows * size} />
          {winEnds && (
            <path
              className="win-line"
              pathLength={1}
              strokeWidth={Math.max(4, size * 0.09)}
              d={`M${winEnds[0]!.x} ${winEnds[0]!.y}L${winEnds[1]!.x} ${winEnds[1]!.y}`}
            />
          )}
        </g>
      </svg>
    </div>
  );
}
