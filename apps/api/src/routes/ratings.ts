import { Hono } from "hono";
import { ApiError } from "../errors";
import type { AppEnv } from "../types";

export const ratingRoutes = new Hono<AppEnv>();

const GAME_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const CONSERVATIVE = "(r.mu - 3.0 * r.sigma)"; // khớp idx_ratings_conservative
const MAX_LIMIT = 100;

interface RatingRow {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  mu: number;
  sigma: number;
  games_played: number;
  algorithm: "elo" | "weng_lin";
  updated_at: number;
  score: number;
}

function parseGameId(raw: string): string {
  if (!GAME_ID_RE.test(raw)) throw new ApiError(400, "invalid_game_id", "gameId không hợp lệ.");
  return raw;
}

function parseIntParam(raw: string | undefined, def: number, min: number, max: number): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Math.min(Math.max(Number.isFinite(n) ? n : def, min), max);
}

/** Không có email hay bất kỳ trường riêng tư nào. `rating` là điểm hiển thị (Elo = mu, Weng-Lin = mu - 3*sigma). */
function toDto(r: RatingRow, rank: number) {
  return {
    rank,
    userId: r.user_id,
    displayName: r.display_name,
    avatarUrl: r.avatar_url,
    algorithm: r.algorithm,
    rating: r.score,
    mu: r.mu,
    sigma: r.sigma,
    gamesPlayed: r.games_played,
    updatedAt: r.updated_at,
  };
}

const SELECT = `SELECT r.user_id, u.display_name, u.avatar_url, r.mu, r.sigma, r.games_played, r.algorithm, r.updated_at,
  ${CONSERVATIVE} AS score FROM game_master_ratings r JOIN game_master_users u ON u.id = r.user_id`;

ratingRoutes.get("/:gameId/me", async (c) => {
  const gameId = parseGameId(c.req.param("gameId"));
  const auth = c.get("auth");
  if (!auth) throw new ApiError(401, "unauthorized", "Cần đăng nhập.");
  const row = await c.env.DB.prepare(`${SELECT} WHERE r.game_id = ? AND r.user_id = ?`)
    .bind(gameId, auth.id)
    .first<RatingRow>();
  if (!row) return c.json({ gameId, rating: null });
  const better = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM game_master_ratings r WHERE r.game_id = ? AND ${CONSERVATIVE} > ?`)
    .bind(gameId, row.score)
    .first<{ n: number }>();
  return c.json({ gameId, rating: toDto(row, (better?.n ?? 0) + 1) });
});

ratingRoutes.get("/:gameId", async (c) => {
  const gameId = parseGameId(c.req.param("gameId"));
  const limit = parseIntParam(c.req.query("limit"), 50, 1, MAX_LIMIT);
  const offset = parseIntParam(c.req.query("offset"), 0, 0, 1_000_000);
  const [{ results }, total] = await Promise.all([
    c.env.DB.prepare(`${SELECT} WHERE r.game_id = ? ORDER BY ${CONSERVATIVE} DESC, r.user_id LIMIT ? OFFSET ?`)
      .bind(gameId, limit, offset)
      .all<RatingRow>(),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_ratings WHERE game_id = ?").bind(gameId).first<{ n: number }>(),
  ]);
  // Hạng cạnh tranh: người cùng điểm chung hạng. Tính trên trang hiện tại, bắt đầu từ số người đứng trên trang.
  let rank = offset;
  let prevScore: number | null = null;
  let prevRank = 0;
  const ratings = results.map((r, i) => {
    rank = offset + i + 1;
    if (prevScore !== null && r.score === prevScore) rank = prevRank;
    prevScore = r.score;
    prevRank = rank;
    return toDto(r, rank);
  });
  return c.json({ gameId, total: total?.n ?? 0, limit, offset, ratings });
});
