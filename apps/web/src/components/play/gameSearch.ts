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
