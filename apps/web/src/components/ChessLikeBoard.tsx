/**
 * Bàn Cờ vua, Shatranj, Makruk (8×8 ô) và Cờ tướng (90 giao điểm, có sông và cung). Chọn quân có viền tím rồi chọn đích; tốt tới hàng cuối
 * thì chọn quân phong cấp ở khung ngay dưới ô đến. Quân đi được, đích và vua bị chiếu đều lấy từ engine.
 */
import MoveArrow from './play/MoveArrow';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Chessman from './play/Chessman';
import NearCell from './play/NearCell';
import Icon from './ui/Icon';
import { CrossBadge } from './play/Disc';
import GridMarks from './play/GridMarks';
import { movePath, pieceName, PROMOTE_INTO, squareText, takenPiece, type ChessLikeId, type ChessLikeTargets } from '../engine/chessLike';
import { isDarkSquare } from '../engine/draughts';
import type { Move } from '../engine/EngineClient';
import { capitalize } from '../engine/ludo';
import { sideName, sideOf } from '../engine/sides';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  game: ChessLikeId;
  snap: Snapshot;
  /** Trạng thái ngay trước nước cuối, để vẽ quân vừa bị ăn; null ở đầu ván. */
  prev: Snapshot | null;
  lastMove: Move | null;
  targets: ChessLikeTargets | null;
  onMove: (move: Move) => void;
  locale?: Locale;
}

const PAD = 24;
const EDGE = 4;

export default function ChessLikeBoard({ game, snap, prev, lastMove, targets, onMove, locale = 'vi' }: Props) {
  const L = play[locale];
  const { rows, cols, cells } = snap.board;
  const points = game === 'xiangqi';
  /** Bàn Shatranj và Makruk không tô ô đậm nhạt. */
  const plain = game === 'shatranj' || game === 'makruk';
  const S = 528 / cols;
  const R = S * (points ? 0.41 : 0.42);
  const width = cols * S + PAD + EDGE;
  const height = rows * S + PAD + EDGE;
  const at = (cell: number) => ({ x: PAD + ((cell % cols) + 0.5) * S, y: PAD + (Math.floor(cell / cols) + 0.5) * S });
  const side = (seat: number) => sideOf(game, seat)!;
  const root = useRef<SVGSVGElement>(null);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  /** Ô đến của tốt đang chờ chọn quân phong cấp. */
  const [promoting, setPromoting] = useState<number | null>(null);
  useEffect(() => {
    setPicked(null);
    setPromoting(null);
  }, [snap]);
  useEffect(() => {
    if (promoting !== null) firstChoice.current?.focus();
  }, [promoting]);
  const only = targets?.size === 1 ? targets.keys().next().value! : null;
  const selected = picked !== null && targets?.has(picked) ? picked : only;
  const goals = selected !== null ? targets!.get(selected)! : null;
  const choices = promoting !== null ? (goals?.get(promoting) ?? []) : [];

  const last = lastMove ? movePath(lastMove) : null;
  const taken = prev && last ? takenPiece(prev, snap) : null;
  const check = snap.royal?.check ?? null;
  const tabCell = selected ?? last?.to ?? targets?.keys().next().value ?? 0;

  function focusCell(cell: number) {
    root.current?.querySelector<SVGGElement>(`[data-cell="${cell}"]`)?.focus();
  }

  function choose(cell: number) {
    const moves = goals?.get(cell);
    if (moves) {
      if (moves.length === 1) onMove(moves[0]!);
      else setPromoting(cell);
      return;
    }
    setPromoting(null);
    if (targets?.has(cell)) setPicked(cell === picked ? null : cell);
  }

  function cancelPromotion() {
    if (promoting !== null) focusCell(promoting);
    setPromoting(null);
  }

  function promote(move: Move) {
    // Trả focus về bàn trước khi hàng nút biến mất.
    if (promoting !== null) focusCell(promoting);
    onMove(move);
  }

  function onKey(e: KeyboardEvent<SVGGElement>, cell: number) {
    const dirs: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const [r, c] = [Math.floor(cell / cols), cell % cols];
    if (e.key === 'Enter' || e.key === ' ') choose(cell);
    else if (e.key === 'Escape' && picked !== null) {
      focusCell(picked);
      setPicked(null);
      setPromoting(null);
    } else if (e.key === 'Home' || e.key === 'End') focusCell(r * cols + (e.key === 'Home' ? 0 : cols - 1));
    else if (dirs[e.key]) {
      const [nr, nc] = [r + dirs[e.key]![0], c + dirs[e.key]![1]];
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) focusCell(nr * cols + nc);
    } else return;
    e.preventDefault();
  }

  return (
    <div className="near-host">
      <div className="board-wrap sow-wrap">
      <svg ref={root} className="board pc-board" viewBox={`0 0 ${width} ${height}`} width={width} role="group" aria-label={L.chessLikeBoard[game]}>
        <g aria-hidden="true">
          <rect className="board-paper" x={PAD} y={PAD} width={cols * S} height={rows * S} />
          {plain && <path className="mm-lines" d={Array.from({ length: cols - 1 }, (_, i) => `M${PAD + (i + 1) * S} ${PAD}v${rows * S}M${PAD} ${PAD + (i + 1) * S}h${cols * S}`).join('')} />}
          {points ? <XiangqiLines at={at} river={L.river} /> : !plain && cells.map((_, i) => isDarkSquare(i) && <rect key={i} className="dr-dark" x={at(i).x - S / 2} y={at(i).y - S / 2} width={S} height={S} />)}
          {last &&
            (points ? (
              <circle className="pc-from" cx={at(last.from).x} cy={at(last.from).y} r={R * 0.62} />
            ) : (
              <rect className="pc-from-square" x={at(last.from).x - S / 2 + 3} y={at(last.from).y - S / 2 + 3} width={S - 6} height={S - 6} />
            ))}
          {check !== null &&
            (points ? (
              <circle className="pc-check" cx={at(check).x} cy={at(check).y} r={S * 0.49} />
            ) : (
              <rect className="pc-check" x={at(check).x - S / 2 + 1.5} y={at(check).y - S / 2 + 1.5} width={S - 3} height={S - 3} />
            ))}
          <rect className="board-frame" x={PAD} y={PAD} width={cols * S} height={rows * S} />
        </g>
        <GridMarks n={cols} rows={rows} size={S} pad={PAD} {...(points ? {} : { colLabel: (i: number) => 'abcdefgh'[i]!, rowLabel: (i: number) => String(8 - i) })} />
        <g aria-hidden="true">
          {taken && (
            <g key={`t${snap.move_count}`} className="dr-taken">
              <Chessman game={game} piece={taken.piece} side={side(taken.owner)} cx={at(taken.cell).x} cy={at(taken.cell).y} r={R} />
            </g>
          )}
          {cells.map((cell, i) => {
            if (!cell) return null;
            const p = at(i);
            const isLast = i === last?.to;
            return (
              <g
                key={isLast ? `${i}-${snap.move_count}` : i}
                className={isLast ? 'pc-slide' : undefined}
                style={isLast ? { ['--dx' as string]: `${at(last!.from).x - p.x}px`, ['--dy' as string]: `${at(last!.from).y - p.y}px` } : undefined}
              >
                <Chessman game={game} piece={cell.piece} side={side(cell.owner)} cx={p.x} cy={p.y} r={R} />
                {isLast && <circle className="pc-last" cx={p.x + S * 0.38} cy={p.y - S * 0.38} r="5.5" />}
              </g>
            );
          })}
        </g>
        {last && <MoveArrow from={at(last.from)} to={at(last.to)} />}
        {cells.map((cell, i) => {
          const p = at(i);
          const moves = goals?.get(i);
          const action = moves?.[0]!.action;
          const canPick = targets?.has(i) ?? false;
          const label = [
            squareText(game, i, locale),
            cell ? L.chessPiece(pieceName(game, cell.piece, locale), sideName(side(cell.owner), locale)) : L.pieceEmpty,
            i === last?.to ? L.pieceLast : '',
            i === check ? L.inCheck : '',
            action === 'castle' ? L.pieceCanCastle : action === 'en_passant' ? L.pieceCanEnPassant : moves ? (cell ? L.pieceCanTake : L.pieceCanGo) : '',
            i === selected ? L.pieceSelected : canPick ? L.pieceCanSelect : '',
          ];
          return (
            <g
              key={i}
              data-cell={i}
              className={`pc-cell${moves || canPick ? ' is-active' : ''}${i === selected ? ' is-selected' : ''}`}
              role="button"
              tabIndex={i === tabCell ? 0 : -1}
              aria-label={!points ? label.filter(Boolean).join(', ') : capitalize(label.filter(Boolean).join(', '))}
              aria-pressed={canPick ? i === selected : undefined}
              aria-disabled={moves || canPick ? undefined : 'true'}
              onClick={() => choose(i)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <rect className="pc-hit" x={p.x - S / 2 + 1.5} y={p.y - S / 2 + 1.5} width={S - 3} height={S - 3} />
              {moves && !cell && <circle className="pc-goal" cx={p.x} cy={p.y} r="10" />}
              {canPick && (points ? <circle className="pc-ring" cx={p.x} cy={p.y} r={R + 4} /> : <rect className="pc-ring" x={p.x - S / 2 + 4} y={p.y - S / 2 + 4} width={S - 8} height={S - 8} rx="6" />)}
              {moves && cell && <CrossBadge x={p.x + S * 0.3} y={p.y + S * 0.3} />}
            </g>
          );
        })}
      </svg>
      </div>
      {choices.length > 0 && (
        <NearCell
          anchor={() => root.current?.querySelector(`[data-cell="${promoting}"]`)}
          role="group"
          aria-label={L.promoteTitle}
          onKeyDown={(e) => {
            if (e.key === 'Escape') cancelPromotion();
          }}
        >
          {choices.map((m, k) => {
            const piece = PROMOTE_INTO[Number(m.args['into'])]!;
            const text = L.promoteTo(pieceName(game, piece, locale));
            return (
              <button key={piece} ref={k === 0 ? firstChoice : undefined} type="button" className="btn near-btn" title={text} onClick={() => promote(m)}>
                <svg width="34" height="34" viewBox="-20 -20 40 40" aria-hidden="true" focusable="false">
                  <Chessman game={game} piece={piece} side={side(snap.current_player ?? 0)} cx={0} cy={0} r={20} />
                </svg>
                <span className="sr-only">{text}</span>
              </button>
            );
          })}
          <button type="button" className="btn near-btn" title={L.promoteCancel} onClick={cancelPromotion}>
            <Icon name="close" size={18} />
            <span className="sr-only">{L.promoteCancel}</span>
          </button>
        </NearCell>
      )}
    </div>
  );
}

/** Đường kẻ bàn Cờ tướng: cột đứt ở sông (trừ hai cột biên), đường chéo trong hai cung. */
function XiangqiLines({ at, river }: { at: (cell: number) => { x: number; y: number }; river: string }) {
  const line = (r1: number, c1: number, r2: number, c2: number) => {
    const [a, b] = [at(r1 * 9 + c1), at(r2 * 9 + c2)];
    return `M${a.x} ${a.y}L${b.x} ${b.y}`;
  };
  const rows = Array.from({ length: 10 }, (_, r) => line(r, 0, r, 8));
  const cols = Array.from({ length: 9 }, (_, c) => (c === 0 || c === 8 ? line(0, c, 9, c) : line(0, c, 4, c) + line(5, c, 9, c)));
  const palaces = [0, 7].map((r) => line(r, 3, r + 2, 5) + line(r, 5, r + 2, 3));
  const riverY = (at(4 * 9).y + at(5 * 9).y) / 2;
  return (
    <>
      <path className="mm-lines" d={[...rows, ...cols, ...palaces].join('')} />
      {/* Giữa hai cột, để quân đứng ở bờ sông không che chữ */}
      {[2, 5].map((c) => (
        <text key={c} className="xq-river" x={(at(c).x + at(c + 1).x) / 2} y={riverY} dominantBaseline="central" textAnchor="middle">{river}</text>
      ))}
    </>
  );
}
