import { useEffect, useRef } from 'react';
import type { SeatKind } from '../../engine/bots';
import type { GameState } from '../../engine/EngineClient';
import { capitalize } from '../../engine/ludo';
import { cellText, columnText } from '../../engine/mnk';
import { isGridGame, type GameId } from '../../engine/specs';
import { turnSentence, whoName, type Turn } from '../../engine/turns';
import type { Locale } from '../../i18n';
import { play } from '../../i18n/play';
import Icon from '../ui/Icon';
import IconButton from '../ui/IconButton';
import { seatSymbol } from './icons';

interface Props {
  id: string;
  gameId: GameId;
  seats: readonly SeatKind[];
  states: readonly GameState[];
  turns: readonly Turn[];
  view: number;
  cols: number;
  onView: (v: number) => void;
  /** Rẽ nhánh từ vị trí đang xem; không truyền thì ẩn nút (ván trực tuyến). */
  onContinue?: () => void;
  children?: React.ReactNode;
  locale?: Locale;
  /** Người xem không phải người chơi trong ván (trang quản trị). */
  neutral?: boolean;
}

export type StepDir = -1 | 1 | 'first' | 'last';

/** Vị trí xem mới khi bước theo lượt (một lượt cá ngựa gồm nhiều nước). */
export function stepView(turns: readonly Turn[], view: number, latest: number, dir: StepDir): number {
  if (dir === 'first') return 0;
  if (dir === 'last') return latest;
  const ends = [0, ...turns.map((t) => t.end)];
  if (dir === 1) return ends.find((e) => e > view) ?? latest;
  return [...ends].reverse().find((e) => e < view) ?? 0;
}

/** Bảng lịch sử nước đi: điều khiển xem lại, danh sách lượt, rẽ nhánh từ vị trí đang xem. */
export default function MoveHistory({ id, gameId, seats, states, turns, view, cols, onView, onContinue, children, locale = 'vi', neutral = false }: Props) {
  const L = play[locale];
  const latest = states.length - 1;
  const isLatest = view === latest;
  const viewTurnIndex = turns.findIndex((t) => t.end >= view);
  const listRef = useRef<HTMLOListElement>(null);
  const step = (d: StepDir) => onView(stepView(turns, view, latest, d));

  // Cuộn mục đang xem vào tầm nhìn.
  useEffect(() => {
    const box = listRef.current;
    const el = box?.querySelector<HTMLElement>('[aria-current="true"]');
    if (el && box && (el.offsetTop < box.scrollTop || el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight)) {
      box.scrollTop = el.offsetTop - box.clientHeight / 2;
    }
  }, [view, turns.length]);

  function onListKey(e: React.KeyboardEvent<HTMLOListElement>) {
    const map: Record<string, StepDir> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1, Home: 'first', End: 'last' };
    const d = map[e.key];
    if (d === undefined) return;
    e.preventDefault();
    step(d);
    const list = e.currentTarget;
    requestAnimationFrame(() => list?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus());
  }

  return (
    <section id={id} className="card panel history" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{L.historyTitle}</h2>
      <div className="toolbar" role="group" aria-label={L.replayControls}>
        <IconButton size="sm" icon="first" label={L.toStart} onClick={() => step('first')} disabled={view === 0} />
        <IconButton size="sm" icon="chevronLeft" label={L.back} onClick={() => step(-1)} disabled={view === 0} />
        <IconButton size="sm" icon="chevronRight" label={L.forward} onClick={() => step(1)} disabled={isLatest} />
        <IconButton size="sm" icon="last" label={L.toNow} onClick={() => step('last')} disabled={isLatest} />
      </div>
      {!isLatest && onContinue && (
        <button type="button" className="btn btn-sm branch-btn" onClick={onContinue}>
          <Icon name="play" size={18} />
          {L.continueHere}
        </button>
      )}
      {turns.length === 0 ? (
        <p className="hint">{L.noMoves}</p>
      ) : (
        <ol ref={listRef} className="movelist" aria-label={L.moveListLabel} onKeyDown={onListKey}>
          {turns.map((t, i) => (
            <li key={i}>
              <button type="button" aria-current={viewTurnIndex === i ? 'true' : undefined} onClick={() => onView(t.end)}>
                <span className="move-no">{i + 1}. </span>
                {seatSymbol(gameId, t.seat)}
                <span>
                  {isGridGame(gameId) ? (
                    <>
                      <span className="sr-only">{capitalize(whoName(gameId, t.seat, seats, locale, neutral))}: </span>
                      {(gameId === 'mnk' ? cellText : columnText)(Number(states[t.end]!.moves[t.end - 1]!.args['cell']), cols, locale)}
                    </>
                  ) : (
                    turnSentence(gameId, t, seats, locale, neutral)
                  )}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {children}
    </section>
  );
}
