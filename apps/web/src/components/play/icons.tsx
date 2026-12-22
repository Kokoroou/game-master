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

/** Biểu tượng nét đơn 20×20 (đường `d` vẽ bằng currentColor). */
export function StepIcon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d={d} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

export const ICON = {
  plus: 'M10 4v12M4 10h12',
  gear: 'M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM10 2v2.5M10 15.5V18M2 10h2.5M15.5 10H18M4.3 4.3l1.8 1.8M13.9 13.9l1.8 1.8M4.3 15.7l1.8-1.8M13.9 6.1l1.8-1.8',
  list: 'M7 5h10M7 10h10M7 15h10M3 5h.01M3 10h.01M3 15h.01',
  close: 'M5 5l10 10M15 5L5 15',
  /** Hộp lưu trữ: ván đã lưu. */
  archive: 'M3 4.5h14v3.5H3zM4.5 8v7.5h11V8M8 11h4',
  /** Tệp có mũi tên lên: mở tệp ván. */
  openFile: 'M11.5 2.5H5v15h10V6zM11.5 2.5V6H15M10 15v-5M7.75 12.25L10 10l2.25 2.25',
} as const;
