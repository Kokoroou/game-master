/**
 * Client của `/api/matches` (chơi người với người trực tuyến, không đồng bộ). Hợp đồng ở `apps/api/README.md`.
 * Máy chủ là bên quyết định: kiểm từng nước bằng engine, tự gieo xúc xắc bằng seed bí mật và tự đi `pass` bắt buộc.
 * Client chỉ gửi nước của người chơi kèm `expectedMoveCount` (phiên bản ván) và đọc lại trạng thái bằng polling.
 * Module này không phụ thuộc React để test được bằng `fetch` giả.
 */
import { fmt, localePath, type Locale } from '../i18n';
import { online } from '../i18n/online';
import type { GameParams, Move } from '../engine/EngineClient';
import type { GameId } from '../engine/specs';

/** Game mà `/api/matches` hỗ trợ (spec nhúng trong Worker, `apps/api/src/engine/specs.ts`). */
export const ONLINE_GAMES: readonly GameId[] = ['mnk', 'ludo'];

export type MatchStatus = 'waiting' | 'active' | 'finished';

export interface MatchSeat {
  seat: number;
  userId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface Match {
  id: string;
  gameId: string;
  preset: string | null;
  params: Record<string, number>;
  specHash: string;
  players: number;
  status: MatchStatus;
  /** Chỉ có cho người đã ngồi, khi ván còn chờ. */
  inviteCode: string | null;
  seats: MatchSeat[];
  yourSeat: number | null;
  /** Số nước đã đi (kể cả nước may rủi do máy chủ đi); là phiên bản cho `expectedMoveCount`. */
  moveCount: number;
  currentSeat: number | null;
  /** State JSON của engine đã bỏ `seed`. */
  state: Record<string, unknown>;
  /** Chỉ có khi tới lượt người xem. */
  legalMoves: Move[] | null;
  moves: Move[];
  /** `abandoned`: ván dừng vì một người chơi đã xoá tài khoản. */
  result: { winner: number | null; returns: number[]; abandoned?: boolean } | null;
  gameRecordId: string | null;
  seed: string | null;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
}

export interface MatchSummary {
  id: string;
  gameId: string;
  preset: string | null;
  params: Record<string, number>;
  players: number;
  seated: number;
  status: MatchStatus;
  moveCount: number;
  currentSeat: number | null;
  yourSeat: number;
  yourTurn: boolean;
  updatedAt: number;
}

export interface MatchError {
  ok: false;
  status: number;
  code: string;
  message: string;
}
export type MatchResult<T> = { ok: true; data: T } | MatchError;

const JSON_HEADERS = { Accept: 'application/json' };

async function call<T>(fetchImpl: typeof fetch, path: string, init: RequestInit = {}): Promise<MatchResult<T>> {
  try {
    const res = await fetchImpl(path, {
      credentials: 'same-origin',
      ...init,
      headers: { ...JSON_HEADERS, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    const body = (await res.json().catch(() => null)) as (T & { error?: { code?: string; message?: string } }) | null;
    if (!res.ok || !body) {
      return { ok: false, status: res.status, code: body?.error?.code ?? 'http_error', message: body?.error?.message ?? '' };
    }
    return { ok: true, data: body };
  } catch {
    return { ok: false, status: 0, code: 'network', message: '' };
  }
}

/** Biến thể ở dạng của API (`preset` + `params`) từ `GameParams` của web (`{ preset?, ...tham số }`). */
export function variantBody(params: GameParams): { preset?: string; params?: Record<string, number> } {
  const out: { preset?: string; params?: Record<string, number> } = {};
  const rest: Record<string, number> = {};
  for (const [k, v] of Object.entries(params)) {
    if (k === 'preset') {
      if (typeof v === 'string' && v) out.preset = v;
    } else if (typeof v === 'number' && Number.isInteger(v)) rest[k] = v;
  }
  if (Object.keys(rest).length > 0) out.params = rest;
  return out;
}

/** `GameParams` của web từ biến thể trong Match (ngược với `variantBody`). */
export function matchParams(m: Pick<Match, 'preset' | 'params'>): GameParams {
  return m.preset ? { preset: m.preset, ...m.params } : { ...m.params };
}

export async function createMatch(
  body: { gameId: GameId; players: number; params: GameParams },
  fetchImpl: typeof fetch = fetch,
): Promise<MatchResult<Match>> {
  const payload = { gameId: body.gameId, players: body.players, ...variantBody(body.params) };
  const r = await call<{ match: Match }>(fetchImpl, '/api/matches', { method: 'POST', body: JSON.stringify(payload) });
  return r.ok ? { ok: true, data: r.data.match } : r;
}

export async function joinMatch(id: string, inviteCode: string, fetchImpl: typeof fetch = fetch): Promise<MatchResult<Match>> {
  const r = await call<{ match: Match }>(fetchImpl, `/api/matches/${encodeURIComponent(id)}/join`, {
    method: 'POST',
    body: JSON.stringify({ inviteCode }),
  });
  return r.ok ? { ok: true, data: r.data.match } : r;
}

export async function getMatch(id: string, fetchImpl: typeof fetch = fetch): Promise<MatchResult<Match>> {
  const r = await call<{ match: Match }>(fetchImpl, `/api/matches/${encodeURIComponent(id)}`);
  return r.ok ? { ok: true, data: r.data.match } : r;
}

/** Gửi một nước. Không bao giờ gửi nước `chance`: xúc xắc do máy chủ gieo. */
export async function sendMove(
  id: string,
  move: Move,
  expectedMoveCount: number,
  fetchImpl: typeof fetch = fetch,
): Promise<MatchResult<{ match: Match; ranked?: boolean }>> {
  if (move.action === 'chance') return { ok: false, status: 0, code: 'illegal_move', message: '' };
  const args: Record<string, number> = {};
  for (const [k, v] of Object.entries(move.args)) if (typeof v === 'number') args[k] = v;
  return call<{ match: Match; ranked?: boolean }>(fetchImpl, `/api/matches/${encodeURIComponent(id)}/moves`, {
    method: 'POST',
    body: JSON.stringify({ move: { action: move.action, args }, expectedMoveCount }),
  });
}

export async function listMyMatches(fetchImpl: typeof fetch = fetch): Promise<MatchResult<MatchSummary[]>> {
  const r = await call<{ matches: MatchSummary[] }>(fetchImpl, '/api/matches?mine=1');
  return r.ok ? { ok: true, data: Array.isArray(r.data.matches) ? r.data.matches : [] } : r;
}

/** Lỗi cần tải lại ván (ván đã đổi ở nơi khác) thay vì chỉ báo. */
export function needsReload(e: Pick<MatchError, 'code'>): boolean {
  return e.code === 'version_conflict' || e.code === 'not_your_turn' || e.code === 'match_not_active';
}

/** Phiên đăng nhập hết hạn hoặc chưa đăng nhập. */
export function isAuthError(e: Pick<MatchError, 'status' | 'code'>): boolean {
  return e.status === 401 || e.code === 'unauthorized' || e.code === 'unauthenticated';
}

/**
 * Lời cho một lỗi của `/api/matches` theo ngôn ngữ. Mã đã biết dùng chữ của web (để có cả tiếng Anh);
 * mã lạ thì dùng lời máy chủ (tiếng Việt) nếu có, không thì lỗi HTTP chung.
 */
export function matchErrorText(e: Pick<MatchError, 'status' | 'code' | 'message'>, locale: Locale): string {
  const t = online[locale];
  if (isAuthError(e)) return t.errors.unauthorized;
  const known = (t.errors as Record<string, string>)[e.code];
  if (known) return known;
  if (e.status === 429) return t.errors.rate_limited;
  if (e.message) return e.message;
  return fmt(t.errors.http, { status: e.status });
}

const MATCH_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVITE_RE = /^[0-9A-Za-z]{1,32}$/;

export function isMatchId(v: string | null | undefined): v is string {
  return !!v && MATCH_ID_RE.test(v);
}

/** Link mời: `/play?match=<id>&invite=<mã>` (hoặc `/en/play?...`). */
export function inviteHref(id: string, inviteCode: string, locale: Locale = 'vi'): string {
  const q = new URLSearchParams({ match: id, invite: inviteCode });
  return `${localePath(locale, '/play')}?${q.toString()}`;
}

/** Đọc `?match=&invite=` từ query của /play; giá trị sai dạng bị bỏ qua. */
export function parseMatchQuery(search: string): { matchId: string | null; invite: string | null } {
  const q = new URLSearchParams(search);
  const id = q.get('match');
  const inv = q.get('invite');
  const matchId = isMatchId(id) ? id.toLowerCase() : null;
  return { matchId, invite: matchId && inv && INVITE_RE.test(inv) ? inv.toUpperCase() : null };
}

/**
 * Đọc ô "vào ván": dán link mời (tuyệt đối hoặc tương đối), hoặc `<id ván> <mã mời>` (cách nhau bởi khoảng trắng,
 * `/`, `:` hoặc `#`). Trả null nếu không nhận ra.
 */
export function parseJoinInput(raw: string): { matchId: string; invite: string | null } | null {
  const s = raw.trim();
  if (!s) return null;
  const qi = s.indexOf('?');
  if (qi >= 0) {
    const r = parseMatchQuery(s.slice(qi).split('#')[0]!);
    if (r.matchId) return { matchId: r.matchId, invite: r.invite };
  }
  const parts = s.split(/[\s/:#]+/).filter(Boolean);
  if (parts.length === 0 || !isMatchId(parts[0])) return null;
  const inv = parts[1];
  return { matchId: parts[0].toLowerCase(), invite: inv && INVITE_RE.test(inv) ? inv.toUpperCase() : null };
}

export interface PollOptions {
  /** Khoảng chờ đầu tiên (ms). */
  base: number;
  /** Hệ số tăng mỗi lần không có gì mới. */
  factor: number;
  /** Khoảng chờ tối đa (ms). */
  max: number;
}

export const POLL: PollOptions = { base: 2000, factor: 1.6, max: 30000 };

/**
 * Khoảng chờ trước lần hỏi tiếp theo. `idle` = số lần hỏi liên tiếp không thấy ván đổi (0 ngay sau khi có thay
 * đổi hoặc vừa đi). Ván đã kết thúc thì không hỏi nữa (`null`). Tới lượt mình thì đối thủ không đổi được ván,
 * nên chỉ hỏi chậm (để bắt thay đổi từ tab khác).
 */
export function pollDelay(idle: number, status: MatchStatus, yourTurn: boolean, opts: PollOptions = POLL): number | null {
  if (status === 'finished') return null;
  if (yourTurn) return opts.max;
  const d = opts.base * Math.pow(opts.factor, Math.max(0, idle));
  return Math.min(opts.max, Math.round(d));
}

/** Ván có thay đổi đáng kể so với lần đọc trước (để đặt lại backoff). */
export function matchChanged(prev: Pick<Match, 'moveCount' | 'status' | 'seats'> | null, next: Pick<Match, 'moveCount' | 'status' | 'seats'>): boolean {
  if (!prev) return true;
  if (prev.moveCount !== next.moveCount || prev.status !== next.status) return true;
  const seated = (m: Pick<Match, 'seats'>) => m.seats.filter((s) => s.userId !== null).length;
  return seated(prev) !== seated(next);
}

/** Đang tới lượt người xem. */
export function isYourTurn(m: Pick<Match, 'status' | 'currentSeat' | 'yourSeat'>): boolean {
  return m.status === 'active' && m.yourSeat !== null && m.currentSeat === m.yourSeat;
}
