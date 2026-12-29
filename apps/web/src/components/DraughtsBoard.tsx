/**
 * Bàn Cờ đam 8×8: ô tối gạch chéo như tô bút chì trên giấy ô ly, quân đen ở trên. Quân đi được có viền tím; chọn quân
 * thì hiện ô đích và dấu chéo trên quân sẽ bị ăn. Khi phải ăn tiếp, quân đó được chọn sẵn. Mọi nước lấy từ engine.
 */
import MoveArrow from './play/MoveArrow';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import Disc, { CrossBadge } from './play/Disc';
import GridMarks from './play/GridMarks';
import { DRAUGHTS_SIZE as N, draughtsPath, draughtsStep, draughtsView, isDarkSquare, type DraughtsTargets } from '../engine/draughts';
import { draughtsNumber } from '../engine/compactNotation';
import type { Move } from '../engine/EngineClient';
import { capitalize } from '../engine/ludo';
import { cellText } from '../engine/mnk';
import { sideName, sideOf } from '../engine/sides';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  snap: Snapshot;
  /** Trạng thái ngay trước nước cuối, để vẽ quân vừa bị ăn; null ở đầu ván. */
  prev: Snapshot | null;
  lastMove: Move | null;
  targets: DraughtsTargets | null;
  onMove: (move: Move) => void;
  locale?: Locale;
}

const PAD = 24;
const EDGE = 4;
const S = 66;
const R = S * 0.38;
const TOTAL = N * S + PAD + EDGE;
const DARK = Array.from({ length: N * N }, (_, i) => i).filter(isDarkSquare);
const at = (cell: number) => ({ x: PAD + ((cell % N) + 0.5) * S, y: PAD + (Math.floor(cell / N) + 0.5) * S });
const side = (seat: number) => sideOf('draughts', seat)!;

export default function DraughtsBoard({ snap, prev, lastMove, targets, onMove, locale = 'vi' }: Props) {
  const L = play[locale];
  const v = draughtsView(snap);
  const hatch = `${useId()}-hatch`;
  const root = useRef<SVGSVGElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [snap]);
  // Chỉ một quân đi được (thường là đang ăn tiếp) thì chọn sẵn quân đó.
  const only = targets?.moves.size === 1 ? targets.moves.keys().next().value! : null;
  const selected = picked !== null && targets?.moves.has(picked) ? picked : only;
  const goals = selected !== null ? targets!.moves.get(selected)! : null;
  const doomed = new Set(goals ? [...goals.values()].map((m) => draughtsPath(m).captured) : []);

  const last = lastMove ? draughtsPath(lastMove) : null;
  const taken = last?.captured != null ? prev?.board.cells[last.captured] : null;
  const tabCell = selected ?? last?.to ?? targets?.moves.keys().next().value ?? DARK[0]!;

  function focusCell(cell: number) {
    root.current?.querySelector<SVGGElement>(`[data-cell="${cell}"]`)?.focus();
  }

  function choose(cell: number) {
    const move = goals?.get(cell);
    if (move) onMove(move);
    else if (targets?.moves.has(cell)) setPicked(cell === picked ? null : cell);
  }

  function onKey(e: KeyboardEvent<SVGGElement>, cell: number) {
    const dirs: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const row = Math.floor(cell / N);
    if (e.key === 'Enter' || e.key === ' ') choose(cell);
    else if (e.key === 'Escape' && picked !== null) {
      focusCell(picked);
      setPicked(null);
    } else if (e.key === 'Home' || e.key === 'End') {
      const inRow = DARK.filter((c) => Math.floor(c / N) === row);
      focusCell(inRow[e.key === 'Home' ? 0 : inRow.length - 1]!);
    } else if (dirs[e.key]) {
      const next = draughtsStep(cell, ...dirs[e.key]!);
      if (next !== null) focusCell(next);
    } else return;
    e.preventDefault();
  }

  return (
    <div className="board-wrap sow-wrap">
      <svg ref={root} className="board pc-board" viewBox={`0 0 ${TOTAL} ${TOTAL}`} width={TOTAL} role="group" aria-label={L.draughtsBoard}>
        <defs>
          <pattern id={hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path className="dr-hatch" d="M0 0V7" />
          </pattern>
        </defs>
        <g aria-hidden="true">
          <rect className="board-paper" x={PAD} y={PAD} width={N * S} height={N * S} />
          {DARK.map((i) => (
            <g key={i}>
              <rect className="dr-dark" x={at(i).x - S / 2} y={at(i).y - S / 2} width={S} height={S} />
              <rect fill={`url(#${hatch})`} x={at(i).x - S / 2} y={at(i).y - S / 2} width={S} height={S} />
            </g>
          ))}
          {last && <rect className="pc-from-square" x={at(last.from).x - S / 2 + 3} y={at(last.from).y - S / 2 + 3} width={S - 6} height={S - 6} />}
          <rect className="board-frame" x={PAD} y={PAD} width={N * S} height={N * S} />
        </g>
        <GridMarks n={N} size={S} pad={PAD} />
        <g className="pc-coords" aria-hidden="true">
          {DARK.map((i) => (
            <text key={i} className="dr-number" x={at(i).x - S / 2 + 3} y={at(i).y - S / 2 + 11}>{draughtsNumber(i)}</text>
          ))}
        </g>
        <g aria-hidden="true">
          {taken && last?.captured != null && (
            <g key={`t${snap.move_count}`} className="dr-taken">
              <Disc side={side(taken.owner)} king={taken.piece === 'king'} cx={at(last.captured).x} cy={at(last.captured).y} r={R} />
            </g>
          )}
          {v.cells.map((piece, i) => {
            if (!piece) return null;
            const p = at(i);
            const isLast = i === last?.to;
            return (
              <g
                key={isLast ? `${i}-${snap.move_count}` : i}
                className={isLast ? 'pc-slide' : undefined}
                style={isLast ? { ['--dx' as string]: `${at(last!.from).x - p.x}px`, ['--dy' as string]: `${at(last!.from).y - p.y}px` } : undefined}
              >
                <Disc side={side(piece.owner)} king={piece.king} cx={p.x} cy={p.y} r={R} />
                {isLast && <circle className="pc-last" cx={p.x + S * 0.36} cy={p.y - S * 0.36} r="5.5" />}
              </g>
            );
          })}
        </g>
        {last && <MoveArrow from={at(last.from)} to={at(last.to)} />}
        {DARK.map((i) => {
          const p = at(i);
          const piece = v.cells[i];
          const goal = goals?.get(i);
          const canPick = targets?.moves.has(i) ?? false;
          const label = [
            capitalize(cellText(i, N, locale)),
            piece ? (piece.king ? L.kingOf : L.pieceOf)(sideName(side(piece.owner), locale)) : L.pieceEmpty,
            i === last?.to ? L.pieceLast : '',
            goal ? (goal.action === 'jump' ? L.pieceCanCapture : L.pieceCanGo) : i === selected ? L.pieceSelected : canPick ? L.pieceCanSelect : '',
          ];
          return (
            <g
              key={i}
              data-cell={i}
              className={`pc-cell${goal || canPick ? ' is-active' : ''}${i === selected ? ' is-selected' : ''}`}
              role="button"
              tabIndex={i === tabCell ? 0 : -1}
              aria-label={label.filter(Boolean).join(', ')}
              aria-pressed={canPick ? i === selected : undefined}
              aria-disabled={goal || canPick ? undefined : 'true'}
              onClick={() => choose(i)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <rect className="pc-hit" x={p.x - S / 2 + 1.5} y={p.y - S / 2 + 1.5} width={S - 3} height={S - 3} />
              {goal && <circle className="pc-goal" cx={p.x} cy={p.y} r="10" />}
              {canPick && <circle className="pc-ring" cx={p.x} cy={p.y} r={R + 4} />}
              {doomed.has(i) && <CrossBadge x={p.x} y={p.y} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
