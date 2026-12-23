/**
 * Chi tiết một bot (thang điểm + cấu hình) cho trang quản trị, chỉ đọc và chỉ đọc D1. Đối đầu lấy từ tổng theo cặp (dữ
 * liệu đã ở R2) cộng sổ cũ của những khoá chưa chuyển; điểm qua thời gian từ bảng điểm cộng bản tải lên chưa chuyển. Sức mạnh bot là số liệu nội bộ: chỉ route admin được dùng.
 */

/** Số bản tải lên mới nhất được đọc; mỗi bản tới 1 MiB nên SQLite tự trích phần cần thay vì Worker đọc cả file. */
const HISTORY_UPLOADS = 50;

interface OpponentRow {
  bot: string;
  wins: number;
  draws: number;
  losses: number;
  last_at: number;
}

interface HistoryRow {
  uploaded_at: number;
  spec_hash: string;
  elo: number | null;
  bound: string;
  games: number;
  ordinal: number | null;
}

// Khoá (seed, thang, bộ luật) đã có object R2 thì tổng theo cặp đã gồm sổ cũ, nên chỉ đọc một trong hai.
const MOVED = (t: string) => `EXISTS (SELECT 1 FROM game_master_bot_objects o
  WHERE o.kind = 'ledger' AND o.seed = ${t}.seed AND o.scale = ${t}.scale AND o.spec_hash = ${t}.spec_hash)`;

const COMBINED = `SELECT bot_a, bot_b, spec_hash, a_wins, draws + truncated AS draws, b_wins, last_at
    FROM game_master_bot_pair_stats s WHERE scale = ?1 AND ${MOVED("s")}
  UNION ALL
  SELECT bot_a, bot_b, spec_hash, SUM(result = 'a'), SUM(result IN ('d', 't')), SUM(result = 'b'), MAX(recorded_at)
    FROM game_master_bot_results r WHERE scale = ?1 AND NOT ${MOVED("r")} GROUP BY bot_a, bot_b, spec_hash, seed`;

export async function loadBotDetail(db: D1Database, scale: string, bot: string) {
  const [newest, ledger, uploads, scores] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT spec_hash FROM (${COMBINED}) ORDER BY last_at DESC, spec_hash LIMIT 1`).bind(scale),
    // Một cặp có thể được ghi theo cả hai chiều; ván chạm giới hạn nước ('t') tính là hoà, như khi tính điểm.
    db
      .prepare(
        `SELECT CASE WHEN bot_a = ?2 THEN bot_b ELSE bot_a END AS bot, spec_hash,
                SUM(CASE WHEN bot_a = ?2 THEN a_wins ELSE b_wins END) AS wins,
                SUM(draws) AS draws,
                SUM(CASE WHEN bot_a = ?2 THEN b_wins ELSE a_wins END) AS losses,
                MAX(last_at) AS last_at
         FROM (${COMBINED}) WHERE (bot_a = ?2 OR bot_b = ?2) AND bot_a <> bot_b
         GROUP BY 1, 2 ORDER BY 1`,
      )
      .bind(scale, bot),
    db
      .prepare(
        `SELECT r.created_at AS uploaded_at, s.value ->> 'spec_hash' AS spec_hash, b.value ->> 'elo' AS elo,
                b.value ->> 'bound' AS bound, b.value ->> 'games' AS games, b.value ->> '$.openskill.ordinal' AS ordinal
         FROM (SELECT id, created_at, data FROM game_master_bot_ratings x
               WHERE data <> '' AND NOT EXISTS (SELECT 1 FROM game_master_bot_uploads u WHERE u.ref = 'legacy:' || x.id)
               ORDER BY id DESC LIMIT ?3) r,
              json_each(r.data, '$.scales') s, json_each(s.value, '$.bots') b
         WHERE s.value ->> 'id' = ?1 AND b.value ->> 'bot' = ?2
         ORDER BY r.id`,
      )
      .bind(scale, bot, HISTORY_UPLOADS),
    db
      .prepare(
        `SELECT u.created_at AS uploaded_at, s.spec_hash, s.elo, s.bound, s.games, s.ordinal
         FROM (SELECT ref, created_at FROM game_master_bot_uploads ORDER BY created_at DESC, ref DESC LIMIT ?3) u
         JOIN game_master_bot_scores s ON s.scale = ?1 AND s.bot = ?2 AND s.ref = u.ref`,
      )
      .bind(scale, bot, HISTORY_UPLOADS),
  ]);

  const specHash = (newest!.results[0]?.spec_hash as string | undefined) ?? null;
  const rows = ledger!.results as unknown as (OpponentRow & { spec_hash: string })[];
  // Ván của bộ luật cũ không so được với ván hiện tại: chỉ đếm, không gộp.
  const opponents = rows
    .filter((r) => r.spec_hash === specHash)
    .map((r) => ({ bot: r.bot, wins: r.wins, draws: r.draws, losses: r.losses, lastAt: r.last_at }));
  const otherRulesGames = rows.filter((r) => r.spec_hash !== specHash).reduce((n, r) => n + r.wins + r.draws + r.losses, 0);

  // Chỉ giữ những bản tải lên làm số liệu của bot này đổi.
  let previous = "";
  const history = ([...uploads!.results, ...scores!.results] as unknown as HistoryRow[])
    .sort((a, b) => a.uploaded_at - b.uploaded_at)
    .slice(-HISTORY_UPLOADS)
    .filter((r) => {
      const key = JSON.stringify([r.spec_hash, r.elo, r.bound, r.games, r.ordinal]);
      const changed = key !== previous;
      previous = key;
      return changed;
    })
    .map((r) => ({ uploadedAt: r.uploaded_at, elo: r.elo, bound: r.bound, games: r.games, ordinal: r.ordinal }))
    .reverse();

  return { opponents, otherRulesGames, history };
}
