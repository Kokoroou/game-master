/**
 * Sổ kết quả đấu bot: mỗi ván một dòng, chỉ ghi thêm. Mã dòng tăng dần do máy chủ cấp; ván đã có (cùng thang, bộ luật, seed,
 * cặp bot và số thứ tự) được bỏ qua, nên gửi lại cùng kết quả không tạo dòng mới.
 */
import type { Ratings } from "./botRatings";

/**
 * Một câu lệnh cho cả file, vì số ván lớn hơn nhiều giới hạn số câu lệnh của D1. Mỗi ký tự của `results` là một ván
 * (`-` chưa đấu); hai bot đổi ghế sau mỗi ván, `a` đi trước ở ván có số thứ tự chẵn.
 */
export function ledgerStmt(db: D1Database, ratings: Ratings, now: number): D1PreparedStatement {
  const pairs = ratings.scales.flatMap((s) =>
    s.pairs.map((p) => [s.id, s.game, s.preset, s.spec_hash, p.a_bot, p.b_bot, p.results] as const),
  );
  const longest = pairs.reduce((n, p) => Math.max(n, p[6].length), 0);
  return db
    .prepare(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < ?2),
       p AS (SELECT key AS k, value ->> 0 AS scale, value ->> 1 AS game, value ->> 2 AS preset, value ->> 3 AS spec_hash,
                    value ->> 4 AS bot_a, value ->> 5 AS bot_b, value ->> 6 AS results FROM json_each(?1))
       INSERT OR IGNORE INTO game_master_bot_results
         (scale, game, preset, spec_hash, seed, bot_a, bot_b, game_index, first_seat, result, recorded_at)
       SELECT p.scale, p.game, p.preset, p.spec_hash, ?3, p.bot_a, p.bot_b, n.i,
              CASE n.i % 2 WHEN 0 THEN 'a' ELSE 'b' END, substr(p.results, n.i + 1, 1), ?4
       FROM p JOIN n ON n.i < length(p.results)
       WHERE substr(p.results, n.i + 1, 1) <> '-'
       ORDER BY p.k, n.i`,
    )
    .bind(JSON.stringify(pairs), longest, ratings.seed, now);
}
