/**
 * Gọi `/api/v1` cùng origin bằng khoá do người xem dán vào playground ở `/developers/playground`. Khoá chỉ đi trong header
 * `Authorization`: không ghi vào storage, URL hay log. Không phụ thuộc React để test được.
 */
const BASE = '/api/v1';

export type TryMethod = 'GET' | 'POST' | 'DELETE';

/** Chữ thay cho khoá ở mọi chỗ hiển thị request. */
export const KEY_PLACEHOLDER = '<API_KEY>';

/** Header gửi đi và header hiển thị dựng từ cùng một chỗ, chỉ khác giá trị khoá. */
const headersFor = (key: string, body: unknown): Record<string, string> => ({
  Accept: 'application/json',
  Authorization: `Bearer ${key}`,
  ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
});

const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;

/** Request dưới dạng HTTP và dạng lệnh curl, không chứa khoá (curl đọc từ biến `GM_API_KEY`). */
export function describeRequest(method: TryMethod, path: string, body: unknown, origin: string) {
  const url = `${BASE}/${path}`;
  const json = body === undefined ? '' : JSON.stringify(body);
  const http = [
    `${method} ${url}`,
    ...Object.entries(headersFor(KEY_PLACEHOLDER, body)).map(([name, value]) => `${name}: ${value}`),
    ...(json ? ['', JSON.stringify(body, null, 2)] : []),
  ].join('\n');
  const curl = [
    `curl -sS -X ${method} ${quote(origin + url)}`,
    '-H "Authorization: Bearer $GM_API_KEY"',
    ...(json ? ["-H 'Content-Type: application/json'", `-d ${quote(json)}`] : []),
  ].join(' \\\n  ');
  return { http, curl };
}

export interface TryPosition {
  session_id: string;
  revision: number;
  ply: number;
  terminal: boolean;
  legal_moves: { code: string; move?: unknown }[];
  game?: string;
  to_move?: number | null;
  winner?: number | null;
  board?: unknown;
}

/** `status` 0: không nhận được phản hồi. */
export interface TryResult {
  method: string;
  path: string;
  status: number;
  /** `RateLimit-Remaining`: số lần gọi còn lại trong ngày, nếu máy chủ gửi. */
  remaining: string | null;
  /** Thân phản hồi để hiển thị dạng chữ. */
  text: string;
  body: unknown;
}

/** Khoá chỉ gồm ký tự ASCII in được; chuỗi khác làm `fetch` từ chối header. */
export const isKeyShaped = (key: string) => /^[\x21-\x7e]+$/.test(key);

export async function tryCall(
  key: string,
  method: TryMethod,
  path: string,
  body?: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<TryResult> {
  const url = `${BASE}/${path}`;
  try {
    const res = await fetchImpl(url, {
      method,
      // Chỉ xác thực bằng khoá; chuyển hướng bị từ chối để khoá không đi tới địa chỉ khác.
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      headers: headersFor(key, body),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const raw = await res.text();
    let parsed: unknown = null;
    let text = raw;
    try {
      parsed = JSON.parse(raw);
      text = JSON.stringify(parsed, null, 2);
    } catch {
      // Không phải JSON (ví dụ trang lỗi của proxy): hiện nguyên văn.
    }
    // Phòng khi một trang lỗi trung gian chép lại header: khoá không được hiện ra.
    text = text.replaceAll(key, KEY_PLACEHOLDER);
    return { method, path: url, status: res.status, remaining: res.headers.get('RateLimit-Remaining'), text, body: parsed };
  } catch {
    return { method, path: url, status: 0, remaining: null, text: '', body: null };
  }
}

export function asPosition(body: unknown): TryPosition | null {
  const p = body as Partial<TryPosition> | null;
  return typeof p?.session_id === 'string' && Array.isArray(p.legal_moves) ? (p as TryPosition) : null;
}

export interface TryGame {
  id: string;
  presets: { name: string }[];
}

/** Game tạo phiên được trong phản hồi `GET /games`. */
export function asGames(body: unknown): TryGame[] | null {
  const games = (body as { games?: unknown } | null)?.games;
  if (!Array.isArray(games)) return null;
  return (games as (Partial<TryGame> & { supported?: boolean })[])
    .filter((g) => typeof g?.id === 'string' && g.supported !== false)
    .map((g) => ({ id: g.id!, presets: Array.isArray(g.presets) ? g.presets : [] }));
}

export interface TrySession {
  session_id: string;
  game: string;
  ply: number;
  terminal: boolean;
}

export function asSessions(body: unknown): TrySession[] | null {
  const list = (body as { sessions?: unknown } | null)?.sessions;
  return Array.isArray(list) ? (list as TrySession[]).filter((s) => typeof s?.session_id === 'string') : null;
}

export interface TryBoard {
  rows: number;
  cols: number;
  cells: ({ piece: string; owner: number } | null)[];
}

/** `board.board` của `Position` (ADR 0002); hình dạng khác thì không vẽ. */
export function asBoard(board: unknown): TryBoard | null {
  const b = (board as { board?: Partial<TryBoard> } | null | undefined)?.board;
  if (!b || !Number.isInteger(b.rows) || !Number.isInteger(b.cols) || !Array.isArray(b.cells)) return null;
  return b.rows! > 0 && b.cols! > 0 && b.rows! * b.cols! === b.cells.length ? (b as TryBoard) : null;
}
