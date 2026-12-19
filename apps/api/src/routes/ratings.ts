import { Hono } from "hono";
import { ApiError } from "../errors";
import type { AppEnv } from "../types";

export const ratingRoutes = new Hono<AppEnv>();

ratingRoutes.get("/:gameId", async (c) => {
  const gameId = c.req.param("gameId");
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(gameId)) throw new ApiError(400, "invalid_game_id", "gameId không hợp lệ.");
  const limit = Math.min(Math.max(Number.parseInt(c.req.query("limit") ?? "50", 10) || 50, 1), 100);
  const { results } = await c.env.DB.prepare(
    `SELECT r.user_id, u.display_name, u.avatar_url, r.mu, r.sigma, r.games_played
     FROM ratings r JOIN users u ON u.id = r.user_id
     WHERE r.game_id = ? ORDER BY r.mu DESC LIMIT ?`,
  )
    .bind(gameId, limit)
    .all<{ user_id: string; display_name: string; avatar_url: string | null; mu: number; sigma: number; games_played: number }>();
  return c.json({
    gameId,
    ratings: results.map((r) => ({
      userId: r.user_id,
      displayName: r.display_name,
      avatarUrl: r.avatar_url,
      mu: r.mu,
      sigma: r.sigma,
      gamesPlayed: r.games_played,
    })),
  });
});
