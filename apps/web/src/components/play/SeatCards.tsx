import { sideOf } from '../../engine/sides';
import type { GameId } from '../../engine/specs';
import { seatSymbol } from './icons';

export interface SeatCard {
  name: string;
  /** Điểm, số quân… của ghế; không có thì bỏ trống. */
  score?: string | null;
  /** Ghế trực tuyến chưa có người. */
  empty?: boolean;
}

/** Thẻ người chơi phía trên bàn; tới lượt ai thì thẻ của người đó có viền. Lượt cũng được đọc bằng `aria-live` nên ẩn với trình đọc màn hình. */
export default function SeatCards({ gameId, seats, active }: { gameId: GameId; seats: readonly SeatCard[]; active: number | null }) {
  return (
    <div className="seat-cards" aria-hidden="true">
      {seats.map((s, p) => (
        <span key={p} className={`seat p${p + 1}${sideOf(gameId, p) ? ' is-side' : ''}${active === p ? ' is-active' : ''}${s.empty ? ' is-empty' : ''}`}>
          {seatSymbol(gameId, p)}
          <span className="seat-name" title={s.name}>{s.name}</span>
          {s.score && <span className="seat-done">{s.score}</span>}
        </span>
      ))}
    </div>
  );
}
