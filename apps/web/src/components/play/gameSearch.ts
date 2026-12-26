import type { GameId } from '../../engine/specs';
import type { Locale } from '../../i18n';
import { FAMILIES, type Family } from '../../lib/families';
import { play } from '../../i18n/play';

/** Bỏ dấu và chữ hoa để "co ganh" tìm được "Cờ gánh". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase().trim();

/** Các họ game còn game khớp `query`: theo tên game hoặc tên họ, bằng tiếng Việt hay tiếng Anh. */
export function searchFamilies(query: string): Family[] {
  const q = fold(query);
  return FAMILIES.map((f) => {
    if ([f.name.vi, f.name.en].some((n) => fold(n).includes(q))) return f;
    return { ...f, games: f.games.filter((id) => [play.vi, play.en].some((L) => fold(L.gameTitle[id]).includes(q))) };
  }).filter((f) => f.games.length > 0);
}

/** Gợi ý tự hoàn thành: tên các game khớp `query`, game có tên bắt đầu bằng `query` đứng trước. Ô trống thì không gợi ý. */
export function suggestGames(query: string, locale: Locale): { id: GameId; title: string }[] {
  const q = fold(query);
  if (!q) return [];
  return searchFamilies(query)
    .flatMap((f) => f.games)
    .map((id) => ({ id, title: play[locale].gameTitle[id] }))
    .sort((a, b) => Number(fold(b.title).startsWith(q)) - Number(fold(a.title).startsWith(q)));
}
