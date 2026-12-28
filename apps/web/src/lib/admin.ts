/** Client gọi `/api/admin/*`. Quyền được kiểm ở server; trang chỉ hiển thị lỗi 401/403 cho dễ hiểu. */
import type { BotLevel, Move } from '../engine/EngineClient';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { account } from '../i18n/account';
import type { Ratings } from './botRatings';

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function adminFetch<T>(
  path: string,
  init: { method?: string; body?: unknown; locale?: Locale } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const t = account[init.locale ?? 'vi'];
  let res: Response;
  try {
    res = await fetchImpl(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new AdminApiError(0, 'network', t.adminNetwork);
  }
  const type = res.headers.get('content-type') ?? '';
  const body = type.includes('json') ? ((await res.json()) as unknown) : null;
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
    throw new AdminApiError(res.status, err?.code ?? 'http_error', err?.message ?? fmt(t.adminHttp, { status: res.status }));
  }
  if (body === null) throw new AdminApiError(res.status, 'bad_response', t.adminBadResponse);
  return body as T;
}

export interface Rating {
  gameId: string;
  algorithm: string;
  mu: number;
  sigma: number;
  score: number;
  gamesPlayed: number;
}

/** Khoá tài khoản. `deletableAt`: từ lúc này admin mới xoá hẳn được (đủ 30 ngày). */
export interface Ban {
  reason: string | null;
  at: number;
  deletableAt: number;
}

const DAY_MS = 86_400_000;

/** Số ngày đã khoá trên số ngày phải chờ; máy chủ mới là bên quyết định `ready`. */
export function banWait(ban: Ban, now: number): { days: number; total: number; ready: boolean } {
  const total = Math.round((ban.deletableAt - ban.at) / DAY_MS);
  const ready = now >= ban.deletableAt;
  return { days: ready ? total : Math.max(0, Math.min(total - 1, Math.floor((now - ban.at) / DAY_MS))), total, ready };
}

/** Số tài khoản tối đa mỗi request hàng loạt; khớp `BulkIds` ở `apps/api/src/routes/admin.ts`. */
export const BULK_MAX = 10;

export interface BulkResult {
  id: string;
  ok: boolean;
  /** Mã lỗi của tài khoản này. */
  error?: string;
  /** Lời báo lỗi của cả request, khi request hỏng nên không có mã theo tài khoản. */
  message?: string;
}

/**
 * Chia `ids` thành lô rồi gọi `send` lần lượt. Một lô hỏng thì dừng: tài khoản của lô đó mang lời báo lỗi, các tài khoản
 * còn lại mang mã `not_run`. Không ném lỗi.
 */
export async function runBulk(
  ids: readonly string[],
  send: (ids: string[]) => Promise<{ results: BulkResult[] }>,
  errorText: (e: unknown) => string,
  onProgress: (done: number) => void = () => {},
): Promise<BulkResult[]> {
  const out: BulkResult[] = [];
  for (let i = 0; i < ids.length; i += BULK_MAX) {
    onProgress(i);
    const lot = ids.slice(i, i + BULK_MAX);
    try {
      out.push(...(await send(lot)).results);
    } catch (e) {
      const message = errorText(e);
      out.push(...lot.map((id) => ({ id, ok: false, message })));
      out.push(...ids.slice(i + BULK_MAX).map((id) => ({ id, ok: false, error: 'not_run' })));
      break;
    }
  }
  return out;
}

export interface AdminUser {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  emails: string[];
  createdAt: number;
  lastActiveAt: number | null;
  gamesCount: number;
  /** Số ván máy chủ chứng kiến từng nước; phần còn lại của `gamesCount` chưa xác thực. */
  verifiedGamesCount: number;
  ratings: Rating[];
  ban: Ban | null;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface UserDetail {
  user: AdminUser & {
    isAdmin: boolean;
    activeSessions: number;
    accounts: { provider: string; email: string | null; emailVerified: boolean; createdAt: number }[];
  };
  recentGames: {
    id: string;
    gameId: string;
    players: number;
    seats: { userId: string | null; botLevel: number | null }[] | null;
    result: { winner?: number | null; returns?: number[] } | null;
    verified: boolean;
    createdAt: number;
  }[];
  recentMatches: { id: string; gameId: string; status: string; players: number; seat: number; updatedAt: number }[];
  audit: AuditEntry[];
}

export interface AuditEntry {
  id: number;
  adminEmail: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  targetName?: string | null;
  details: unknown;
  createdAt: number;
}

/** `GET /api/admin/audit`: kèm các admin và loại thao tác đang có trong nhật ký để dựng bộ lọc. */
export interface AuditPage extends Page<AuditEntry> {
  actors: string[];
  actions: string[];
}

/**
 * Khoảng ngày chọn trên form (`YYYY-MM-DD`, theo giờ máy người xem) thành mốc epoch mili giây, tính cả hai đầu.
 * Ô bỏ trống thì không gửi mốc đó.
 */
export function dayRange(fromKey: string, from: string, toKey: string, to: string): Record<string, string> {
  const start = (day: string, offset: number): number => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y!, m! - 1, d! + offset).getTime();
  };
  return {
    ...(from ? { [fromKey]: String(start(from, 0)) } : {}),
    // Cuối ngày = đầu ngày kế tiếp trừ 1 ms (ngày đổi giờ không dài đúng 24 giờ).
    ...(to ? { [toKey]: String(start(to, 1) - 1) } : {}),
  };
}

export interface LevelConfig {
  enabled: boolean;
  version: string;
}
export interface GameBotConfig {
  defaultLevel: BotLevel;
  levels: Record<'easy' | 'medium' | 'hard', LevelConfig>;
}
export interface BotConfig {
  games: Record<string, GameBotConfig>;
}
export interface LevelStats {
  games: number;
  humanWins: number;
  botWins: number;
  draws: number;
}
/** Bản bot của một game API, kèm CPU mỗi nước đo trong WASM; `runs` = đủ nhẹ để máy chủ chạy. */
export interface ApiBot {
  version: string;
  bot: string;
  cpuMs: number | null;
  runs: boolean;
}
export interface ApiBotConfig {
  games: Record<string, { realtime: string | null }>;
}
export interface ApiBotsState {
  config: ApiBotConfig;
  updatedAt: number | null;
  defaults: ApiBotConfig;
  bots: Record<string, ApiBot[]>;
  maxCpuMs: number;
}
export interface BotsResponse {
  api?: ApiBotsState;
  config: BotConfig;
  updatedAt: number | null;
  defaults: BotConfig;
  /** game → phiên bản bot → kết quả với người. */
  stats: Record<string, Record<string, LevelStats>>;
  sampledGames: number;
  /** Trong đó số ván do trình duyệt tự gửi. */
  unverifiedGames: number;
  /** Điểm bot admin tải lên gần nhất; `null` = chưa có số liệu. */
  ratings?: { data: Ratings; uploadedAt: number } | null;
}

const dateFmts = new Map<Locale, Intl.DateTimeFormat>();
export function formatTime(ms: number | null | undefined, locale: Locale = 'vi'): string {
  if (typeof ms !== 'number') return '—';
  let f = dateFmts.get(locale);
  if (!f) dateFmts.set(locale, (f = new Intl.DateTimeFormat(INTL_TAG[locale], { dateStyle: 'short', timeStyle: 'short' })));
  return f.format(new Date(ms));
}

export interface Lot {
  id: number;
  scale: string;
  botA: string;
  botB: string;
  from: number;
  count: number;
  worker: string;
  state: 'claimed' | 'expired' | 'done' | 'cancelled';
  claimedAt: number;
  renewedAt: number;
  expiresAt: number;
  doneAt: number | null;
}

/** `GET /api/admin/lots`: tiến độ và các lô đấu bot đang chia cho nhiều máy. */
export interface LotBoard {
  now: number;
  /** `scale` là `null` khi một mã build chung cho cả kế hoạch (máy chạy bản cũ). */
  campaigns: { seed: number; scale: string | null; build: string; createdAt: number }[];
  scales: { seed: number; scale: string; done: number; total: number; msLeft?: number; unmeasured?: number }[];
  open: Lot[];
  recent: Lot[];
}

/** Trần của hạn mức riêng; khớp `MAX_QUOTA` ở `apps/api/src/routes/admin-api.ts`, máy chủ mới là bên chặn. */
export const MAX_QUOTA = 1_000_000;

export interface Limits {
  calls: number;
  credits: number;
}

export interface UsageDay {
  date: string;
  calls: number;
  credits: number;
}

export interface ApiUsageRow {
  id: string;
  displayName: string;
  emails: string[];
  isAdmin: boolean;
  keys: number;
  openSessions: number;
  calls: number;
  credits: number;
  limits: Limits;
  left: Limits;
  custom: boolean;
}

/** `GET /api/admin/api-usage`. */
export interface ApiUsagePage extends Page<ApiUsageRow> {
  resetsAt: number;
  defaults: Limits;
  system: { openSessions: number; days: UsageDay[] };
}

/** `GET /api/admin/overview`: các mốc theo ngày UTC; "tuần" là 7 ngày, "tháng" là 30 ngày. */
export interface Overview {
  users: {
    total: number;
    new: { today: number; week: number; month: number };
    active: { today: number; week: number };
  };
  games: { gameId: string; saved: { today: number; week: number; month: number }; online: { week: number; month: number } }[];
  api: { days: UsageDay[]; openSessions: number };
  quota: { used: number; near: number; exhausted: number };
}

/** `GET /api/admin/users/:id/api`: chỉ thông tin mô tả của khoá, không có khoá hay mã băm. */
export interface UserApiDetail {
  user: { id: string; displayName: string; isAdmin: boolean };
  resetsAt: number;
  defaults: Limits;
  override: { calls: number | null; credits: number | null };
  limits: Limits;
  days: UsageDay[];
  keys: { id: string; name: string; hint: string; createdAt: number; lastUsedAt: number | null }[];
  sessions: { id: string; gameId: string; ply: number; terminal: boolean; createdAt: number; expiresAt: number }[];
}

/** Một ván trong lịch sử 7 ngày của một người (`GET /api/admin/users/:id/games`). */
export interface AdminGame {
  id: string;
  gameId: string;
  variant: { preset: string | null; params: Record<string, number> };
  players: number;
  /** `player`: ghế của chính người đang xem. `null` khi ván nhập từ tệp. */
  seats: { player: boolean; botLevel: number | null; botVersion?: string }[] | null;
  finished: boolean;
  winner: number | null;
  moveCount: number;
  source: 'play' | 'import';
  createdAt: number;
  expiresAt: number;
}

/** `GET /api/admin/users/:id/games/:recordId`. */
export interface AdminGameDetail extends AdminGame {
  record: { specHash: string; moves: Move[]; result: { winner: number | null; returns: number[] } | null };
}

/** `GET /api/admin/bot-detail`: chỉ admin, không dùng ở trang công khai. */
export interface BotDetail {
  opponents: { bot: string; wins: number; draws: number; losses: number; lastAt: number }[];
  /** Ván của bộ luật cũ, không gộp vào `opponents`. */
  otherRulesGames: number;
  /** Mới nhất trước; chỉ những bản tải lên làm số liệu đổi. */
  history: { uploadedAt: number; games: number; ordinal: number | null }[];
}
