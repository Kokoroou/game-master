import { Hono } from "hono";
import { normalizeDisplayName, normalizeHandle } from "../account";
import { ApiError } from "../errors";
import { requireUser } from "../session";
import type { AppEnv } from "../types";
import { myDataRoutes } from "./my-data";

/** Tài khoản của người đang đăng nhập; gắn dưới `/api/me` (GET `/api/me` nằm ở index.ts). */
export const accountRoutes = new Hono<AppEnv>();
// Phiên đăng nhập và tải dữ liệu.
accountRoutes.route("/", myDataRoutes);

/** Sửa hồ sơ: `{ displayName?, handle? }`; `handle: null` hoặc `""` để bỏ handle. */
accountRoutes.patch("/", async (c) => {
  const user = requireUser(c);
  let body: { displayName?: unknown; handle?: unknown };
  try {
    body = (await c.req.json()) as typeof body;
  } catch {
    throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
  }
  if (body === null || typeof body !== "object") throw new ApiError(400, "invalid_json", "Body phải là object.");
  const displayName = "displayName" in body ? normalizeDisplayName(body.displayName) : user.displayName;
  const handle = "handle" in body ? normalizeHandle(body.handle) : user.handle;
  const db = c.env.DB;
  if (handle && handle !== user.handle) {
    const taken = await db.prepare("SELECT 1 AS x FROM game_master_users WHERE handle = ? AND id <> ?").bind(handle, user.id).first();
    if (taken) throw new ApiError(409, "handle_taken", "Handle này đã có người dùng.");
  }
  try {
    await db.prepare("UPDATE game_master_users SET display_name = ?, handle = ? WHERE id = ?").bind(displayName, handle, user.id).run();
  } catch (e) {
    if (e instanceof Error && e.message.includes("UNIQUE")) throw new ApiError(409, "handle_taken", "Handle này đã có người dùng.");
    throw e;
  }
  return c.json({ user: { id: user.id, displayName, handle, avatarUrl: user.avatarUrl } });
});

/** Kiểm nhanh một handle còn trống không (dùng khi gõ ở bước tạo tài khoản và trang tài khoản). */
accountRoutes.get("/handle-available", async (c) => {
  let handle: string | null;
  try {
    handle = normalizeHandle(c.req.query("handle") ?? "");
  } catch (e) {
    if (e instanceof ApiError) return c.json({ available: false, reason: e.code, message: e.message });
    throw e;
  }
  if (!handle) return c.json({ available: false, reason: "bad_handle", message: "Chưa nhập handle." });
  const auth = c.get("auth");
  const row = await c.env.DB.prepare("SELECT id FROM game_master_users WHERE handle = ?").bind(handle).first<{ id: string }>();
  const available = !row || row.id === auth?.id;
  return c.json({ available, handle, reason: available ? null : "handle_taken", message: available ? null : "Handle này đã có người dùng." });
});
