/**
 * Hợp đồng link vào trang chơi. Mọi nơi (landing, hướng dẫn, sơ đồ phả hệ) tạo link bằng `playHref`;
 * `/play` đọc bằng `parsePlayQuery` rồi `applyPlayQuery` (components/play/settings.ts) điền sẵn form "trước ván"
 * để người chơi bấm Bắt đầu luôn. Truy vấn (mọi tham số đều tuỳ chọn, thứ tự khi tạo link cố định như dưới):
 *   ?game=<id game>       mnk | mnk-gravity | ludo | harvest (`GAME_IDS`); game cần chơi (thiếu thì suy từ `rule`: mã luật, hoặc khoá preset chỉ thuộc một game)
 *   &rule=<mã luật>       mã ngắn trong `games/rule-codes.json` (`{ game: { mã: khoá preset } }`, nguồn duy nhất),
 *                         vd `mnk01`, `ludo04`. Mã đã công bố thì giữ vĩnh viễn: không đổi, không dùng lại.
 *                         Link cũ ghi khoá preset (`rule=nhanh-2-ngua`) hoặc bí danh `preset=` vẫn nhận.
 *                         Preset chưa có mã thì link ghi khoá preset. Luật dài dòng chỉ truyền bằng mã luật,
 *                         không bằng danh sách tham số.
 *   &players=<2-4>        số người (cá ngựa, Mùa vụ)
 *   &size=<M>x<N>&k=<K>   chỉ caro, khi không có mã luật: bàn M hàng × N cột, nối K (vd `size=10x12&k=4`);
 *                         thiếu một trong hai thì lấy giá trị mặc định của game
 *   &vs=bot|pvp           đối thủ: `bot` (người với bot) hoặc `pvp` (người với người, cùng một thiết bị)
 *   &level=<mức>          mức bot: random|easy|medium|hard (có `level` mà không có `vs` thì hiểu là `vs=bot`);
 *                         mức đang tắt hoặc quá chậm với cỡ bàn vẫn bị hạ như khi chọn tay
 *   &side=first|second|<i> ghế của bạn khi đấu bot: đi trước/đi sau, hoặc chỉ số ghế tính từ 0 (0 = đi trước;
 *                         cá ngựa: 0 đỏ, 1 xanh dương, ...). Có `side` mà không có `vs` thì hiểu là `vs=bot`.
 * Không có `rule` thì dùng mặc định của game. Giá trị lạ hoặc ngoài khoảng engine cho phép bị bỏ qua (không lỗi).
 * Tham số trong link thắng thiết lập đã lưu (localStorage); tham số không có thì giữ thiết lập đã lưu.
 */
import ruleCodes from '../../../../games/rule-codes.json';
import type { BotLevel } from '../engine/EngineClient';
import type { GameId } from '../engine/specs';
import { DEFAULT_LOCALE, localePath, type Locale } from '../i18n';

export type PlayVs = 'bot' | 'pvp';
export type PlaySide = 'first' | 'second' | number;

export interface PlayTarget {
  game: GameId;
  /** Khoá preset trong spec (hoặc mã luật), ra tham số `rule` dưới dạng mã luật. */
  rule?: string;
  /** Cũ: bí danh của `rule`, cũng ra `rule=<mã>`. Dùng `rule` cho code mới. */
  preset?: string;
  players?: number;
  /** Cỡ bàn caro khi không có mã luật: ra `size=MxN` (cần cả `m` và `n`) và `k`. */
  m?: number;
  n?: number;
  k?: number;
  vs?: PlayVs;
  level?: BotLevel;
  side?: PlaySide;
}

const CODES: Record<string, Record<string, string>> = ruleCodes;
const BY_CODE = new Map(
  Object.entries(CODES).flatMap(([game, codes]) => Object.entries(codes).map(([code, preset]) => [code, { game, preset }] as const)),
);

/** Mã luật của `rule` (khoá preset hoặc mã) trong `game`; preset chưa có mã thì trả nguyên khoá. */
function ruleCode(game: string, rule: string): string {
  return Object.entries(CODES[game] ?? {}).find(([, preset]) => preset === rule)?.[0] ?? rule;
}

export function playHref(locale: Locale = DEFAULT_LOCALE, t?: PlayTarget): string {
  const q = new URLSearchParams();
  if (t) {
    q.set('game', t.game);
    const rule = t.rule || t.preset;
    if (rule) q.set('rule', ruleCode(t.game, rule));
    if (t.players) q.set('players', String(t.players));
    if (t.m && t.n) q.set('size', `${t.m}x${t.n}`);
    if (t.k) q.set('k', String(t.k));
    if (t.vs) q.set('vs', t.vs);
    if (t.level) q.set('level', t.level);
    if (t.side !== undefined) q.set('side', String(t.side));
  }
  const qs = q.toString();
  return localePath(locale, qs ? `/play?${qs}` : '/play');
}

export interface PlayQuery {
  game: string | null;
  /** Khoá preset: đổi từ mã luật trong `rule` (hoặc bí danh cũ `preset`); giá trị khác giữ nguyên. */
  rule: string | null;
  players: number | null;
  size: { m: number; n: number } | null;
  k: number | null;
  vs: PlayVs | null;
  /** Chuỗi thô; `applyPlayQuery` kiểm với `LEVELS`. */
  level: string | null;
  /** Chỉ số ghế (0 = đi trước), đã quy đổi từ `first`/`second`. */
  side: number | null;
}

const posInt = (v: string | null): number | null => {
  if (v === null || !/^\d+$/.test(v.trim())) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

/** Đọc truy vấn; chỉ kiểm cú pháp và đổi mã luật thành khoá preset, khoảng giá trị do `applyPlayQuery` kiểm theo engine. */
export function parsePlayQuery(search: string): PlayQuery {
  const q = new URLSearchParams(search);
  const size = /^(\d+)[x×](\d+)$/i.exec((q.get('size') ?? '').trim());
  const m = size ? posInt(size[1]!) : null;
  const n = size ? posInt(size[2]!) : null;
  const vs = q.get('vs');
  const side = (q.get('side') ?? '').trim().toLowerCase();
  const sideIdx = side === 'first' ? 0 : side === 'second' ? 1 : /^\d+$/.test(side) ? Number(side) : null;
  const raw = q.get('rule') || q.get('preset') || null;
  const coded = raw === null ? undefined : BY_CODE.get(raw);
  const game = q.get('game') ?? coded?.game ?? null;
  return {
    game,
    // Mã của game khác với `game` thì coi như mã lạ.
    rule: coded && coded.game === game ? coded.preset : raw,
    players: posInt(q.get('players')),
    size: m && n ? { m, n } : null,
    k: posInt(q.get('k')),
    vs: vs === 'bot' || vs === 'pvp' ? vs : null,
    level: q.get('level'),
    side: sideIdx,
  };
}
