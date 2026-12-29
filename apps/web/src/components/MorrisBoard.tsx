/**
 * Bàn Cờ Mill: ba hình vuông lồng nhau kẻ mực trên giấy, quân đặt ở giao điểm. Cối vừa xếp được gạch một nét tím nối
 * ba quân. Điểm đặt được, quân đi được và quân bắt được đều lấy từ nước hợp lệ của engine (`morrisTargets`).
 */
import MoveArrow from './play/MoveArrow';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Disc, { CrossBadge } from './play/Disc';
import type { Move } from '../engine/EngineClient';
import { MORRIS_LINKS, MORRIS_POINTS, MORRIS_RC, MORRIS_SPAN, morrisStep, morrisView, newMills, pointText, type MorrisTargets } from '../engine/morris';
import { sideName, sideOf } from '../engine/sides';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  snap: Snapshot;
  lastMove: Move | null;
  /** Nước đi theo điểm; null khi không tới lượt người chơi trên máy này. */
  targets: MorrisTargets | null;
  onMove: (move: Move) => void;
  locale?: Locale;
}

const PAD = 38;
const S = 72;
const R = 23;
const SIZE = MORRIS_SPAN * S + PAD * 2;
const xy = (cell: number) => {
  const [r, c] = MORRIS_RC[cell]!;
  return { x: PAD + c * S, y: PAD + r * S };
};
const side = (seat: number) => sideOf('nine-mens-morris', seat)!;

export default function MorrisBoard({ snap, lastMove, targets, onMove, locale = 'vi' }: Props) {
  const L = play[locale];
  const v = morrisView(snap);
  const root = useRef<SVGSVGElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [snap]);
  const selected = picked !== null && targets?.move.has(picked) ? picked : null;
  const goals = selected !== null ? targets!.move.get(selected)! : null;
  const seat = snap.current_player ?? 0;

  // Nước vừa đi: điểm quân tới; với nước bắt quân là điểm vừa trống.
  const last = lastMove ? Number(lastMove.args[lastMove.action === 'move' ? 'to' : 'cell']) : null;
  const from = lastMove?.action === 'move' ? Number(lastMove.args['from']) : null;
  const slide = from !== null && last !== null ? { x: xy(from).x - xy(last).x, y: xy(from).y - xy(last).y } : null;
  const mills = newMills(snap);

  const firstTarget = targets ? [...targets.remove.keys(), ...targets.move.keys(), ...targets.place.keys()][0] : undefined;
  const tabCell = selected ?? last ?? firstTarget ?? 0;

  function focusCell(cell: number) {
    root.current?.querySelector<SVGGElement>(`[data-cell="${cell}"]`)?.focus();
  }

  function choose(cell: number) {
    const move = goals?.get(cell) ?? targets?.remove.get(cell) ?? targets?.place.get(cell);
    if (move) onMove(move);
    else if (targets?.move.has(cell)) setPicked(cell === selected ? null : cell);
  }

  function onKey(e: KeyboardEvent<SVGGElement>, cell: number) {
    const dirs: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (e.key === 'Enter' || e.key === ' ') choose(cell);
    else if (e.key === 'Escape' && selected !== null) {
      focusCell(selected);
      setPicked(null);
    } else if (e.key === 'Home' || e.key === 'End') focusCell(e.key === 'Home' ? 0 : MORRIS_POINTS - 1);
    else if (dirs[e.key]) {
      const next = morrisStep(cell, ...dirs[e.key]!);
      if (next !== null) focusCell(next);
    } else return;
    e.preventDefault();
  }

  return (
    <div className="board-wrap sow-wrap">
      <svg ref={root} className="board pc-board" viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} role="group" aria-label={L.morrisBoard}>
        <g aria-hidden="true">
          <rect className="board-paper" width={SIZE} height={SIZE} rx="8" />
          <path className="mm-lines" d={MORRIS_LINKS.map(([a, b]) => `M${xy(a!).x} ${xy(a!).y}L${xy(b!).x} ${xy(b!).y}`).join('')} />
          {MORRIS_RC.map((_, i) => (
            <circle key={i} className={`mm-point${targets?.place.has(i) ? ' is-open' : ''}`} cx={xy(i).x} cy={xy(i).y} r="6" />
          ))}
          {from !== null && <circle className="pc-from" cx={xy(from).x} cy={xy(from).y} r={R * 0.62} />}
          {lastMove?.action === 'remove' && last !== null && (
            <path className="pc-cross" d={`M${xy(last).x - 9} ${xy(last).y - 9}l18 18m0 -18l-18 18`} />
          )}
          {mills.map((m) => {
            const a = xy(m[0]!);
            const b = xy(m[m.length - 1]!);
            return <path key={m.join()} className="mm-mill" pathLength={1} d={`M${a.x} ${a.y}L${b.x} ${b.y}`} />;
          })}
          {v.owners.map((owner, i) => {
            if (owner < 0) return null;
            const p = xy(i);
            const isLast = i === last;
            return (
              <g
                key={isLast ? `${i}-${snap.move_count}` : i}
                className={isLast ? (slide ? 'pc-slide' : 'pc-drop') : undefined}
                style={isLast && slide ? { ['--dx' as string]: `${slide.x}px`, ['--dy' as string]: `${slide.y}px` } : undefined}
              >
                <Disc side={side(owner)} cx={p.x} cy={p.y} r={R} />
                {isLast && <circle className="pc-last" cx={p.x + R * 0.78} cy={p.y - R * 0.78} r="5.5" />}
              </g>
            );
          })}
        </g>
        {from !== null && last !== null && <MoveArrow from={xy(from)} to={xy(last)} />}
        {MORRIS_RC.map((_, i) => {
          const p = xy(i);
          const owner = v.owners[i]!;
          const isGoal = goals?.has(i) ?? false;
          const canPlace = targets?.place.has(i) ?? false;
          const canRemove = targets?.remove.has(i) ?? false;
          const canPick = targets?.move.has(i) ?? false;
          const active = isGoal || canPlace || canRemove || canPick;
          const label = [
            pointText(i, locale),
            owner < 0 ? L.pieceEmpty : L.pieceOf(sideName(side(owner), locale)),
            i === last && owner >= 0 ? L.pieceLast : '',
            isGoal ? L.pieceCanGo : canPlace ? L.pieceCanPlace : canRemove ? L.pieceCanRemove : i === selected ? L.pieceSelected : canPick ? L.pieceCanSelect : '',
          ];
          return (
            <g
              key={i}
              data-cell={i}
              className={`pc-cell${active ? ' is-active' : ''}${i === selected ? ' is-selected' : ''}`}
              role="button"
              tabIndex={i === tabCell ? 0 : -1}
              aria-label={label.filter(Boolean).join(', ')}
              aria-pressed={canPick ? i === selected : undefined}
              aria-disabled={active ? undefined : 'true'}
              onClick={() => choose(i)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <circle className="pc-hit" cx={p.x} cy={p.y} r={34} />
              {(canPlace || isGoal) && <Disc side={side(seat)} cx={p.x} cy={p.y} r={R} className="pc-ghost" />}
              {isGoal && <circle className="pc-goal" cx={p.x} cy={p.y} r="10" />}
              {canPick && <circle className="pc-ring" cx={p.x} cy={p.y} r={R + 5} />}
              {canRemove && (
                <>
                  <circle className="pc-ring is-remove" cx={p.x} cy={p.y} r={R + 5} />
                  <CrossBadge x={p.x} y={p.y} />
                </>
              )}
            </g>
          );
        })}
      </svg>
      {v.hand[0] + v.hand[1] > 0 && (
        <div className="mm-trays" aria-hidden="true">
          {v.hand.map((n, p) => (
            <div key={p} className={`mm-tray${p === seat ? ' is-turn' : ''}`}>
              {Array.from({ length: n }, (_, k) => (
                <svg key={k} width="20" height="20" viewBox="0 0 20 20" focusable="false">
                  <Disc side={side(p)} cx={10} cy={10} r={8.5} />
                </svg>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
