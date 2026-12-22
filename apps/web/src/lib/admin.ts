/** Client gọi `/api/admin/*`. Quyền được kiểm ở server; trang chỉ hiển thị lỗi 401/403 cho dễ hiểu. */
import type { BotLevel } from '../engine/EngineClient';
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

export interface AdminUser {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  emails: string[];
  createdAt: number;
  lastActiveAt: number | null;
  gamesCount: number;
  ratings: Rating[];
  ban: { reason: string | null; at: number } | null;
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
export interface BotsResponse {
  config: BotConfig;
  updatedAt: number | null;
  defaults: BotConfig;
  stats: Record<string, Record<BotLevel, LevelStats>>;
  sampledGames: number;
  /** Elo admin tải lên gần nhất; `null` = dùng file trong repo. */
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
  campaigns: { seed: number; build: string; createdAt: number }[];
  scales: { seed: number; scale: string; done: number; total: number }[];
  open: Lot[];
  recent: Lot[];
}
