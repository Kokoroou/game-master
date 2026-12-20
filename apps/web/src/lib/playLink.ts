/**
 * Hợp đồng link vào trang chơi. Mọi nơi (landing, hướng dẫn, sơ đồ phả hệ) tạo link bằng `playHref`;
 * `/play` đọc bằng `parsePlayQuery`. Truy vấn:
 *   ?game=mnk|ludo     game cần chơi
 *   &preset=<khoá>     preset trong `games/<game>/spec.json` (vd `tictactoe`, `gomoku-freestyle`, `dan-gian`)
 *   &players=<2-4>     số người (chỉ cá ngựa)
 * Không có `preset` thì dùng mặc định của game. Giá trị lạ bị bỏ qua (không lỗi).
 */
import { DEFAULT_LOCALE, localePath, type Locale } from '../i18n';

export interface PlayTarget {
  game: 'mnk' | 'ludo';
  preset?: string;
  players?: number;
}

export function playHref(locale: Locale = DEFAULT_LOCALE, t?: PlayTarget): string {
  const q = new URLSearchParams();
  if (t) {
    q.set('game', t.game);
    if (t.preset) q.set('preset', t.preset);
    if (t.players) q.set('players', String(t.players));
  }
  const qs = q.toString();
  return localePath(locale, qs ? `/play?${qs}` : '/play');
}

export function parsePlayQuery(search: string): { game: string | null; preset: string | null; players: number | null } {
  const q = new URLSearchParams(search);
  const n = Number(q.get('players'));
  return { game: q.get('game'), preset: q.get('preset'), players: Number.isInteger(n) && n > 0 ? n : null };
}
