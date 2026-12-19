import { useCallback, useMemo, useRef } from 'react';
import type { KeyboardEvent } from 'react';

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
}

const MARK = ['X', 'O'] as const;

export function cellLabel(cell: number, cols: number, value: number, extra: { last?: boolean; win?: boolean } = {}): string {
  const row = Math.floor(cell / cols) + 1;
  const col = (cell % cols) + 1;
  const state = value === -1 ? 'trống' : `quân ${MARK[value]}`;
  const notes = [extra.last ? 'nước vừa đi' : '', extra.win ? 'thuộc đường thắng' : ''].filter(Boolean);
  return `Hàng ${row}, cột ${col}, ${state}${notes.length ? ', ' + notes.join(', ') : ''}`;
}

export default function Board({ rows, cols, cells, winLine, lastCell, interactive, onPlace }: BoardProps) {
  const size = Math.max(28, Math.min(72, Math.floor(640 / Math.max(rows, cols))));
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
        if (interactive && cells[cell] === -1) onPlace(cell);
        return;
      default:
        return;
    }
    e.preventDefault();
    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) focusCell(nr * cols + nc);
  }

  const pad = 4;
  return (
    <div className="board-wrap">
      <svg
        ref={root}
        className="board"
        viewBox={`0 0 ${cols * size + pad * 2} ${rows * size + pad * 2}`}
        width={cols * size + pad * 2}
        role="group"
        aria-label={`Bàn cờ ${rows} hàng, ${cols} cột`}
      >
        <g transform={`translate(${pad} ${pad})`}>
          {cells.map((v, cell) => {
            const x = (cell % cols) * size;
            const y = Math.floor(cell / cols) * size;
            const free = v === -1;
            const canPlay = interactive && free;
            return (
              <g
                key={cell}
                className="board-cell-btn"
                data-cell={cell}
                role="button"
                tabIndex={cell === tabCell ? 0 : -1}
                aria-label={cellLabel(cell, cols, v, { last: cell === lastCell, win: win.has(cell) })}
                aria-disabled={canPlay ? undefined : 'true'}
                onClick={() => canPlay && onPlace(cell)}
                onKeyDown={(e) => onKey(e, cell)}
              >
                <rect className={`board-cell${win.has(cell) ? ' win' : ''}`} x={x} y={y} width={size} height={size} />
                {v === 0 && (
                  <path
                    className="mark-x"
                    d={`M${x + size * 0.25} ${y + size * 0.25}L${x + size * 0.75} ${y + size * 0.75}M${x + size * 0.75} ${y + size * 0.25}L${x + size * 0.25} ${y + size * 0.75}`}
                  />
                )}
                {v === 1 && <circle className="mark-o" cx={x + size / 2} cy={y + size / 2} r={size * 0.27} />}
                {cell === lastCell && (
                  <rect x={x + 2} y={y + 2} width={size - 4} height={size - 4} fill="none" stroke="currentColor" strokeDasharray="3 3" opacity={0.85} pointerEvents="none" />
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
