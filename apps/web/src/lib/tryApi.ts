/**
 * Gọi `/api/v1` cùng origin bằng khoá do người xem dán vào ô "Gọi thử" ở `/developers`. Khoá chỉ đi trong header
 * `Authorization`: không ghi vào storage, URL hay log. Không phụ thuộc React để test được.
 */
const BASE = '/api/v1';

export interface TryPosition {
  session_id: string;
  revision: number;
  ply: number;
  terminal: boolean;
  legal_moves: { code: string }[];
}

/** `status` 0: không nhận được phản hồi. */
export interface TryResult {
  method: string;
  path: string;
  status: number;
  /** Thân phản hồi để hiển thị dạng chữ. */
  text: string;
  body: unknown;
}

/** Khoá chỉ gồm ký tự ASCII in được; chuỗi khác làm `fetch` từ chối header. */
export const isKeyShaped = (key: string) => /^[\x21-\x7e]+$/.test(key);

export async function tryCall(
  key: string,
  method: 'GET' | 'POST' | 'DELETE',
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
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${key}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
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
    return { method, path: url, status: res.status, text, body: parsed };
  } catch {
    return { method, path: url, status: 0, text: '', body: null };
  }
}

export function asPosition(body: unknown): TryPosition | null {
  const p = body as Partial<TryPosition> | null;
  return typeof p?.session_id === 'string' && Array.isArray(p.legal_moves) ? (p as TryPosition) : null;
}
