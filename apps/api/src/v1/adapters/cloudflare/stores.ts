/** Kho phiên, khoá và hạn mức trên D1 (migration `0003`). */
import { LAST_USED_STEP_MS } from "../../core/limits";
import type { KeyStore, Session, SessionStore, UsageStore } from "../../ports";

interface SessionRow {
  id: string;
  user_id: string;
  game_id: string;
  variant: string;
  spec_hash: string;
  players: number;
  version: number;
  revision: number;
  terminal: number;
  state: string;
  history: string;
  prefix: string;
  checkpoints: string;
  suggestion: string | null;
  created_at: number;
  expires_at: number;
}

const toSession = (r: SessionRow): Session => ({
  id: r.id,
  userId: r.user_id,
  gameId: r.game_id,
  variant: JSON.parse(r.variant),
  specHash: r.spec_hash,
  players: r.players,
  version: r.version,
  revision: r.revision,
  terminal: r.terminal === 1,
  state: r.state,
  history: JSON.parse(r.history),
  prefix: JSON.parse(r.prefix),
  checkpoints: JSON.parse(r.checkpoints),
  suggestion: r.suggestion === null ? null : JSON.parse(r.suggestion),
  createdAt: r.created_at,
  expiresAt: r.expires_at,
});

const suggestionJson = (s: Session) => (s.suggestion ? JSON.stringify(s.suggestion) : null);

export function d1SessionStore(db: D1Database): SessionStore {
  return {
    async create(s, max, now) {
      const { meta } = await db
        .prepare(
          `INSERT INTO game_master_api_sessions
             (id, user_id, game_id, variant, spec_hash, players, version, revision, ply, terminal, state, history, prefix,
              checkpoints, suggestion, created_at, expires_at)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17
           WHERE (SELECT COUNT(*) FROM game_master_api_sessions WHERE user_id = ?2 AND expires_at > ?18) < ?19`,
        )
        .bind(
          s.id,
          s.userId,
          s.gameId,
          JSON.stringify(s.variant),
          s.specHash,
          s.players,
          s.version,
          s.revision,
          s.history.length,
          s.terminal ? 1 : 0,
          s.state,
          JSON.stringify(s.history),
          JSON.stringify(s.prefix),
          JSON.stringify(s.checkpoints),
          suggestionJson(s),
          s.createdAt,
          s.expiresAt,
          now,
          max,
        )
        .run();
      return meta.changes > 0;
    },

    async get(id, userId, now) {
      const row = await db
        .prepare("SELECT * FROM game_master_api_sessions WHERE id = ? AND user_id = ? AND expires_at > ?")
        .bind(id, userId, now)
        .first<SessionRow>();
      return row && toSession(row);
    },

    async list(userId, now) {
      const { results } = await db
        .prepare(
          `SELECT id, game_id, ply, terminal, created_at, expires_at FROM game_master_api_sessions
           WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC, id`,
        )
        .bind(userId, now)
        .all<Pick<SessionRow, "id" | "game_id" | "terminal" | "created_at" | "expires_at"> & { ply: number }>();
      return results.map((r) => ({
        id: r.id,
        gameId: r.game_id,
        ply: r.ply,
        terminal: r.terminal === 1,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
      }));
    },

    async update(s, expectedVersion) {
      const { meta } = await db
        .prepare(
          `UPDATE game_master_api_sessions
           SET version = ?, revision = ?, ply = ?, terminal = ?, state = ?, history = ?, prefix = ?, checkpoints = ?,
               suggestion = ?,
               expires_at = MAX(expires_at, ?)
           WHERE id = ? AND user_id = ? AND version = ?`,
        )
        .bind(
          s.version,
          s.revision,
          s.history.length,
          s.terminal ? 1 : 0,
          s.state,
          JSON.stringify(s.history),
          JSON.stringify(s.prefix),
          JSON.stringify(s.checkpoints),
          suggestionJson(s),
          s.expiresAt,
          s.id,
          s.userId,
          expectedVersion,
        )
        .run();
      return meta.changes > 0;
    },

    async extend(id, userId, expiresAt) {
      await db
        .prepare("UPDATE game_master_api_sessions SET expires_at = MAX(expires_at, ?) WHERE id = ? AND user_id = ?")
        .bind(expiresAt, id, userId)
        .run();
    },

    async delete(id, userId, now) {
      const { meta } = await db
        .prepare("DELETE FROM game_master_api_sessions WHERE id = ? AND user_id = ? AND expires_at > ?")
        .bind(id, userId, now)
        .run();
      return meta.changes > 0;
    },

    async purge(now) {
      return (await db.prepare("DELETE FROM game_master_api_sessions WHERE expires_at <= ?").bind(now).run()).meta.changes;
    },
  };
}

export function d1KeyStore(db: D1Database): KeyStore {
  return {
    async findOwner(keyHash) {
      const row = await db
        .prepare(
          `SELECT k.user_id, EXISTS (SELECT 1 FROM game_master_user_bans b WHERE b.user_id = k.user_id) AS locked,
             q.daily_calls, q.daily_credits
           FROM game_master_api_keys k LEFT JOIN game_master_api_quotas q ON q.user_id = k.user_id WHERE k.key_hash = ?`,
        )
        .bind(keyHash)
        .first<{ user_id: string; locked: number; daily_calls: number | null; daily_credits: number | null }>();
      return row && { userId: row.user_id, locked: row.locked === 1, quota: { calls: row.daily_calls, credits: row.daily_credits } };
    },

    async markUsed(keyHash, now) {
      await db
        .prepare(
          `UPDATE game_master_api_keys SET last_used_at = ?1
           WHERE key_hash = ?2 AND (last_used_at IS NULL OR last_used_at <= ?3)`,
        )
        .bind(now, keyHash, now - LAST_USED_STEP_MS)
        .run();
    },
  };
}

export function d1UsageStore(db: D1Database): UsageStore {
  return {
    // Một câu lệnh nguyên tử: đã đủ ngưỡng thì WHERE chặn UPDATE, không ghi thêm và không trả dòng nào.
    countCall: (userId, day, limit) =>
      db
        .prepare(
          // `WHERE ?3 > 0`: hạn mức riêng bằng 0 thì cả lần gọi đầu tiên trong ngày cũng bị chặn.
          `INSERT INTO game_master_api_usage (user_id, day, calls, credits) SELECT ?1, ?2, 1, 0 WHERE ?3 > 0
           ON CONFLICT (user_id, day) DO UPDATE SET calls = calls + 1 WHERE calls < ?3
           RETURNING calls, credits`,
        )
        .bind(userId, day, limit)
        .first<{ calls: number; credits: number }>(),

    // Dòng của ngày có thể chưa có khi request bắc qua 0 giờ UTC.
    async chargeCredits(userId, day, amount, limit) {
      const row = await db
        .prepare(
          // Hoàn credit (`?3 < 0`) luôn được, kể cả khi admin vừa hạ hạn mức xuống dưới mức đã dùng.
          `INSERT INTO game_master_api_usage (user_id, day, calls, credits) SELECT ?1, ?2, 0, MAX(0, ?3) WHERE ?3 <= ?4
           ON CONFLICT (user_id, day) DO UPDATE SET credits = MAX(0, credits + ?3) WHERE ?3 < 0 OR credits + ?3 <= ?4
           RETURNING credits`,
        )
        .bind(userId, day, amount, limit)
        .first<{ credits: number }>();
      return row && row.credits;
    },

    async purge(beforeDay) {
      return (await db.prepare("DELETE FROM game_master_api_usage WHERE day < ?").bind(beforeDay).run()).meta.changes;
    },
  };
}
