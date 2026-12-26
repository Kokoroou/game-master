/**
 * Bàn Trò chơi hoàng gia Ur nằm ngang: ghế 0 (đỏ) giữ hàng dưới, ghế 1 (xanh dương) hàng trên, hàng giữa chung. Quân chưa
 * vào bàn đứng bên trái ngoài hàng của mình, quân đã về đích ở bên phải. Quân đi được lấy từ nước hợp lệ của engine.
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import type { Move } from '../engine/EngineClient';
import { capitalize } from '../engine/ludo';
import { movedPiece, racePiece, UR_GOAL, UR_ROSETTES, urPlace, urRC, urTargets } from '../engine/race';
import type { PieceSnapshot, Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';
import { SeatSymbol } from './LudoBoard';

interface Props {
  snap: Snapshot;
  prev: Snapshot | null;
  /** Nước hợp lệ; null khi không tới lượt người chơi trên máy này. */
  legal: readonly Move[] | null;
  onMove: (move: Move) => void;
  locale?: Locale;
}

const S = 72;
const TRAY = 54;
const W = 8 * S;
const H = 3 * S + 2 * TRAY;
const TRAY_R = 15;

/** Hoa thị tám cánh quanh gốc toạ độ. */
const PETALS = Array.from({ length: 8 }, (_, i) => {
  const [a, b, c] = [i - 0.5, i, i + 0.5].map((k) => (Math.PI / 4) * k) as [number, number, number];
  const at = (t: number, r: number) => `${(r * Math.cos(t)).toFixed(1)} ${(r * Math.sin(t)).toFixed(1)}`;
  return `M0 0Q${at(a, 20)} ${at(b, 28)}Q${at(c, 20)} 0 0`;
}).join('');

export default function UrBoard({ snap, prev, legal, onMove, locale = 'vi' }: Props) {
  const L = play[locale];
  const root = useRef<SVGSVGElement>(null);
  const [aim, setAim] = useState<number | null>(null);
  const pieces = snap.pieces ?? [];
  const seat = snap.current_player;
  const targets = legal ? urTargets(legal, snap) : new Map<number, { move: Move; to: number }>();
  const movable = [...targets.keys()];
  const last = movedPiece(prev, snap);
  const per = Math.max(1, pieces.length / 2);
  const corner = (owner: number, progress: number) => {
    const [r, c] = urRC(owner, progress);
    return { x: c * S, y: TRAY + r * S };
  };

  const place = (p: PieceSnapshot) => {
    if (p.progress >= 0 && p.progress < UR_GOAL) {
      const at = corner(p.owner, p.progress);
      return { x: at.x + S / 2, y: at.y + S / 2, r: S * 0.32 };
    }
    const y = p.owner === 0 ? H - TRAY / 2 : TRAY / 2;
    const same = pieces.filter((q) => q.owner === p.owner && q.finished === p.finished && (q.finished || q.progress < 0));
    const i = same.findIndex((q) => q.index === p.index);
    const step = Math.min(38, (W / 2 - 8) / per);
    return { x: p.finished ? W - (i + 0.5) * step : (i + 0.5) * step, y, r: TRAY_R };
  };

  function onKey(e: KeyboardEvent<SVGGElement>, index: number) {
    const target = targets.get(index);
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (target) onMove(target.move);
      return;
    }
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const next = movable[(movable.indexOf(index) + dir + movable.length) % movable.length];
    root.current?.querySelector<SVGGElement>(`[data-piece="${seat}:${next}"]`)?.focus();
  }

  const aimed = aim !== null ? targets.get(aim) : undefined;
  const goalTray = aimed && aimed.to >= UR_GOAL;

  return (
    <div className="board-wrap sow-wrap">
      <svg ref={root} className="board ur-board" viewBox={`-4 -4 ${W + 8} ${H + 8}`} role="group" aria-label={L.urBoard}>
        <g aria-hidden="true">
          {[0, 1].flatMap((owner) =>
            Array.from({ length: UR_GOAL }, (_, progress) => {
              const shared = progress >= 4 && progress < 12;
              if (shared && owner === 1) return null;
              const at = corner(owner, progress);
              const rosette = UR_ROSETTES.includes(progress);
              return (
                <g key={`${owner}-${progress}`} style={shared ? undefined : { ['--seat' as string]: `var(--p${owner + 1})` }}>
                  <rect className={`ur-cell${shared ? '' : ' is-own'}${rosette ? ' is-rosette' : ''}`} x={at.x + 2} y={at.y + 2} width={S - 4} height={S - 4} rx={6} />
                  {rosette ? (
                    <path className="ur-rosette" d={PETALS} transform={`translate(${at.x + S / 2} ${at.y + S / 2})`} />
                  ) : (
                    <text className="race-number" x={at.x + 9} y={at.y + 20}>{progress + 1}</text>
                  )}
                </g>
              );
            }),
          )}
          {aimed && !goalTray && seat !== null && (() => {
            const at = corner(seat, aimed.to);
            return <rect className="ludo-preview" x={at.x + 6} y={at.y + 6} width={S - 12} height={S - 12} rx={6} />;
          })()}
          {goalTray && <rect className="ludo-preview" x={W / 2 + 4} y={(seat === 0 ? H - TRAY : 0) + 4} width={W / 2 - 8} height={TRAY - 8} rx={6} />}
        </g>
        {pieces.map((p) => {
          const at = place(p);
          const target = p.owner === seat ? targets.get(p.index) : undefined;
          const isLast = last?.owner === p.owner && last.index === p.index;
          const label = [
            capitalize(racePiece(p.owner, p.index, locale)),
            urPlace(p.progress, locale),
            target ? `${L.pieceCanSelect}: ${L.noteTo(urPlace(target.to, locale))}` : '',
          ].filter(Boolean).join(', ');
          return (
            <g
              key={`${p.owner}:${p.index}`}
              data-piece={`${p.owner}:${p.index}`}
              className={`piece${target ? ' can-move' : ''}${isLast ? ' is-last' : ''}`}
              style={{ ['--seat' as string]: `var(--p${p.owner + 1})` }}
              role={target ? 'button' : 'img'}
              tabIndex={target ? (movable[0] === p.index ? 0 : -1) : undefined}
              aria-label={label}
              onClick={target && (() => { setAim(null); onMove(target.move); })}
              onKeyDown={target && ((e) => onKey(e, p.index))}
              onFocus={target && (() => setAim(p.index))}
              onBlur={target && (() => setAim(null))}
              onPointerEnter={target && (() => setAim(p.index))}
              onPointerLeave={target && (() => setAim(null))}
            >
              <circle className="piece-hit" cx={at.x} cy={at.y} r={at.r + 9} />
              {target && <circle className="piece-ring" cx={at.x} cy={at.y} r={at.r + 4} />}
              <circle className="piece-body" cx={at.x} cy={at.y} r={at.r} />
              <SeatSymbol seat={p.owner} cx={at.x} cy={at.y} r={at.r * 0.5} className="piece-symbol" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
