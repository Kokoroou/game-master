/**
 * Bàn Nối điểm tạo ô: lưới điểm mực trên giấy; nét đã nối mang màu người nối, ô đã khép tô màu nhạt kèm ký hiệu của
 * chủ ô (không chỉ dựa vào màu). Cạnh nối được lấy từ nước hợp lệ của engine (`dotsTargets`).
 */
import { useRef, type KeyboardEvent } from 'react';
import { SeatSymbol } from './LudoBoard';
import { dotsView, edgeAt, edgeCount, edgeText, newBoxes, type Edge } from '../engine/dots';
import type { Move } from '../engine/EngineClient';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  snap: Snapshot;
  prev: Snapshot | null;
  lastMove: Move | null;
  rows: number;
  cols: number;
  /** Cạnh nối được → nước đi; null khi không tới lượt người chơi trên máy này. */
  targets: ReadonlyMap<number, Move> | null;
  onMove: (move: Move) => void;
  /** Tên từng ghế dùng trong nhãn ARIA ("người chơi đỏ"…). */
  owners: readonly string[];
  locale?: Locale;
}

const PAD = 14;

/** Khoảng cách giữa hai điểm (px trong viewBox): bàn nhỏ thưa, bàn lớn dày hơn. */
export function dotSpacing(rows: number, cols: number): number {
  return Math.max(44, Math.min(84, Math.floor(400 / Math.max(rows, cols))));
}

export default function DotsBoard({ snap, prev, lastMove, rows, cols, targets, onMove, owners, locale = 'vi' }: Props) {
  const L = play[locale];
  const v = dotsView(snap, rows, cols);
  const S = dotSpacing(rows, cols);
  const root = useRef<SVGSVGElement>(null);
  const width = cols * S + PAD * 2;
  const height = rows * S + PAD * 2;
  const edges: Edge[] = Array.from({ length: edgeCount(rows, cols) }, (_, i) => edgeAt(i, rows, cols));
  const last = lastMove && lastMove.action === 'draw' && prev ? Number(lastMove.args['edge']) : -1;
  const fresh = new Set(prev ? newBoxes(dotsView(prev, rows, cols).boxes, v.boxes) : []);

  /** Hai đầu mút (px) của cạnh. */
  const ends = (e: Edge) =>
    e.orient === 'h'
      ? { x1: PAD + e.c * S, y1: PAD + e.r * S, x2: PAD + (e.c + 1) * S, y2: PAD + e.r * S }
      : { x1: PAD + e.c * S, y1: PAD + e.r * S, x2: PAD + e.c * S, y2: PAD + (e.r + 1) * S };
  const mid = (e: Edge) => {
    const p = ends(e);
    return { x: (p.x1 + p.x2) / 2, y: (p.y1 + p.y2) / 2 };
  };

  const firstFree = edges.find((e) => targets?.has(e.index))?.index ?? 0;
  const tabEdge = targets?.has(last) ? last : firstFree;

  function focusEdge(i: number) {
    root.current?.querySelector<SVGGElement>(`[data-edge="${i}"]`)?.focus();
  }

  /** Cạnh gần nhất theo hướng mũi tên (ưu tiên lệch ít theo trục vuông góc). */
  function neighbor(from: Edge, dx: number, dy: number): number | null {
    const a = mid(from);
    let best: number | null = null;
    let bestScore = Infinity;
    for (const e of edges) {
      if (e.index === from.index) continue;
      const b = mid(e);
      const along = (b.x - a.x) * dx + (b.y - a.y) * dy;
      if (along <= 0.5) continue;
      const across = Math.abs((b.x - a.x) * dy) + Math.abs((b.y - a.y) * dx);
      const score = along + across * 2;
      if (score < bestScore) {
        bestScore = score;
        best = e.index;
      }
    }
    return best;
  }

  function onKey(ev: KeyboardEvent<SVGGElement>, e: Edge) {
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      const m = targets?.get(e.index);
      if (m) onMove(m);
      return;
    }
    if (ev.key === 'Home' || ev.key === 'End') {
      ev.preventDefault();
      focusEdge(ev.key === 'Home' ? 0 : edges.length - 1);
      return;
    }
    const d = dirs[ev.key];
    if (!d) return;
    ev.preventDefault();
    const n = neighbor(e, d[0], d[1]);
    if (n !== null) focusEdge(n);
  }

  return (
    <div className="board-wrap sow-wrap">
      <svg
        ref={root}
        className="board dots-board"
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        style={{ minWidth: cols * 40 + PAD * 2 }}
        role="group"
        aria-label={L.dotsBoard(rows, cols)}
      >
        <rect className="board-paper" x="0" y="0" width={width} height={height} rx="8" />
        {v.boxes.map((owner, b) => {
          if (owner <= 0) return null;
          const r = Math.floor(b / cols);
          const c = b % cols;
          const seat = owner - 1;
          return (
            <g
              key={`b${b}`}
              className={`dots-box${fresh.has(b) ? ' is-new' : ''}`}
              style={{ ['--seat' as string]: `var(--p${seat + 1})` }}
              aria-hidden="true"
            >
              <rect x={PAD + c * S + 3} y={PAD + r * S + 3} width={S - 6} height={S - 6} rx="3" />
              <SeatSymbol seat={seat} cx={PAD + (c + 0.5) * S} cy={PAD + (r + 0.5) * S} r={S * 0.14} className="dots-box-mark" />
            </g>
          );
        })}
        {edges.map((e) => {
          const p = ends(e);
          const owner = v.edges[e.index] ?? 0;
          const move = targets?.get(e.index);
          const isLast = e.index === last;
          const state = owner > 0 ? L.dotsDrawnBy(owners[owner - 1] ?? '') : L.dotsFree;
          const label = `${edgeText(e, locale)}, ${state}${isLast ? `, ${L.dotsLast}` : ''}`;
          const thick = S * 0.34;
          const hit =
            e.orient === 'h'
              ? { x: p.x1 + 7, y: p.y1 - thick / 2, width: S - 14, height: thick }
              : { x: p.x1 - thick / 2, y: p.y1 + 7, width: thick, height: S - 14 };
          return (
            <g
              key={e.index}
              data-edge={e.index}
              className={`dots-edge${move ? ' can-draw' : ''}${owner > 0 ? ' is-drawn' : ''}${isLast ? ' is-last' : ''}`}
              style={owner > 0 ? { ['--seat' as string]: `var(--p${owner})` } : undefined}
              role="button"
              tabIndex={e.index === tabEdge ? 0 : -1}
              aria-label={label}
              aria-disabled={move ? undefined : 'true'}
              onClick={() => move && onMove(move)}
              onKeyDown={(ev) => onKey(ev, e)}
            >
              <rect className="dots-hit" {...hit} rx="4" />
              <line className="dots-line" x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} pathLength={1} />
            </g>
          );
        })}
        {Array.from({ length: (rows + 1) * (cols + 1) }, (_, i) => (
          <circle key={`d${i}`} className="dots-dot" cx={PAD + (i % (cols + 1)) * S} cy={PAD + Math.floor(i / (cols + 1)) * S} r="4.5" aria-hidden="true" />
        ))}
      </svg>
    </div>
  );
}
