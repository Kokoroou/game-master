import { SeatSymbol } from '../LudoBoard';
import { sideOf } from '../../engine/sides';
import { isGridGame, type GameId } from '../../engine/specs';
import { SideIcon } from './Disc';

export function MarkIcon({ value }: { value: number }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      {value === 0 ? (
        <path d="M4 4l10 10M14 4L4 14" stroke="var(--p1)" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      ) : (
        <circle cx="9" cy="9" r="5.5" stroke="var(--p2)" strokeWidth="2.5" fill="none" />
      )}
    </svg>
  );
}

export function SeatIcon({ seat }: { seat: number }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false" className="seat-icon" style={{ ['--seat' as string]: `var(--p${seat + 1})` }}>
      <circle className="piece-body" cx="9" cy="9" r="8" />
      <SeatSymbol seat={seat} cx={9} cy={9} r={4} className="piece-symbol" />
    </svg>
  );
}

export function seatSymbol(g: GameId, p: number) {
  const side = sideOf(g, p);
  if (side) return <SideIcon side={side} />;
  return isGridGame(g) ? <MarkIcon value={p} /> : <SeatIcon seat={p} />;
}

/** Bàn kẻ `n`×`n` ô (cỡ bàn caro); bàn lớn chỉ vẽ tới mức còn nhìn ra ô. */
export function GridIcon({ n }: { n: number }) {
  const cells = Math.min(n, 8);
  const lines = Array.from({ length: cells - 1 }, (_, i) => (3 + ((i + 1) * 18) / cells).toFixed(2));
  return (
    <svg className="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={cells > 4 ? 1 : 1.5} aria-hidden="true" focusable="false">
      <path d={`M3 3h18v18H3z${lines.map((x) => `M${x} 3v18M3 ${x}h18`).join('')}`} />
    </svg>
  );
}

/** Một tới bốn mũi tên: tốc độ ván. */
export function SpeedIcon({ n }: { n: number }) {
  const gap = n > 3 ? 5 : 6;
  const x0 = 12 - (n * gap + 1) / 2;
  return (
    <svg className="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={Array.from({ length: n }, (_, i) => `M${x0 + i * gap} 6l${gap} 6-${gap} 6`).join('')} />
    </svg>
  );
}

/** Biểu tượng nét đơn 20×20 (đường `d` vẽ bằng currentColor). */
export function StepIcon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d={d} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}
