import { useEffect, useId, useRef, useState, type Ref } from 'react';
import type { GameId } from '../../engine/specs';
import type { Locale } from '../../i18n';
import { play } from '../../i18n/play';
import GameBadge from '../ui/GameBadge';
import Icon from '../ui/Icon';
import { searchFamilies, suggestGames } from './gameSearch';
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
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const suggestions = open ? suggestGames(query, locale) : [];
  const expanded = suggestions.length > 0;
  const optionId = (i: number) => `${uid}-s-${i}`;

  /** Điền tên game vào ô rồi chọn game đó. */
  function choose(s: { id: GameId; title: string }) {
    setQuery(s.title);
    setOpen(false);
    onPick(s.id);
  }

  useEffect(() => {
    if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [active]);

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
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={`${uid}-suggest`}
          aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
          autoComplete="off"
          enterKeyHint="go"
          aria-label={L.searchGames}
          placeholder={L.searchPlaceholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            const n = suggestions.length;
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && query) {
              e.preventDefault();
              if (!expanded) setOpen(true);
              else setActive((a) => (e.key === 'ArrowDown' ? (a + 1) % n : (a <= 0 ? n : a) - 1));
            } else if (e.key === 'Escape' && expanded) {
              // Chỉ đóng gợi ý, không đóng hộp thoại và không xoá chữ đã gõ.
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              setActive(-1);
            } else if (e.key === 'Enter') {
              // Trong hộp thoại hay trang đều không gửi gì; chọn gợi ý đang trỏ, hoặc game duy nhất còn khớp.
              e.preventDefault();
              const picked = suggestions[active];
              if (picked) choose(picked);
              else if (found.length === 1) choose({ id: found[0]!, title: gameTitle(found[0]!, locale) });
            }
          }}
        />
        <ul id={`${uid}-suggest`} className="game-suggest" role="listbox" aria-label={L.searchGames} hidden={!expanded}>
          {suggestions.map((s, i) => (
            <li
              key={s.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              // Giữ focus ở ô tìm để danh sách không đóng trước khi bấm xong.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(s)}
            >
              <GameBadge gameId={s.id} size={24} />
              <span>{s.title}</span>
            </li>
          ))}
        </ul>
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
