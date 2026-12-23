/** Đọc và kiểm query, body, tham số đường dẫn của các route `/api/admin/*`. */
import type { z } from "zod";
import { ApiError } from "../errors";

const MAX_BODY_BYTES = 16 * 1024;
export const USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function parseQuery<T extends z.ZodType>(schema: T, query: Record<string, string | undefined>): z.infer<T> {
  const parsed = schema.safeParse(query);
  if (!parsed.success) throw new ApiError(400, "invalid_query", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return parsed.data;
}

export async function parseBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "too_large", "Dữ liệu quá lớn.");
  let json: unknown = {};
  if (text.trim() !== "") {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
    }
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new ApiError(400, "invalid_body", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return parsed.data;
}

export function userIdParam(raw: string): string {
  if (!USER_ID_RE.test(raw)) throw new ApiError(404, "not_found", "Không tìm thấy người dùng.");
  return raw;
}

/** `%` và `_` trong từ khoá là ký tự thường, không phải ký tự đại diện của LIKE. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}
