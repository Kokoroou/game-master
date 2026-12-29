/**
 * Bàn của Alquerque, Fanorona, Cáo và ngỗng, Cờ hổ và dê (giao điểm kẻ mực) và Tafl (bàn 11×11 ô). Bấm quân có viền tím
 * rồi bấm đích; Cờ hổ và dê đặt dê bằng cách bấm điểm trống. Mọi nước lấy từ nước hợp lệ của engine.
 */
import MoveArrow from './play/MoveArrow';
import NearCell from './play/NearCell';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Disc, { CrossBadge } from './play/Disc';
import GridMarks, { columnLetter } from './play/GridMarks';
import type { Move } from '../engine/EngineClient';
import { HUNT_SIZE, huntCells, huntDoomed, huntLanding, huntLinks, huntNext, huntPath, huntTaken, onPoints, TAFL_CORNERS, TAFL_THRONE, type HuntGameId, type HuntTargets } from '../engine/hunt';
import { capitalize } from '../engine/ludo';
import { cellText } from '../engine/mnk';
import { sideName, sideOf } from '../engine/sides';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  game: HuntGameId;
  snap: Snapshot;
  /** Trạng thái ngay trước nước cuối, để vẽ quân vừa bị ăn; null ở đầu ván. */
  prev: Snapshot | null;
  lastMove: Move | null;
  targets: HuntTargets | null;
  onMove: (move: Move) => void;
  locale?: Locale;
}

const PAD = 24;
const EDGE = 4;

export default function HuntBoard({ game, snap, prev, lastMove, targets, onMove, locale = 'vi' }: Props) {
  const L = play[locale];
  const { rows, cols } = HUNT_SIZE[game];
  const points = onPoints(game);
  const S = 528 / cols;
  const R = S * (points ? 0.32 : 0.38);
  const [width, height] = [cols * S + PAD + EDGE, rows * S + PAD + EDGE];
  const cells = huntCells(game);
  const at = (cell: number) => ({ x: PAD + ((cell % cols) + 0.5) * S, y: PAD + (Math.floor(cell / cols) + 0.5) * S });
  const side = (seat: number) => sideOf(game, seat)!;
  const root = useRef<SVGSVGElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  /** Fanorona: điểm đến ăn được cả hai cách, đang chờ người chơi chọn. */
  const [choosing, setChoosing] = useState<number | null>(null);
  useEffect(() => {
    setPicked(null);
    setChoosing(null);
  }, [snap]);
  useEffect(() => {
    if (choosing !== null) firstChoice.current?.focus();
  }, [choosing]);

  // Chỉ một quân đi được (con cáo, quân đang ăn tiếp) thì chọn sẵn quân đó.
  const only = targets?.moves.size === 1 ? targets.moves.keys().next().value! : null;
  const selected = picked !== null && targets?.moves.has(picked) ? picked : only;
  const goals = selected !== null ? targets!.moves.get(selected)! : null;
  const choices = choosing !== null ? (goals?.get(choosing) ?? []) : [];
  const shown = choosing !== null ? choices : goals ? [...goals.values()].flat() : [];
  const doomed = new Set(shown.flatMap((m) => huntDoomed(game, snap, m)));

  const last = lastMove ? huntPath(game, lastMove) : null;
  const landing = lastMove ? huntLanding(game, lastMove) : null;
  const taken = prev && lastMove ? huntTaken(prev, snap) : [];
  const tabCell = selected ?? landing ?? targets?.moves.keys().next().value ?? targets?.places.keys().next().value ?? cells[0]!;

  function focusCell(cell: number) {
    root.current?.querySelector<SVGGElement>(`[data-cell="${cell}"]`)?.focus();
  }

  function choose(cell: number) {
    const place = targets?.places.get(cell);
    const moves = goals?.get(cell);
    if (place) onMove(place);
    else if (moves?.length === 1) onMove(moves[0]!);
    else if (moves) setChoosing(cell);
    else if (targets?.moves.has(cell)) {
      setChoosing(null);
      setPicked(cell === picked ? null : cell);
    }
  }

  function cancelChoice() {
    const cell = choosing;
    setChoosing(null);
    if (cell !== null) focusCell(cell);
  }

  function onKey(e: KeyboardEvent<SVGGElement>, cell: number) {
    const dirs: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (e.key === 'Enter' || e.key === ' ') choose(cell);
    else if (e.key === 'Escape' && choosing !== null) cancelChoice();
    else if (e.key === 'Escape' && picked !== null) {
      focusCell(picked);
      setPicked(null);
    } else if (e.key === 'Home' || e.key === 'End') {
      const inRow = cells.filter((c) => Math.floor(c / cols) === Math.floor(cell / cols));
      focusCell(inRow[e.key === 'Home' ? 0 : inRow.length - 1]!);
    } else if (dirs[e.key]) {
      const next = huntNext(game, cell, ...dirs[e.key]!);
      if (next !== null) focusCell(next);
    } else return;
    e.preventDefault();
  }

  return (
    <div className="near-host">
      <div className="board-wrap sow-wrap">
      <svg ref={root} className="board pc-board" viewBox={`0 0 ${width} ${height}`} width={width} role="group" aria-label={L.huntBoard[game]}>
        <g aria-hidden="true">
          <rect className="board-paper" x={PAD} y={PAD} width={cols * S} height={rows * S} />
          {points ? (
            <>
              <path className="mm-lines" d={huntLinks(game).map(([a, b]) => `M${at(a).x} ${at(a).y}L${at(b).x} ${at(b).y}`).join('')} />
              {cells.map((i) => (
                <circle key={i} className="mm-point" cx={at(i).x} cy={at(i).y} r="5" />
              ))}
              {last && <circle className="pc-from" cx={at(last.from).x} cy={at(last.from).y} r={R * 0.62} />}
            </>
          ) : (
            <>
              {[TAFL_THRONE, ...TAFL_CORNERS].map((i) => {
                const { x, y } = at(i);
                const h = S / 2 - 5;
                return (
                  <g key={i}>
                    <rect className="dr-dark" x={x - S / 2} y={y - S / 2} width={S} height={S} />
                    <path className="hn-mark" d={`M${x - h} ${y - h}L${x + h} ${y + h}M${x + h} ${y - h}L${x - h} ${y + h}`} />
                  </g>
                );
              })}
              <path className="hn-grid" d={Array.from({ length: cols - 1 }, (_, k) => PAD + (k + 1) * S).map((p) => `M${p} ${PAD}V${PAD + rows * S}M${PAD} ${p}H${PAD + cols * S}`).join('')} />
              {last && <rect className="pc-from-square" x={at(last.from).x - S / 2 + 3} y={at(last.from).y - S / 2 + 3} width={S - 6} height={S - 6} />}
            </>
          )}
          <rect className="board-frame" x={PAD} y={PAD} width={cols * S} height={rows * S} />
        </g>
        <GridMarks n={cols} rows={rows} size={S} pad={PAD} colLabel={columnLetter} />
        <g aria-hidden="true">
          {taken.map((i) => {
            const piece = prev!.board.cells[i]!;
            return (
              <g key={`t${i}-${snap.move_count}`} className="dr-taken">
                <Disc side={side(piece.owner)} king={piece.piece === 'king'} cx={at(i).x} cy={at(i).y} r={R} />
              </g>
            );
          })}
          {snap.board.cells.map((piece, i) => {
            if (!piece) return null;
            const p = at(i);
            const isLast = i === landing;
            return (
              <g
                key={isLast ? `${i}-${snap.move_count}` : i}
                className={isLast && last ? 'pc-slide' : undefined}
                style={isLast && last ? { ['--dx' as string]: `${at(last.from).x - p.x}px`, ['--dy' as string]: `${at(last.from).y - p.y}px` } : undefined}
              >
                <Disc side={side(piece.owner)} king={piece.piece === 'king'} cx={p.x} cy={p.y} r={R} />
                {isLast && <circle className="pc-last" cx={p.x + R * 0.92} cy={p.y - R * 0.92} r="5.5" />}
              </g>
            );
          })}
        </g>
        {last && <MoveArrow from={at(last.from)} to={at(last.to)} />}
        {cells.map((i) => {
          const p = at(i);
          const piece = snap.board.cells[i];
          const goal = targets?.places.has(i) || (goals?.has(i) ?? false);
          const captures = goals?.get(i)?.some((m) => huntDoomed(game, snap, m).length > 0) ?? false;
          const canPick = targets?.moves.has(i) ?? false;
          const label = [
            capitalize(cellText(i, cols, locale)),
            game === 'tafl' && i === TAFL_THRONE ? L.huntThrone : game === 'tafl' && TAFL_CORNERS.includes(i) ? L.huntCorner : '',
            piece ? (piece.piece === 'king' ? L.kingOf : L.pieceOf)(sideName(side(piece.owner), locale)) : L.pieceEmpty,
            i === landing ? L.pieceLast : '',
            targets?.places.has(i) ? L.huntPlaceHere : goal ? (captures ? L.huntCapture : L.pieceCanGo) : i === selected ? L.pieceSelected : canPick ? L.pieceCanSelect : '',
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
              {points ? <circle className="pc-hit" cx={p.x} cy={p.y} r={S * 0.45} /> : <rect className="pc-hit" x={p.x - S / 2 + 1.5} y={p.y - S / 2 + 1.5} width={S - 3} height={S - 3} />}
              {goal && <circle className="pc-goal" cx={p.x} cy={p.y} r={points ? 10 : 8} />}
              {canPick && <circle className="pc-ring" cx={p.x} cy={p.y} r={R + (points ? 4 : 3)} />}
              {doomed.has(i) && <CrossBadge x={p.x} y={p.y} />}
            </g>
          );
        })}
      </svg>
      </div>
      {choices.length > 1 ? (
        <NearCell anchor={() => root.current?.querySelector(`[data-cell="${choosing}"]`)} role="group" aria-label={L.huntChoose} onKeyDown={(e) => e.key === 'Escape' && cancelChoice()}>
          {choices.map((m, k) => (
            <button key={m.action} ref={k === 0 ? firstChoice : undefined} type="button" className="btn" onClick={() => onMove(m)}>
              {(m.action === 'approach' ? L.huntApproach : L.huntWithdraw)(huntDoomed(game, snap, m).length)}
            </button>
          ))}
          <button type="button" className="btn btn-sm" onClick={cancelChoice}>{L.huntCancel}</button>
        </NearCell>
      ) : (
        targets?.stop && (
          <div className="promote-bar">
            <button type="button" className="btn" onClick={() => onMove(targets.stop!)}>{L.huntStop}</button>
          </div>
        )
      )}
    </div>
  );
}
