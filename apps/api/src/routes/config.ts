import { Hono } from "hono";
import { loadBotConfig } from "../admin/botConfig";
import type { AppEnv } from "../types";

/** Cấu hình công khai, chỉ đọc. Web /play đọc để biết mức bot nào bật và số mô phỏng mỗi mức. */
export const configRoutes = new Hono<AppEnv>();

configRoutes.get("/bots", async (c) => {
  const { config, updatedAt } = await loadBotConfig(c.env.DB);
  return c.json({ config, updatedAt });
});
