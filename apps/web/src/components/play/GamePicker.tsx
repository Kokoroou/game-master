import { useEffect, useId, useRef, useState, type Ref } from 'react';
import type { GameId } from '../../engine/specs';
import type { Locale } from '../../i18n';
import { play } from '../../i18n/play';
import GameBadge from '../ui/GameBadge';
import Icon from '../ui/Icon';
import { searchFamilies } from './gameSearch';
import { gameTitle } from './settings';

interface Props {
  /** Game đang chọn (đã nhớ từ lần trước). */
  value: GameId;
  onPick: (id: GameId) => void;
  locale: Locale;
  /** Đưa focus về game đang chọn khi quay lại từ bước thiết lập. */
  focusOnMount?: boolean;
  ref?: Ref<HTMLFieldSetElement>;
}

/** Chọn trò chơi bằng ô biểu tượng, xếp theo họ game. */
export default function GamePicker({ value, onPick, locale, focusOnMount, ref }: Props) {
  const L = play[locale];
  const uid = useId();
  const [query, setQuery] = useState('');
  const families = searchFamilies(query);
  const found = families.flatMap((f) => f.games);
  const current = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focusOnMount) current.current?.focus();
  }, []);

  return (
    <fieldset ref={ref} className="game-pick">
      <legend className="sr-only">{L.game}</legend>
      <div className="game-search">
        <Icon name="search" size={18} />
        <input
          type="search"
          name="game-search"
          autoComplete="off"
          enterKeyHint="go"
          aria-label={L.searchGames}
          placeholder={L.searchPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            // Trong hộp thoại hay trang đều không gửi gì; còn đúng một kết quả thì chọn luôn.
            e.preventDefault();
            if (found.length === 1) onPick(found[0]!);
          }}
        />
      </div>
      <p className="sr-only" role="status">{query ? L.gamesFound(found.length) : ''}</p>
      {found.length === 0 && <p className="hint">{L.noGames}</p>}
      {families.map((f) => (
        <div key={f.id} className="game-family" role="group" aria-labelledby={`${uid}-f-${f.id}`}>
          <p id={`${uid}-f-${f.id}`} className="game-family-name">{f.name[locale]}</p>
          <div className="game-tiles">
            {f.games.map((id) => {
              const title = gameTitle(id, locale);
              return (
                <button
                  key={id}
                  ref={id === value ? current : undefined}
                  type="button"
                  className="game-tile"
                  aria-label={title}
                  title={title}
                  aria-current={id === value ? 'true' : undefined}
                  onClick={() => onPick(id)}
                >
                  <GameBadge gameId={id} size={50} />
                  <span className="game-tile-name" aria-hidden="true">{title}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
