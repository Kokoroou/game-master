/**
 * Bàn của ba game đi quân sang điểm hoặc ô kề bên: Cờ gánh (25 giao điểm kẻ mực), Đột phá (bàn 8×8) và Cáo và chó săn
 * (các ô tối của bàn 8×8). Chọn quân có viền tím rồi chọn đích. Quân và đích lấy từ nước hợp lệ của engine.
 */
import MoveArrow from './play/MoveArrow';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import Disc, { CrossBadge } from './play/Disc';
import GridMarks, { columnLetter } from './play/GridMarks';
import { isDarkSquare } from '../engine/draughts';
import type { Move } from '../engine/EngineClient';
import { capitalize } from '../engine/ludo';
import { cellText } from '../engine/mnk';
import { flippedCells } from '../engine/reversi';
import { sideName, sideOf } from '../engine/sides';
import { GANH_LINKS, isStepCell, STEP_SIZE, stepNext, stepPath, stepView, type StepGameId, type StepTargets } from '../engine/steps';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  game: StepGameId;
  snap: Snapshot;
  /** Trạng thái ngay trước nước cuối, để vẽ quân vừa đổi màu hoặc bị ăn; null ở đầu ván. */
  prev: Snapshot | null;
  lastMove: Move | null;
  targets: StepTargets | null;
  onMove: (move: Move) => void;
  locale?: Locale;
}

const PAD = 24;
const EDGE = 4;

export default function StepBoard({ game, snap, prev, lastMove, targets, onMove, locale = 'vi' }: Props) {
  const L = play[locale];
  const v = stepView(snap);
  const n = STEP_SIZE[game];
  const points = game === 'co-ganh';
  const S = 528 / n;
  const R = points ? 27 : S * 0.38;
  const total = n * S + PAD + EDGE;
  const cells = Array.from({ length: n * n }, (_, i) => i).filter((i) => isStepCell(game, i));
  const at = (cell: number) => ({ x: PAD + ((cell % n) + 0.5) * S, y: PAD + (Math.floor(cell / n) + 0.5) * S });
  const side = (seat: number) => sideOf(game, seat)!;
  const hatch = `${useId()}-hatch`;
  const root = useRef<SVGSVGElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [snap]);
  // Chỉ một quân đi được (con cáo, hoặc quân duy nhất gánh được) thì chọn sẵn quân đó.
  const only = targets?.size === 1 ? targets.keys().next().value! : null;
  const selected = picked !== null && targets?.has(picked) ? picked : only;
  const goals = selected !== null ? targets!.get(selected)! : null;

  const last = lastMove ? stepPath(game, lastMove) : null;
  const flipped = new Set(prev ? flippedCells(prev, snap) : []);
  // Ô đến cũng "đổi chủ" khi ăn quân: đó là quân bị ăn, không phải quân lật màu.
  if (last) flipped.delete(last.to);
  const taken = last ? prev?.board.cells[last.to] : null;
  const tabCell = selected ?? last?.to ?? targets?.keys().next().value ?? cells[0]!;

  function focusCell(cell: number) {
    root.current?.querySelector<SVGGElement>(`[data-cell="${cell}"]`)?.focus();
  }

  function choose(cell: number) {
    const move = goals?.get(cell);
    if (move) onMove(move);
    else if (targets?.has(cell)) setPicked(cell === picked ? null : cell);
  }

  function onKey(e: KeyboardEvent<SVGGElement>, cell: number) {
    const dirs: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (e.key === 'Enter' || e.key === ' ') choose(cell);
    else if (e.key === 'Escape' && picked !== null) {
      focusCell(picked);
      setPicked(null);
    } else if (e.key === 'Home' || e.key === 'End') {
      const inRow = cells.filter((c) => Math.floor(c / n) === Math.floor(cell / n));
      focusCell(inRow[e.key === 'Home' ? 0 : inRow.length - 1]!);
    } else if (dirs[e.key]) {
      const next = stepNext(game, cell, ...dirs[e.key]!);
      if (next !== null) focusCell(next);
    } else return;
    e.preventDefault();
  }

  return (
    <div className="board-wrap sow-wrap">
      <svg ref={root} className="board pc-board" viewBox={`0 0 ${total} ${total}`} width={total} role="group" aria-label={L.stepBoard[game]}>
        <defs>
          <pattern id={hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path className="dr-hatch" d="M0 0V7" />
          </pattern>
        </defs>
        <g aria-hidden="true">
          <rect className="board-paper" x={PAD} y={PAD} width={n * S} height={n * S} />
          {points ? (
            <>
              <path className="mm-lines" d={GANH_LINKS.map(([a, b]) => `M${at(a).x} ${at(a).y}L${at(b).x} ${at(b).y}`).join('')} />
              {cells.map((i) => (
                <circle key={i} className="mm-point" cx={at(i).x} cy={at(i).y} r="6" />
              ))}
              {last && <circle className="pc-from" cx={at(last.from).x} cy={at(last.from).y} r={R * 0.62} />}
              {v.open.map((i) => (
                <circle key={i} className="cg-open" cx={at(i).x} cy={at(i).y} r={R} />
              ))}
            </>
          ) : (
            <>
              {Array.from({ length: n * n }, (_, i) => i).filter(isDarkSquare).map((i) => (
                <g key={i}>
                  <rect className="dr-dark" x={at(i).x - S / 2} y={at(i).y - S / 2} width={S} height={S} />
                  <rect fill={`url(#${hatch})`} x={at(i).x - S / 2} y={at(i).y - S / 2} width={S} height={S} />
                </g>
              ))}
              {last && <rect className="pc-from-square" x={at(last.from).x - S / 2 + 3} y={at(last.from).y - S / 2 + 3} width={S - 6} height={S - 6} />}
            </>
          )}
          <rect className="board-frame" x={PAD} y={PAD} width={n * S} height={n * S} />
        </g>
        <GridMarks n={n} size={S} pad={PAD} colLabel={columnLetter} />
        <g aria-hidden="true">
          {taken && (
            <g key={`t${snap.move_count}`} className="dr-taken">
              <Disc side={side(taken.owner)} cx={at(last!.to).x} cy={at(last!.to).y} r={R} />
            </g>
          )}
          {v.owners.map((owner, i) => {
            if (owner < 0) return null;
            const p = at(i);
            const isLast = i === last?.to;
            const turned = flipped.has(i);
            return (
              <g
                key={isLast || turned ? `${i}-${snap.move_count}` : i}
                className={isLast ? 'pc-slide' : turned ? 'rv-turned' : undefined}
                style={isLast ? { ['--dx' as string]: `${at(last!.from).x - p.x}px`, ['--dy' as string]: `${at(last!.from).y - p.y}px` } : turned ? { ['--d' as string]: 5 } : undefined}
              >
                {turned && (
                  <g className="rv-back">
                    <Disc side={side(1 - owner)} cx={p.x} cy={p.y} r={R} />
                  </g>
                )}
                <g className="rv-face">
                  <Disc side={side(owner)} cx={p.x} cy={p.y} r={R} />
                </g>
                {isLast && <circle className="pc-last" cx={p.x + R * 0.92} cy={p.y - R * 0.92} r="5.5" />}
              </g>
            );
          })}
        </g>
        {last && <MoveArrow from={at(last.from)} to={at(last.to)} />}
        {cells.map((i) => {
          const p = at(i);
          const owner = v.owners[i]!;
          const goal = goals?.has(i) ?? false;
          const capture = goal && owner >= 0;
          const canPick = targets?.has(i) ?? false;
          const label = [
            capitalize(cellText(i, n, locale)),
            owner < 0 ? L.pieceEmpty : L.pieceOf(sideName(side(owner), locale)),
            i === last?.to ? L.pieceLast : flipped.has(i) ? L.pieceTurned : '',
            v.open.includes(i) ? L.ganhOpen : '',
            capture ? L.pieceCanTake : goal ? L.pieceCanGo : i === selected ? L.pieceSelected : canPick ? L.pieceCanSelect : '',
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
              {points ? <circle className="pc-hit" cx={p.x} cy={p.y} r={S * 0.42} /> : <rect className="pc-hit" x={p.x - S / 2 + 1.5} y={p.y - S / 2 + 1.5} width={S - 3} height={S - 3} />}
              {goal && !capture && <circle className="pc-goal" cx={p.x} cy={p.y} r="10" />}
              {canPick && <circle className="pc-ring" cx={p.x} cy={p.y} r={R + 4} />}
              {capture && <CrossBadge x={p.x} y={p.y} />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
