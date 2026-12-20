import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Locale } from '../i18n';
import type { Move } from '../engine/EngineClient';
import {
  cellRC,
  GOAL,
  GRID,
  pieceName,
  placeText,
  RING_RC,
  SAFE_CELLS,
  START_CELLS,
  trackCell,
  YARD_ORIGIN,
  yardSpot,
} from '../engine/ludo';
import type { PieceSnapshot, Snapshot } from '../engine/WasmEngine';

/** Một nước người chơi chọn được: ngựa nào, đi tới đâu (engine đã tính sẵn state sau nước). */
export interface PieceOption {
  piece: number;
  move: Move;
  /** Progress sau nước đi. */
  to: number;
  /** Mô tả ngắn, ví dụ "tới ô 18, đá ngựa xanh lá số 1 về chuồng". */
  note: string;
}

export interface LudoBoardProps {
  snap: Snapshot;
  /** Lựa chọn của người đang đi (rỗng nếu không phải lượt người hoặc chưa gieo). */
  options: readonly PieceOption[];
  onChoose: (move: Move) => void;
  /** Ô an toàn có tác dụng (tham số `safe_cells`). */
  safeCells: boolean;
  /** Ngựa vừa đi (để đánh dấu). */
  lastPiece: { owner: number; index: number } | null;
  locale?: Locale;
}

/** Đơn vị vẽ của một ô; SVG co giãn theo `viewBox`. */
const S = 40;
const P = ['var(--p1)', 'var(--p2)', 'var(--p3)', 'var(--p4)'];

/** Ký hiệu của ghế (vẽ bằng màu nền lên quân): tròn, vuông, tam giác, thoi. */
export function SeatSymbol({ seat, cx, cy, r, className }: { seat: number; cx: number; cy: number; r: number; className?: string }) {
  switch (seat) {
    case 0:
      return <circle className={className} cx={cx} cy={cy} r={r * 0.8} />;
    case 1:
      return <rect className={className} x={cx - r * 0.75} y={cy - r * 0.75} width={r * 1.5} height={r * 1.5} />;
    case 2:
      return <path className={className} d={`M${cx} ${cy - r}L${cx + r * 0.95} ${cy + r * 0.7}L${cx - r * 0.95} ${cy + r * 0.7}Z`} />;
    default:
      return <path className={className} d={`M${cx} ${cy - r}L${cx + r} ${cy}L${cx} ${cy + r}L${cx - r} ${cy}Z`} />;
  }
}

/** Mảnh ghép quân: tâm (đơn vị ô) theo progress, chồng nhiều quân trong một ô thì xếp lệch. */
function layout(pieces: readonly PieceSnapshot[]) {
  const groups = new Map<string, PieceSnapshot[]>();
  const base = (p: PieceSnapshot): readonly [number, number] => {
    if (p.progress < 0) return yardSpot(p.owner, p.index);
    const [r, c] = cellRC(trackCell(p.owner, p.progress)!);
    return [r + 0.5, c + 0.5];
  };
  for (const p of pieces) {
    const [r, c] = base(p);
    const key = `${r},${c}`;
    const g = groups.get(key) ?? [];
    g.push(p);
    groups.set(key, g);
  }
  const out = new Map<string, { x: number; y: number; scale: number }>();
  for (const [key, g] of groups) {
    const [r, c] = key.split(',').map(Number) as [number, number];
    const n = g.length;
    g.forEach((p, i) => {
      const off = n === 1 ? [0, 0] : [((i % 2) - 0.5) * 0.42, (Math.floor(i / 2) - (n > 2 ? 0.5 : 0)) * 0.42];
      out.set(`${p.owner}:${p.index}`, { x: (c + off[0]!) * S, y: (r + off[1]!) * S, scale: n === 1 ? 1 : 0.7 });
    });
  }
  return out;
}

export function pieceLabel(p: PieceSnapshot, option: PieceOption | undefined, active: boolean, last: boolean, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const parts = [`${pieceName(p.owner, p.index, locale)}, ${placeText(p.progress, locale)}`];
  if (last) parts.push(en ? 'just moved' : 'vừa đi');
  if (option) parts.push(en ? `can move: ${option.note}` : `đi được ${option.note}`);
  else if (active && !p.finished) parts.push(en ? 'cannot move with this roll' : 'không đi được với số này');
  return parts.join(', ');
}

export default function LudoBoard({ snap, options, onChoose, safeCells, lastPiece, locale = 'vi' }: LudoBoardProps) {
  const root = useRef<SVGSVGElement>(null);
  const [preview, setPreview] = useState<PieceOption | null>(null);
  const pieces = snap.pieces ?? [];
  const seatToMove = snap.current_player;
  const pos = useMemo(() => layout(pieces), [pieces]);
  const byPiece = new Map(options.map((o) => [o.piece, o]));
  const movable = options.map((o) => o.piece);
  const players = snap.players;

  function focusPiece(index: number) {
    root.current?.querySelector<SVGGElement>(`[data-piece="${seatToMove}:${index}"]`)?.focus();
  }

  function onKey(e: KeyboardEvent<SVGGElement>, p: PieceSnapshot) {
    const opt = p.owner === seatToMove ? byPiece.get(p.index) : undefined;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (opt) onChoose(opt.move);
      return;
    }
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir || movable.length < 2) return;
    e.preventDefault();
    const at = movable.indexOf(p.index);
    focusPiece(movable[(at + dir + movable.length) % movable.length]!);
  }

  const cellRect = (r: number, c: number, className: string, key: string, style?: React.CSSProperties) => (
    <rect key={key} className={className} x={c * S} y={r * S} width={S} height={S} style={style} />
  );
  const previewCell = preview && seatToMove !== null ? trackCell(seatToMove, preview.to) : null;

  return (
    <div className="board-wrap ludo-wrap">
      <svg
        ref={root}
        className="board ludo"
        viewBox={`-4 -4 ${GRID * S + 8} ${GRID * S + 8}`}
        role="group"
        aria-label={locale === 'en' ? `Ludo board, ${players} players` : `Bàn cờ cá ngựa ${players} người`}
      >
        <rect className="board-paper" x={0} y={0} width={GRID * S} height={GRID * S} />
        {/* Chuồng */}
        {YARD_ORIGIN.map(([r, c], seat) => (
          <g key={`yard${seat}`} className={seat < players ? 'yard' : 'yard is-empty'} style={{ ['--seat' as string]: P[seat] }}>
            <rect className="yard-box" x={c * S + 4} y={r * S + 4} width={6 * S - 8} height={6 * S - 8} rx={10} />
            {[0, 1, 2, 3].map((i) => {
              const [yr, yc] = yardSpot(seat, i);
              return <circle key={i} className="yard-spot" cx={yc * S} cy={yr * S} r={S * 0.42} />;
            })}
          </g>
        ))}
        {/* Vòng chung */}
        {RING_RC.map(([r, c], cell) => {
          const startSeat = START_CELLS.indexOf(cell);
          return cellRect(r, c, startSeat >= 0 && startSeat < players ? 'track-cell is-start' : 'track-cell', `ring${cell}`, startSeat >= 0 ? { ['--seat' as string]: P[startSeat] } : undefined);
        })}
        {safeCells &&
          SAFE_CELLS.filter((cell) => !START_CELLS.includes(cell)).map((cell) => {
            const [r, c] = RING_RC[cell]!;
            const cx = c * S + S / 2;
            const cy = r * S + S / 2;
            const pts = Array.from({ length: 10 }, (_, i) => {
              const a = (Math.PI / 5) * i - Math.PI / 2;
              const rr = i % 2 === 0 ? S * 0.3 : S * 0.13;
              return `${cx + rr * Math.cos(a)},${cy + rr * Math.sin(a)}`;
            }).join(' ');
            return <polygon key={`safe${cell}`} className="safe-mark" points={pts} />;
          })}
        {/* Cột về đích */}
        {[0, 1, 2, 3].map((seat) =>
          [0, 1, 2, 3, 4].map((step) => {
            const [r, c] = cellRC(52 + 6 * seat + step);
            return cellRect(r, c, seat < players ? 'home-cell' : 'track-cell', `home${seat}-${step}`, { ['--seat' as string]: P[seat] });
          }),
        )}
        {/* Tâm: bốn tam giác đích */}
        {[0, 1, 2, 3].map((seat) => {
          const m = 7.5 * S;
          const a = 6 * S;
          const b = 9 * S;
          const tri = [
            `${a},${a} ${a},${b} ${m},${m}`,
            `${a},${a} ${b},${a} ${m},${m}`,
            `${b},${a} ${b},${b} ${m},${m}`,
            `${a},${b} ${b},${b} ${m},${m}`,
          ][seat];
          return <polygon key={`goal${seat}`} className={seat < players ? 'goal' : 'goal is-empty'} points={tri} style={{ ['--seat' as string]: P[seat] }} />;
        })}
        {previewCell !== null && (() => {
          const [r, c] = cellRC(previewCell);
          return <rect className="ludo-preview" x={c * S + 3} y={r * S + 3} width={S - 6} height={S - 6} rx={6} />;
        })()}
        <rect className="board-frame" x={0} y={0} width={GRID * S} height={GRID * S} />
        {/* Quân */}
        {pieces.map((p) => {
          const at = pos.get(`${p.owner}:${p.index}`)!;
          const mine = p.owner === seatToMove;
          const opt = mine ? byPiece.get(p.index) : undefined;
          const last = !!lastPiece && lastPiece.owner === p.owner && lastPiece.index === p.index;
          const r = S * 0.36 * at.scale;
          const firstMovable = movable[0] === p.index && mine;
          return (
            <g
              key={`${p.owner}:${p.index}`}
              data-piece={`${p.owner}:${p.index}`}
              className={`piece${opt ? ' can-move' : ''}${last ? ' is-last' : ''}`}
              role="button"
              tabIndex={opt ? (firstMovable ? 0 : -1) : -1}
              aria-label={pieceLabel(p, opt, mine && options.length > 0, last, locale)}
              aria-disabled={opt ? undefined : 'true'}
              style={{ ['--seat' as string]: P[p.owner] }}
              onClick={() => opt && onChoose(opt.move)}
              onKeyDown={(e) => onKey(e, p)}
              onFocus={() => opt && setPreview(opt)}
              onBlur={() => setPreview(null)}
              onPointerEnter={() => opt && setPreview(opt)}
              onPointerLeave={() => setPreview(null)}
            >
              <circle className="piece-hit" cx={at.x} cy={at.y} r={S * 0.5} />
              {opt && <circle className="piece-ring" cx={at.x} cy={at.y} r={r + 5} />}
              <circle className="piece-body" cx={at.x} cy={at.y} r={r} />
              <SeatSymbol seat={p.owner} cx={at.x} cy={at.y} r={r * 0.5} className="piece-symbol" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export const LUDO_GOAL = GOAL;
