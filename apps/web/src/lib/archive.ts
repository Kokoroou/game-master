/**
 * Client cho `/api/archive` (ADR 0005): ván lưu 7 ngày dạng ký hiệu GMN1, tải/nhập tệp `.gmn`.
 * Đổi GameRecord của API sang `CoreRecord` để /play mở lại bằng đường nhập tệp sẵn có.
 */
import { levelVersion } from '../engine/bots';
import { LEVELS, type SeatKind } from '../engine/bots';
import type { Move } from '../engine/EngineClient';
import { apiPayload, type CoreRecord } from '../engine/record';
import { effectiveParams, isGameId } from '../engine/specs';

export interface ApiSeat {
  userId: string | null;
  botLevel: number | null;
  botVersion?: string;
  /** Tổng thời gian nghĩ (ms). */
  thinkMs?: number;
  /** Số nước ghế này tự đi (không tính nước may rủi và bỏ lượt). */
  moveCount?: number;
}

export interface ArchivedGame {
  id: string;
  gameId: string;
  variant: { preset: string | null; params: Record<string, number> };
  players: number;
  seats: ApiSeat[] | null;
  /** false: ván dở dang. */
  finished: boolean;
  winner: number | null;
  moveCount: number;
  favorite: boolean;
  source: 'play' | 'import';
  createdAt: number;
  expiresAt: number;
}

export interface ApiGameRecord {
  gameId: string;
  specHash: string;
  seed: string;
  players: number;
  moves: Move[];
  /** null khi ván chưa xong. */
  result: { winner: number | null; returns: number[] } | null;
  preset?: string;
  params?: Record<string, number>;
}

export class ArchiveError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { Accept: 'application/json', ...(init.headers ?? {}) },
  });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res.ok) throw new ArchiveError(res.status, body?.error?.message ?? `Máy chủ trả lỗi ${res.status}`);
  return body as T;
}

export function listArchive(): Promise<{ ttlDays: number; maxItems: number; games: ArchivedGame[] }> {
  return call('/api/archive');
}

/** Body của `POST /api/archive`. Ván chưa xong gửi `result: null`; `id` giữ nguyên thì máy chủ cập nhật cùng bản ghi. */
export function savePayload(
  id: string,
  rec: CoreRecord,
  finished: boolean,
  seats: readonly SeatKind[],
  thinkMs: readonly number[],
  userId: string,
  moveCounts: readonly number[] = [],
) {
  const base = apiPayload(rec, seats, userId);
  return {
    ...base,
    id,
    params: rec.params,
    result: finished ? rec.result : null,
    seats: base.seats.map((s, i) => {
      const kind = seats[i]!;
      return { ...s, ...(kind === 'human' ? {} : { botVersion: levelVersion(kind, base.gameId) }), thinkMs: Math.round(thinkMs[i] ?? 0), ...(moveCounts[i] !== undefined && { moveCount: moveCounts[i] }) };
    }),
  };
}

/** Trình duyệt chặn body `keepalive` quá 64 KB; ván dài hơn gửi thường (vẫn tới nơi nếu trang chỉ bị ẩn). */
const KEEPALIVE_MAX_BYTES = 60_000;

/** Lưu ván (máy chủ phát lại bằng engine rồi ghi GMN1 gọn, hết hạn sau 7 ngày). `keepalive`: gửi cả khi trang đang đóng. */
export function saveToArchive(body: string, keepalive = false) {
  return call<{ id: string; notation: string; expiresAt: number }>('/api/archive', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: keepalive && body.length < KEEPALIVE_MAX_BYTES,
  });
}

/** Nhập tệp GMN1; `save = false` chỉ kiểm và trả record để xem, không lưu. */
export function importNotation(text: string, save: boolean) {
  return call<{ id?: string; record: ApiGameRecord }>(`/api/archive/import${save ? '' : '?save=0'}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: text,
  });
}

export function getArchived(id: string) {
  return call<ArchivedGame & { notation: string; record: ApiGameRecord }>(`/api/archive/${encodeURIComponent(id)}`);
}

export function setFavorite(id: string, favorite: boolean) {
  return call<ArchivedGame>(`/api/archive/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ favorite }),
  });
}

export function deleteArchived(id: string) {
  return call<void>(`/api/archive/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function exportUrl(id: string): string {
  return `/api/archive/${encodeURIComponent(id)}/export`;
}

/** Mức bot từ mã số của API (`LEVEL_NUMBER`). */
function seatKind(s: ApiSeat): SeatKind {
  return s.botLevel !== null ? (LEVELS[s.botLevel] ?? 'medium') : 'human';
}

/** GameRecord của API → JSON `CoreRecord` (định dạng tệp mà /play mở được). */
export function coreRecordText(rec: ApiGameRecord, seats: ApiSeat[] | null = null): string {
  if (!isGameId(rec.gameId)) throw new Error(`Chưa hỗ trợ game "${rec.gameId}".`);
  const seed = Number(rec.seed);
  if (!Number.isSafeInteger(seed)) throw new Error('Seed của ván quá lớn để mở trên web.');
  const params = effectiveParams(rec.gameId, { ...(rec.preset ? { preset: rec.preset } : {}), ...(rec.params ?? {}) });
  const core: CoreRecord = {
    spec_hash: rec.specHash,
    seed,
    players: rec.players,
    moves: rec.moves,
    result: rec.result ?? { winner: null, returns: new Array<number>(rec.players).fill(0) },
    game: rec.gameId,
    params,
    ...(seats && seats.length === rec.players ? { seat_kinds: seats.map(seatKind) } : {}),
  };
  return JSON.stringify(core);
}
