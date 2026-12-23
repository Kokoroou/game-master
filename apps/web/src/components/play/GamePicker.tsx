import { useEffect, useId, useRef, useState } from 'react';
import type { GameId } from '../../engine/specs';
import type { Locale } from '../../i18n';
import { play } from '../../i18n/play';
import { searchFamilies } from './gameSearch';
import GameThumb from './GameThumb';
import { gameTitle } from './settings';

interface Props {
  /** Game đang chọn (đã nhớ từ lần trước). */
  value: GameId;
  onPick: (id: GameId) => void;
  locale: Locale;
  /** Đưa focus về game đang chọn khi quay lại từ bước thiết lập. */
  focusOnMount?: boolean;
  tools?: React.ReactNode;
}

/** Bước 1 của "Ván mới": chọn trò chơi. Bấm một thẻ là sang bước thiết lập. */
export default function GamePicker({ value, onPick, locale, focusOnMount, tools }: Props) {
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
    <div className="setup">
      {tools && (
        <div className="setup-tools" role="group" aria-label={L.setupTools}>
          {tools}
        </div>
      )}

      <fieldset className="game-pick">
        <legend>{L.game}</legend>
        <input
          type="search"
          className="game-search"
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
        <p className="sr-only" role="status">{query ? L.gamesFound(found.length) : ''}</p>
        {found.length === 0 && <p className="hint">{L.noGames}</p>}
        <div className="game-families">
          {families.map((f) => (
            <div key={f.id} className="game-family" role="group" aria-labelledby={`${uid}-f-${f.id}`}>
              <p id={`${uid}-f-${f.id}`} className="game-family-name">{f.name[locale]}</p>
              <div className="game-cards">
                {f.games.map((id) => (
                  <button
                    key={id}
                    ref={id === value ? current : undefined}
                    type="button"
                    className="game-card"
                    aria-current={id === value ? 'true' : undefined}
                    onClick={() => onPick(id)}
                  >
                    <GameThumb gameId={id} />
                    <span className="game-card-name">{gameTitle(id, locale)}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
