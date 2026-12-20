import { ApiError } from "./errors";

export const DISPLAY_NAME_MAX = 40;
export const HANDLE_MIN = 3;
export const HANDLE_MAX = 20;
const HANDLE_RE = /^[a-z0-9_]{3,20}$/;

/** Handle dễ bị nhầm với trang hoặc vai trò của hệ thống. */
const RESERVED_HANDLES = new Set([
  "admin", "administrator", "api", "root", "system", "support", "staff", "mod", "moderator",
  "login", "logout", "signup", "account", "me", "play", "guide", "bot", "bots", "game", "games",
  "gamemaster", "game_master", "null", "undefined", "anonymous", "guest", "khach",
]);

/** Cắt khoảng trắng, gộp khoảng trắng liên tiếp, bỏ ký tự điều khiển. Ném 422 nếu rỗng hoặc quá dài. */
export function normalizeDisplayName(raw: unknown): string {
  if (typeof raw !== "string") throw new ApiError(422, "bad_display_name", "Tên hiển thị phải là chuỗi.");
  // eslint-disable-next-line no-control-regex
  const name = raw.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
  if (name.length === 0) throw new ApiError(422, "bad_display_name", "Tên hiển thị không được để trống.");
  if ([...name].length > DISPLAY_NAME_MAX) {
    throw new ApiError(422, "bad_display_name", `Tên hiển thị tối đa ${DISPLAY_NAME_MAX} ký tự.`);
  }
  return name;
}

/** `null`/chuỗi rỗng → không đặt handle. Còn lại chuẩn hoá chữ thường, bỏ `@` đầu và kiểm định dạng. */
export function normalizeHandle(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") throw new ApiError(422, "bad_handle", "Handle phải là chuỗi.");
  const h = raw.trim().replace(/^@/, "").toLowerCase();
  if (h === "") return null;
  if (!HANDLE_RE.test(h)) {
    throw new ApiError(
      422,
      "bad_handle",
      `Handle gồm ${HANDLE_MIN}–${HANDLE_MAX} ký tự: chữ thường không dấu, số hoặc dấu gạch dưới.`,
    );
  }
  if (RESERVED_HANDLES.has(h)) throw new ApiError(422, "reserved_handle", "Handle này dành cho hệ thống, hãy chọn tên khác.");
  return h;
}

/** Gợi ý handle từ phần trước @ của email hoặc tên hiển thị (bỏ dấu tiếng Việt). Có thể đã bị người khác dùng. */
export function suggestHandle(displayName: string, email: string | null): string {
  const source = email?.split("@")[0] || displayName;
  let h = source
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_")
    .slice(0, HANDLE_MAX);
  if (h.length < HANDLE_MIN || RESERVED_HANDLES.has(h)) h = `nguoichoi_${h}`.replace(/_+$/, "").slice(0, HANDLE_MAX);
  if (h.length < HANDLE_MIN) h = "nguoichoi";
  return h;
}

/** Đường dẫn quay lại sau khi đăng nhập: chỉ chấp nhận đường dẫn tương đối cùng origin, không phải /api. */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 200) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  if (raw === "/api" || raw.startsWith("/api/") || raw.startsWith("/login") || raw.startsWith("/en/login")) return null;
  return raw;
}
