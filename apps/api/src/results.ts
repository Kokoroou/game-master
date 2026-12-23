/**
 * Hạn giữ lịch sử ván và sổ kết quả đấu (migration `0012`).
 *
 * Lịch sử ván (nước đi) giữ 7 ngày, tính từ:
 * - ván đã xong: lúc kết thúc (`matches.finished_at`, `games.created_at`);
 * - trận trực tuyến chưa xong (đang chờ hoặc đang chơi): lần hoạt động gần nhất (`matches.updated_at`: tạo, có người vào,
 *   có nước đi). Trận còn người đi không bao giờ bị xoá;
 * - ván lưu: lần ghi gần nhất (`archived_games.expires_at`).
 *
 * Kết quả (không có nước đi) vào sổ ngay khi ván xong; lúc dọn ghi bù ván cũ chưa có trong sổ, trong cùng giao dịch với
 * lệnh xoá, nên không ghi được thì không xoá. Mọi lệnh ghi đều idempotent.
 */
import { headerResult, parseHeader } from "./notation";

export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

const COLUMNS =
  "source, source_id, game_id, variant, spec_hash, seed, players, end_reason, move_count, verified, started_at, ended_at, recorded_at";
const SEAT_COLUMNS = "result_id, seat, kind, user_id, bot_level, bot_version, place, think_ms, move_count";

/** Hạng của ghế `e.key` trong mảng `returns` ở `column`: 1 + số ghế điểm cao hơn. */
const placeSql = (column: string) => `1 + (SELECT COUNT(*) FROM json_each(${column}, '$.returns') o WHERE o.value > e.value)`;

/** Gộp `matches.move_times` cho ghế `e.key`; NULL khi trận không có đủ thời điểm (đi trước migration `0013`). */
const seatTimesSql = (aggregate: string) => `CASE WHEN m.move_times IS NOT NULL THEN
  (SELECT ${aggregate} FROM json_each(m.move_times) t WHERE t.value ->> '$[1]' = e.key) END`;

/** Trận bị dừng vì một người chơi xoá tài khoản không có kết quả, không vào sổ. */
const PLAYED = "m.result ->> '$.abandoned' IS NULL";

/**
 * Trận trực tuyến đã xong (máy chủ chứng kiến) → sổ. `filter` là điều kiện trên `m`, tham số đánh số từ `?2`;
 * `?1` là thời điểm ghi.
 */
export function matchResultStmts(db: D1Database, now: number, filter = "1", ...binds: unknown[]): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `INSERT OR IGNORE INTO game_master_match_results (${COLUMNS})
         SELECT 'match', m.id, m.game_id, m.variant, m.spec_hash, m.seed, m.players, 'rules', m.move_count, 1, m.created_at,
           m.finished_at, ?1
         FROM game_master_matches m WHERE m.status = 'finished' AND ${PLAYED} AND (${filter})
         ORDER BY m.finished_at, m.id`,
      )
      .bind(now, ...binds),
    db
      .prepare(
        `INSERT OR IGNORE INTO game_master_match_result_seats (${SEAT_COLUMNS})
         SELECT r.id, e.key, 'user', s.user_id, NULL, NULL, ${placeSql("m.result")},
           ${seatTimesSql("COALESCE(SUM(t.value ->> '$[2]'), 0)")}, ${seatTimesSql("COUNT(*)")}
         FROM game_master_matches m
         JOIN game_master_match_results r ON r.source = 'match' AND r.source_id = m.id
         JOIN json_each(m.result, '$.returns') e
         LEFT JOIN game_master_match_seats s ON s.match_id = m.id AND s.seat = e.key
         WHERE r.recorded_at = ?1 AND (${filter})`,
      )
      .bind(now, ...binds),
  ];
}

/**
 * Ván tự gửi qua `POST /api/games` → sổ, chưa xác thực. Chỉ giữ id của người gửi: id ở ghế khác là lời khai. Bỏ qua ván
 * sinh từ trận trực tuyến (đã ghi theo trận) và dòng đã bỏ nước đi.
 */
export function recordResultStmts(db: D1Database, now: number, filter = "1", ...binds: unknown[]): D1PreparedStatement[] {
  const where = `g.moves <> '[]' AND NOT EXISTS (SELECT 1 FROM game_master_matches m WHERE m.game_pk = g.id) AND (${filter})`;
  const seat = (field: string) => `json_extract(g.seats, '$[' || e.key || '].${field}')`;
  return [
    db
      .prepare(
        `INSERT OR IGNORE INTO game_master_match_results (${COLUMNS})
         SELECT 'record', g.id, g.game_id, COALESCE(g.variant, '{}'), g.spec_hash, g.seed, g.players, 'rules',
           json_array_length(g.moves), 0, NULL, g.created_at, ?1
         FROM game_master_games g WHERE ${where}
         ORDER BY g.created_at, g.id`,
      )
      .bind(now, ...binds),
    db
      .prepare(
        `INSERT OR IGNORE INTO game_master_match_result_seats (${SEAT_COLUMNS})
         SELECT r.id, e.key,
           CASE WHEN ${seat("botLevel")} IS NOT NULL THEN 'bot' WHEN ${seat("userId")} IS NOT NULL THEN 'user' ELSE 'guest' END,
           CASE WHEN ${seat("userId")} = g.created_by THEN g.created_by END,
           ${seat("botLevel")}, NULL, ${placeSql("g.result")}, ${seat("thinkMs")}, ${seat("moveCount")}
         FROM game_master_games g
         JOIN game_master_match_results r ON r.source = 'record' AND r.source_id = g.id
         JOIN json_each(g.result, '$.returns') e
         WHERE r.recorded_at = ?1 AND ${where}`,
      )
      .bind(now, ...binds),
  ];
}

export interface SavedResult {
  id: string;
  userId: string;
  gameId: string;
  variant: string;
  specHash: string;
  seed: string;
  players: number;
  moveCount: number;
  endedAt: number;
  seats: { kind: "user" | "bot" | "guest"; userId: string | null; botLevel: number | null; botVersion: string | null; place: number; thinkMs: number | null; moveCount: number | null }[];
}

/**
 * Ván web tự lưu đã xong → sổ, chưa xác thực. Chỉ ghi khi dòng `archived_games` còn đúng bản này (`notation`), nên đặt
 * trong cùng batch sau lệnh lưu hoặc trước lệnh xoá.
 */
export function archiveResultStmts(db: D1Database, now: number, rows: (SavedResult & { notation: string })[]): D1PreparedStatement[] {
  const json = JSON.stringify(rows);
  const from = `json_each(?2) x
    JOIN game_master_archived_games a ON a.id = x.value ->> 'id' AND a.user_id = x.value ->> 'userId'
      AND a.notation = x.value ->> 'notation' AND a.source = 'play'`;
  return [
    db
      .prepare(
        `INSERT OR IGNORE INTO game_master_match_results (${COLUMNS})
         SELECT 'archive', a.id, x.value ->> 'gameId', x.value ->> 'variant', x.value ->> 'specHash', x.value ->> 'seed',
           x.value ->> 'players', 'rules', x.value ->> 'moveCount', 0, NULL, x.value ->> 'endedAt', ?1
         FROM ${from} WHERE 1 ORDER BY a.created_at, a.id`,
      )
      .bind(now, json),
    db
      .prepare(
        `INSERT OR IGNORE INTO game_master_match_result_seats (${SEAT_COLUMNS})
         SELECT r.id, s.key, s.value ->> 'kind', s.value ->> 'userId', s.value ->> 'botLevel', s.value ->> 'botVersion',
           s.value ->> 'place', s.value ->> 'thinkMs', s.value ->> 'moveCount'
         FROM ${from}
         JOIN game_master_match_results r ON r.source = 'archive' AND r.source_id = a.id AND r.recorded_at = ?1
         JOIN json_each(x.value, '$.seats') s`,
      )
      .bind(now, json),
  ];
}

export interface ExpiredArchiveRow {
  id: string;
  user_id: string;
  game_id: string;
  variant: string;
  players: number;
  seats: string | null;
  winner: number | null;
  move_count: number;
  notation: string;
  source: "play" | "import";
  created_at: number;
}

/**
 * Ghi bù cho một ván lưu cũ, chỉ từ các cột và dòng đầu của GMN1 (không phát lại, để vẫn ghi được khi luật đã đổi).
 * `null` nếu không phải ván đã chơi xong.
 */
export function savedResultOfRow(row: ExpiredArchiveRow): (SavedResult & { notation: string }) | null {
  if (row.source !== "play" || !headerResult(row.notation).finished) return null;
  let specHash = "";
  let seed = "0";
  try {
    specHash = parseHeader(row.notation).hash ?? "";
    seed = /(?:^|\s)S(\d{1,20})~?(?=\s|$)/.exec(row.notation.split("\n", 1)[0]!)?.[1] ?? "0";
  } catch {
    // Header không đọc được: vẫn giữ kết quả.
  }
  const seats = row.seats
    ? (JSON.parse(row.seats) as { userId: string | null; botLevel: number | null; botVersion?: string; thinkMs?: number; moveCount?: number }[])
    : [];
  return {
    id: row.id,
    userId: row.user_id,
    notation: row.notation,
    gameId: row.game_id,
    variant: row.variant,
    specHash,
    seed,
    players: row.players,
    moveCount: row.move_count,
    endedAt: row.created_at,
    seats: Array.from({ length: row.players }, (_, i) => {
      const s = seats[i];
      return {
        kind: s?.botLevel != null ? "bot" : s?.userId != null ? "user" : "guest",
        userId: s?.userId === row.user_id ? row.user_id : null,
        botLevel: s?.botLevel ?? null,
        botVersion: s?.botVersion ?? null,
        place: row.winner === null || row.winner === i ? 1 : 2,
        thinkMs: s?.thinkMs ?? null,
        moveCount: s?.moveCount ?? null,
      };
    }),
  };
}

/**
 * Dọn trận trực tuyến và ván trong `games` quá hạn, một giao dịch: ghi bù sổ rồi mới xoá. Ván đã tính hạng giữ lại dòng
 * (xoá sẽ kéo theo `rating_events`) nhưng bỏ nước đi và seed.
 */
export async function purgeGameHistory(db: D1Database, now: number): Promise<{ matches: number; games: number }> {
  const cutoff = now - RETENTION_MS;
  const rated = "EXISTS (SELECT 1 FROM game_master_rating_events e WHERE e.game_pk = game_master_games.id)";
  const linked = "EXISTS (SELECT 1 FROM game_master_matches m WHERE m.game_pk = game_master_games.id)";
  const results = await db.batch([
    ...matchResultStmts(db, now),
    ...recordResultStmts(db, now),
    db
      .prepare(
        `DELETE FROM game_master_matches WHERE (status <> 'finished' AND updated_at <= ?1)
           OR (status = 'finished' AND finished_at <= ?1 AND (result ->> '$.abandoned' IS NOT NULL OR EXISTS (
             SELECT 1 FROM game_master_match_results r WHERE r.source = 'match' AND r.source_id = game_master_matches.id)))
         RETURNING id`,
      )
      .bind(cutoff),
    db
      .prepare(`UPDATE game_master_games SET moves = '[]', seed = '0' WHERE created_at <= ? AND moves <> '[]' AND ${rated} AND NOT ${linked}`)
      .bind(cutoff),
    db.prepare(`DELETE FROM game_master_games WHERE created_at <= ? AND NOT ${rated} AND NOT ${linked}`).bind(cutoff),
  ]);
  const [matches, redacted, deleted] = results.slice(-3);
  // `meta.changes` của lệnh xoá trận tính cả ghế bị xoá theo, nên đếm bằng RETURNING.
  return { matches: matches!.results.length, games: (redacted!.meta.changes ?? 0) + (deleted!.meta.changes ?? 0) };
}
