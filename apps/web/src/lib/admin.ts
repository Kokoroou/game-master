/** Client gọi `/api/admin/*`. Quyền được kiểm ở server; trang chỉ hiển thị lỗi 401/403 cho dễ hiểu. */
import type { BotLevel } from '../engine/EngineClient';

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function adminFetch<T>(path: string, init: { method?: string; body?: unknown } = {}, fetchImpl: typeof fetch = fetch): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new AdminApiError(0, 'network', 'Không kết nối được máy chủ.');
  }
  const type = res.headers.get('content-type') ?? '';
  const body = type.includes('json') ? ((await res.json()) as unknown) : null;
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
    throw new AdminApiError(res.status, err?.code ?? 'http_error', err?.message ?? `Lỗi máy chủ (${res.status}).`);
  }
  if (body === null) throw new AdminApiError(res.status, 'bad_response', 'Máy chủ trả dữ liệu không hợp lệ.');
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
  iterations: number;
}
export interface GameBotConfig {
  defaultLevel: BotLevel;
  levels: Record<BotLevel, LevelConfig>;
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
}

const dateFmt = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
export function formatTime(ms: number | null | undefined): string {
  return typeof ms === 'number' ? dateFmt.format(new Date(ms)) : '—';
}

export const GAME_LABEL: Record<string, string> = { mnk: 'Cờ caro', ludo: 'Cờ cá ngựa' };
export const ACTION_LABEL: Record<string, string> = {
  'user.ban': 'Khoá tài khoản',
  'user.unban': 'Mở khoá tài khoản',
  'bots.update': 'Sửa cấu hình bot',
};
