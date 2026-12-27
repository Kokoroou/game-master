/**
 * Chia việc đấu bot: máy chủ giữ kết quả từng cặp, giao mỗi máy một lô (một dải ván của một cặp) có hạn, và nhận mỗi lô
 * đúng một lần. Máy chủ không chạy engine: máy đấu khai danh sách cặp của kế hoạch, điểm vẫn do `gm ratings` tính.
 */

/** Lô không được gia hạn trong chừng này thì các ván trở về hàng đợi. */
export const LEASE_MS = 20 * 60_000;
export const MAX_LOT_GAMES = 200;

export interface PairRow {
  scale: string;
  bot_a: string;
  bot_b: string;
  game: string;
  preset: string | null;
  spec_hash: string;
  results: string;
  ms: number | null;
}

export interface LotRow {
  id: number;
  scale: string;
  bot_a: string;
  bot_b: string;
  from_index: number;
  count: number;
  worker: string;
  claimed_at: number;
  renewed_at: number;
  expires_at: number;
}

export interface PlannedLot {
  pair: PairRow;
  from: number;
  count: number;
}

const pairKey = (p: { scale: string; bot_a: string; bot_b: string }) => `${p.scale}|${p.bot_a}|${p.bot_b}`;
const played = (results: string) => results.length - (results.split("-").length - 1);

/** Đoạn ván liền nhau đầu tiên chưa đấu và chưa ai giữ. */
function firstFree(results: string, held: LotRow[], max: number): { from: number; count: number } | null {
  const free = (i: number) => results[i] === "-" && !held.some((l) => i >= l.from_index && i < l.from_index + l.count);
  let from = 0;
  while (from < results.length && !free(from)) from++;
  if (from === results.length) return null;
  let count = 1;
  while (count < max && from + count < results.length && free(from + count)) count++;
  return { from, count };
}

/**
 * Các lô có thể giao, ưu tiên cặp còn ít ván nhất (đủ đối thủ trước), rồi theo thứ tự kế hoạch. Cỡ lô vừa `seconds` giây
 * trên `threads` luồng theo thời gian đo được của cặp; chưa đo thì hai ván mỗi luồng.
 */
export function planLots(pairs: PairRow[], held: LotRow[], seconds: number, threads: number): PlannedLot[] {
  const byPair = new Map<string, LotRow[]>();
  for (const lot of held) byPair.set(pairKey(lot), [...(byPair.get(pairKey(lot)) ?? []), lot]);
  return pairs
    .map((pair, order) => ({ pair, order, done: played(pair.results) }))
    .sort((x, y) => x.done - y.done || x.order - y.order)
    .flatMap(({ pair }) => {
      const fits = pair.ms ? Math.floor((seconds * 1000 * threads) / pair.ms) : 2 * threads;
      const lot = firstFree(pair.results, byPair.get(pairKey(pair)) ?? [], Math.min(MAX_LOT_GAMES, Math.max(1, fits)));
      return lot ? [{ pair, ...lot }] : [];
    });
}

/** Chỉ đọc các thang được hỏi: D1 tính tiền theo dòng đọc, và một máy thường chỉ đấu một game. */
export async function loadPairs(db: D1Database, seed: number, scales: string[]): Promise<PairRow[]> {
  const { results } = await db
    .prepare(
      `SELECT scale, bot_a, bot_b, game, preset, spec_hash, results, ms FROM game_master_bot_pairs
       WHERE seed = ?1 AND scale IN (SELECT value FROM json_each(?2)) ORDER BY position`,
    )
    .bind(seed, JSON.stringify(scales))
    .all<PairRow>();
  return results;
}

/** Lô còn hạn. */
export async function heldLots(db: D1Database, seed: number, now: number): Promise<LotRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, scale, bot_a, bot_b, from_index, count, worker, claimed_at, renewed_at, expires_at
       FROM game_master_bot_lots WHERE seed = ? AND state = 'claimed' AND expires_at > ? ORDER BY id`,
    )
    .bind(seed, now)
    .all<LotRow>();
  return results;
}

/** Giữ lô bằng một lệnh ghi có điều kiện: hai máy xin cùng lúc thì chỉ một máy được đoạn ván đó. */
export async function claimLot(db: D1Database, seed: number, lot: PlannedLot, worker: string, now: number): Promise<number | null> {
  const { pair, from, count } = lot;
  const row = await db
    .prepare(
      `INSERT INTO game_master_bot_lots (seed, scale, bot_a, bot_b, spec_hash, from_index, count, worker, claimed_at, renewed_at, expires_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10
       WHERE NOT EXISTS (
         SELECT 1 FROM game_master_bot_lots WHERE seed = ?1 AND scale = ?2 AND bot_a = ?3 AND bot_b = ?4
           AND state = 'claimed' AND expires_at > ?9 AND from_index < ?6 + ?7 AND from_index + count > ?6)
       RETURNING id`,
    )
    .bind(seed, pair.scale, pair.bot_a, pair.bot_b, pair.spec_hash, from, count, worker, now, now + LEASE_MS)
    .first<{ id: number }>();
  return row?.id ?? null;
}

/** Huỷ khoá các lô đang giữ (kể cả đã quá hạn, để máy cũ không nộp muộn được nữa). */
export function cancelLotsStmt(db: D1Database, filter: { id?: number; worker?: string; seed?: number }): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE game_master_bot_lots SET state = 'cancelled'
       WHERE state = 'claimed' AND (?1 IS NULL OR id = ?1) AND (?2 IS NULL OR worker = ?2) AND (?3 IS NULL OR seed = ?3)`,
    )
    .bind(filter.id ?? null, filter.worker ?? null, filter.seed ?? null);
}

export function resetBuildStmts(db: D1Database): D1PreparedStatement[] {
  return [db.prepare("DELETE FROM game_master_bot_campaigns"), db.prepare("DELETE FROM game_master_bot_scale_builds")];
}

/** Số liệu cho trang quản trị: tiến độ từng thang, lô đang giữ (kể cả quá hạn) và lô nộp gần đây. */
export async function loadLotBoard(db: D1Database, now: number) {
  const [campaigns, scales, open, recent] = await db.batch<Record<string, unknown>>([
    db.prepare(
      `SELECT seed, NULL AS scale, build, created_at FROM game_master_bot_campaigns
       UNION ALL SELECT seed, scale, build, created_at FROM game_master_bot_scale_builds ORDER BY seed, scale`,
    ),
    db.prepare(
      `SELECT seed, scale, SUM(length(results)) AS total, SUM(length(replace(results, '-', ''))) AS done,
         SUM(ms * (length(results) - length(replace(results, '-', '')))) AS ms_left,
         SUM(CASE WHEN ms IS NULL THEN length(results) - length(replace(results, '-', '')) ELSE 0 END) AS unmeasured
       FROM game_master_bot_pairs GROUP BY seed, scale ORDER BY seed, MIN(position)`,
    ),
    db.prepare("SELECT * FROM game_master_bot_lots WHERE state = 'claimed' ORDER BY id LIMIT 500"),
    db.prepare("SELECT * FROM game_master_bot_lots WHERE state <> 'claimed' ORDER BY id DESC LIMIT 20"),
  ]);
  const lot = (r: Record<string, unknown>) => ({
    id: r.id as number,
    scale: r.scale as string,
    botA: r.bot_a as string,
    botB: r.bot_b as string,
    from: r.from_index as number,
    count: r.count as number,
    worker: r.worker as string,
    state: r.state === "claimed" && (r.expires_at as number) <= now ? "expired" : (r.state as string),
    claimedAt: r.claimed_at as number,
    renewedAt: r.renewed_at as number,
    expiresAt: r.expires_at as number,
    doneAt: r.done_at as number | null,
  });
  return {
    now,
    /** `scale` là `null` với máy chạy bản cũ, chốt một mã chung cho cả kế hoạch. */
    campaigns: campaigns!.results.map((c) => ({ seed: c.seed as number, scale: c.scale as string | null, build: c.build as string, createdAt: c.created_at as number })),
    scales: scales!.results.map((s) => ({
      seed: s.seed as number,
      scale: s.scale as string,
      done: s.done as number,
      total: s.total as number,
      /** Thời gian một luồng cho các ván còn lại của những cặp đã đo, và số ván còn lại chưa đo được. */
      msLeft: (s.ms_left as number | null) ?? 0,
      unmeasured: s.unmeasured as number,
    })),
    open: open!.results.map(lot),
    recent: recent!.results.map(lot),
  };
}
