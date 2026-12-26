/**
 * Bàn Nim: mỗi đống là một hàng sỏi. Bấm vào một viên là lấy viên đó và mọi viên bên phải nó. Viên bấm được lấy từ nước
 * hợp lệ của engine; viên vừa bị lấy còn in dấu nét đứt.
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import type { Move } from '../engine/EngineClient';
import { nimHeaps, nimKey, nimTargets } from '../engine/nim';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  snap: Snapshot;
  prev: Snapshot | null;
  /** Số viên lúc đầu của từng đống; đống 0 viên không vẽ. */
  start: readonly number[];
  misere: boolean;
  /** Nước hợp lệ; null khi không tới lượt người chơi trên máy này. */
  legal: readonly Move[] | null;
  onMove: (move: Move) => void;
  locale?: Locale;
}

const U = 48;
const ROW = 62;
const PAD = 8;
const LABEL = 40;
const RX = 17;
const RY = 21;

export default function NimBoard({ snap, prev, start, misere, legal, onMove, locale = 'vi' }: Props) {
  const L = play[locale];
  const root = useRef<SVGSVGElement>(null);
  const [aim, setAim] = useState<{ heap: number; at: number } | null>(null);
  const heaps = nimHeaps(snap);
  const before = prev ? nimHeaps(prev) : heaps;
  const shown = start.flatMap((n, i) => (n > 0 ? [i] : []));
  const targets = legal ? nimTargets(legal) : null;
  const cols = Math.max(1, ...start);
  const width = LABEL + cols * U + PAD * 2;
  const height = shown.length * ROW + PAD * 2;
  const firstHeap = shown.find((h) => (heaps[h] ?? 0) > 0);
  const moveFor = (heap: number, at: number) => targets?.get(nimKey(heap, (heaps[heap] ?? 0) - at));

  function onKey(e: KeyboardEvent<SVGGElement>, heap: number, at: number) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const m = moveFor(heap, at);
      if (m) onMove(m);
      return;
    }
    const alive = shown.filter((h) => (heaps[h] ?? 0) > 0);
    const row = alive.indexOf(heap);
    let to: [number, number] | null = null;
    if (e.key === 'ArrowLeft') to = [heap, at - 1];
    else if (e.key === 'ArrowRight') to = [heap, at + 1];
    else if (e.key === 'Home') to = [heap, 0];
    else if (e.key === 'End') to = [heap, (heaps[heap] ?? 1) - 1];
    else if (e.key === 'ArrowUp' && row > 0) to = [alive[row - 1]!, at];
    else if (e.key === 'ArrowDown' && row < alive.length - 1) to = [alive[row + 1]!, at];
    else if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    if (!to) return;
    const c = Math.max(0, Math.min((heaps[to[0]] ?? 1) - 1, to[1]));
    root.current?.querySelector<SVGGElement>(`[data-stone="${to[0]}:${c}"]`)?.focus();
  }

  return (
    <div className="board-wrap nim-wrap">
      <svg ref={root} className="board nim-board" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={L.nimBoard(shown.length)}>
        {shown.map((heap, r) => {
          const n = heaps[heap] ?? 0;
          const cy = PAD + (r + 0.5) * ROW;
          return (
            <g key={heap} role="group" aria-label={L.nimHeap(r + 1, n)}>
              <text className="nim-count" x={PAD + LABEL / 2} y={cy} textAnchor="middle" dominantBaseline="central" aria-hidden="true">
                {n}
              </text>
              <path className="nim-ground" d={`M${PAD + LABEL} ${cy + RY + 5}H${PAD + LABEL + start[heap]! * U}`} />
              {Array.from({ length: Math.max(n, before[heap] ?? 0) }, (_, at) => {
                const cx = PAD + LABEL + (at + 0.5) * U;
                if (at >= n) return <ellipse key={`gone${at}`} className="nim-gone" cx={cx} cy={cy} rx={RX} ry={RY} />;
                const move = moveFor(heap, at);
                const aimed = !!move && aim?.heap === heap && at >= aim.at;
                return (
                  <g
                    key={at}
                    data-stone={`${heap}:${at}`}
                    className={`nim-stone${move ? ' can-take' : ''}${aimed ? ' is-aimed' : ''}`}
                    role="button"
                    tabIndex={heap === firstHeap && at === 0 ? 0 : -1}
                    aria-label={L.nimStone(r + 1, n - at, at)}
                    aria-disabled={move ? undefined : 'true'}
                    onClick={() => {
                      setAim(null);
                      if (move) onMove(move);
                    }}
                    onKeyDown={(e) => onKey(e, heap, at)}
                    onFocus={() => setAim({ heap, at })}
                    onBlur={() => setAim(null)}
                    onPointerEnter={() => setAim({ heap, at })}
                    onPointerLeave={() => setAim(null)}
                  >
                    <rect className="nim-hit" x={cx - U / 2 + 1} y={cy - ROW / 2 + 2} width={U - 2} height={ROW - 4} rx={8} />
                    <ellipse className="nim-body" cx={cx} cy={cy} rx={RX} ry={RY} />
                    <path className="nim-shine" d={`M${cx - 9} ${cy - 5}q2-8 9-10`} />
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <p className="hint nim-rule">{L.nimRule(misere)}</p>
    </div>
  );
}
