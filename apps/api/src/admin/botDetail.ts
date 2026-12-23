/**
 * Chi tiết một bot (thang điểm + cấu hình) cho trang quản trị, chỉ đọc. Đối đầu lấy từ sổ kết quả từng ván, điểm qua thời
 * gian lấy từ các bản tải lên còn lưu. Sức mạnh bot là số liệu nội bộ: chỉ route admin được dùng.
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

export async function loadBotDetail(db: D1Database, scale: string, bot: string) {
  const [newest, ledger, uploads] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT spec_hash FROM game_master_bot_results WHERE scale = ? ORDER BY id DESC LIMIT 1").bind(scale),
    // Một cặp có thể được ghi theo cả hai chiều; ván chạm giới hạn nước ('t') tính là hoà, như khi tính điểm.
    db
      .prepare(
        `SELECT CASE WHEN bot_a = ?2 THEN bot_b ELSE bot_a END AS bot, spec_hash,
                SUM(result = CASE WHEN bot_a = ?2 THEN 'a' ELSE 'b' END) AS wins,
                SUM(result IN ('d', 't')) AS draws,
                SUM(result = CASE WHEN bot_a = ?2 THEN 'b' ELSE 'a' END) AS losses,
                MAX(recorded_at) AS last_at
         FROM game_master_bot_results WHERE scale = ?1 AND (bot_a = ?2 OR bot_b = ?2) AND bot_a <> bot_b
         GROUP BY 1, 2 ORDER BY 1`,
      )
      .bind(scale, bot),
    db
      .prepare(
        `SELECT r.created_at AS uploaded_at, s.value ->> 'spec_hash' AS spec_hash, b.value ->> 'elo' AS elo,
                b.value ->> 'bound' AS bound, b.value ->> 'games' AS games, b.value ->> '$.openskill.ordinal' AS ordinal
         FROM (SELECT id, created_at, data FROM game_master_bot_ratings ORDER BY id DESC LIMIT ?3) r,
              json_each(r.data, '$.scales') s, json_each(s.value, '$.bots') b
         WHERE s.value ->> 'id' = ?1 AND b.value ->> 'bot' = ?2
         ORDER BY r.id`,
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
  const history = (uploads!.results as unknown as HistoryRow[])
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
