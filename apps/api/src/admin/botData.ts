/**
 * Định dạng và phép gộp dữ liệu đấu bot ở R2, dùng chung cho Worker (botStore.ts) và script chạy tay (scripts/r2/).
 * Thuần: không import gì và chỉ dùng cú pháp TypeScript xoá được, để Node ≥ 22.18 chạy thẳng file này.
 *
 * Object R2 là bất biến: khoá chứa SHA-256 của nội dung, nội dung đổi thì ghi khoá mới rồi mới đổi con trỏ trong D1.
 * Không object nào chứa dữ liệu cá nhân (không id người tải lên, không tên máy đấu).
 */

export const BUCKET_NAME = "game-master";
/** Mọi object đấu bot nằm trong một thư mục, để bucket còn chỗ cho dữ liệu khác của dự án. */
export const PREFIX = "bot-data";

export interface LedgerPair {
  bot_a: string;
  bot_b: string;
  /** Một ký tự mỗi ván: a, b, d, t; '-' chưa đấu. */
  results: string;
  /** Lúc ghi ván mới nhất của cặp. */
  at: number;
}

export interface Ledger {
  v: 1;
  kind: "ledger";
  seed: number;
  scale: string;
  spec_hash: string;
  game: string;
  preset: string | null;
  pairs: LedgerPair[];
}

export interface TimingEntry {
  run: string;
  bot: string;
  speed: number;
  bins: number[];
}

export interface Timing {
  v: 1;
  kind: "timing";
  seed: number;
  scale: string;
  runs: TimingEntry[];
}

export interface ObjectKey {
  kind: "ledger" | "timing";
  seed: number;
  scale: string;
  /** Rỗng với `timing`. */
  spec_hash: string;
}

export const keyId = (k: ObjectKey) => `${k.kind}|${k.seed}|${k.scale}|${k.spec_hash}`;

export const objectPath = (k: ObjectKey, sha256: string) =>
  k.kind === "ledger" ? `${PREFIX}/ledger/${k.scale}/${k.seed}/${k.spec_hash}/${sha256}.json` : `${PREFIX}/timing/${k.scale}/${k.seed}/${sha256}.json`;

export const uploadPath = (sha256: string) => `${PREFIX}/uploads/${sha256}.json`;

export async function sha256Text(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const played = (results: string) => results.length - (results.split("-").length - 1);

/** Gộp hai chuỗi ván: ván đã có được giữ nguyên (ghi lần đầu thắng), chỉ điền vào chỗ trống. */
export function mergeResults(kept: string, incoming: string): string {
  const length = Math.max(kept.length, incoming.length);
  let out = "";
  for (let i = 0; i < length; i++) out += kept[i] && kept[i] !== "-" ? kept[i] : (incoming[i] ?? "-");
  return out;
}

export interface IncomingPair {
  bot_a: string;
  bot_b: string;
  results: string;
  /** Không có = lấy `now`. */
  at?: number;
}

/** Trả về sổ mới và số ván được thêm. Cặp không có ván nào không được ghi. */
export function mergeLedger(
  base: Ledger | null,
  head: { seed: number; scale: string; spec_hash: string; game: string; preset: string | null },
  incoming: IncomingPair[],
  now: number,
): { ledger: Ledger; added: number; games: number } {
  const pairs = new Map((base?.pairs ?? []).map((p) => [`${p.bot_a}|${p.bot_b}`, { ...p }]));
  let added = 0;
  for (const p of incoming) {
    if (played(p.results) === 0) continue;
    const id = `${p.bot_a}|${p.bot_b}`;
    const old = pairs.get(id);
    const results = mergeResults(old?.results ?? "", p.results);
    const gained = played(results) - played(old?.results ?? "");
    added += gained;
    const at = gained > 0 ? Math.max(old?.at ?? 0, p.at ?? now) : (old?.at ?? p.at ?? now);
    pairs.set(id, { bot_a: p.bot_a, bot_b: p.bot_b, results, at });
  }
  const ledger: Ledger = {
    v: 1,
    kind: "ledger",
    seed: head.seed,
    scale: head.scale,
    spec_hash: head.spec_hash,
    game: base?.game ?? head.game,
    preset: base ? base.preset : head.preset,
    pairs: [...pairs.values()].sort((a, b) => compare(a.bot_a, b.bot_a) || compare(a.bot_b, b.bot_b)),
  };
  return { ledger, added, games: ledger.pairs.reduce((n, p) => n + played(p.results), 0) };
}

export const movesOf = (bins: number[]) => bins.reduce((n, x) => n + x, 0);

/** Mỗi (lượt chạy, bot) giữ bản có nhiều nước hơn: biểu đồ cộng dồn cả lượt, nên gộp hai lần không cộng hai lần. */
export function mergeTiming(base: Timing | null, head: { seed: number; scale: string }, incoming: TimingEntry[]): Timing {
  const runs = new Map((base?.runs ?? []).map((r) => [`${r.run}|${r.bot}`, r]));
  for (const t of incoming) {
    const id = `${t.run}|${t.bot}`;
    const old = runs.get(id);
    if (!old || movesOf(t.bins) > movesOf(old.bins)) runs.set(id, { run: t.run, bot: t.bot, speed: t.speed, bins: [...t.bins] });
  }
  return {
    v: 1,
    kind: "timing",
    seed: head.seed,
    scale: head.scale,
    runs: [...runs.values()].sort((a, b) => compare(a.run, b.run) || compare(a.bot, b.bot)),
  };
}

export function pairCounts(results: string) {
  const count = (ch: string) => results.split(ch).length - 1;
  return { a_wins: count("a"), draws: count("d"), b_wins: count("b"), truncated: count("t") };
}

/** Dòng cho `UPSERT_STATS` (thứ tự cột của câu lệnh). */
export const statRows = (ledger: Ledger) =>
  ledger.pairs.map((p) => {
    const c = pairCounts(p.results);
    return [ledger.scale, ledger.spec_hash, ledger.seed, p.bot_a, p.bot_b, ledger.game, ledger.preset, c.a_wins, c.draws, c.b_wins, c.truncated, p.at];
  });

/** Cùng cách tính với apps/web/src/lib/botRatings.ts (ô theo thang log, lấy giữa ô). */
export function quantileMs(bins: number[], q: number): number | null {
  const total = movesOf(bins);
  if (total === 0) return null;
  const want = Math.min(total, Math.max(1, Math.ceil(q * total)));
  let seen = 0;
  const i = bins.findIndex((n) => (seen += n) >= want);
  const upper = 0.1 * Math.SQRT2 ** i;
  return i === 0 ? upper / 2 : upper / Math.SQRT2 ** 0.5;
}

/** Phần của file `gm ratings` cần cho bảng tổng hợp; đọc phòng thủ vì bản tải lên cũ thiếu vài trường. */
interface UploadShape {
  seed?: number;
  scales?: {
    id: string;
    spec_hash: string;
    bots?: {
      bot: string;
      elo?: number | null;
      bound?: string;
      games?: number;
      openskill?: { mu?: number; sigma?: number; ordinal?: number; status?: string };
    }[];
    pairs?: { a_wins?: number; draws?: number; b_wins?: number }[];
    timing?: { bot: string; bins: number[] }[];
  }[];
}

export function summariseUpload(data: unknown, ref: string) {
  const file = data as UploadShape;
  let games = 0;
  const scores = new Map<string, unknown[]>();
  for (const scale of file.scales ?? []) {
    for (const p of scale.pairs ?? []) games += (p.a_wins ?? 0) + (p.draws ?? 0) + (p.b_wins ?? 0);
    for (const b of scale.bots ?? []) {
      const bins: number[] = [];
      for (const run of (scale.timing ?? []).filter((t) => t.bot === b.bot)) run.bins.forEach((n, i) => (bins[i] = (bins[i] ?? 0) + n));
      const s = b.openskill;
      scores.set(`${scale.id}|${b.bot}`, [
        ref, scale.id, b.bot, scale.spec_hash, b.elo ?? null, b.bound ?? null, b.games ?? 0,
        s?.mu ?? null, s?.sigma ?? null, s?.ordinal ?? null, s?.status ?? null,
        quantileMs(bins, 0.5), quantileMs(bins, 0.9), movesOf(bins),
      ]);
    }
  }
  return { seed: file.seed ?? 0, games, scores: [...scores.values()] };
}

const columns = (n: number) => Array.from({ length: n }, (_, i) => `value ->> ${i}`).join(", ");

/*
 * Câu lệnh ghi dùng chung. Worker gắn tham số; script chèn thành hằng SQL (scripts/r2/lib.mjs `inline`).
 */

/** ?1 = JSON mảng `statRows`. */
export const UPSERT_STATS = `INSERT INTO game_master_bot_pair_stats
  (scale, spec_hash, seed, bot_a, bot_b, game, preset, a_wins, draws, b_wins, truncated, last_at)
  SELECT ${columns(12)} FROM json_each(?1) WHERE true
  ON CONFLICT (scale, spec_hash, seed, bot_a, bot_b) DO UPDATE SET game = excluded.game, preset = excluded.preset,
    a_wins = excluded.a_wins, draws = excluded.draws, b_wins = excluded.b_wins, truncated = excluded.truncated, last_at = excluded.last_at`;

/** ?1 ref, ?2 uploaded_by, ?3 created_at, ?4 seed, ?5 r2_key, ?6 sha256, ?7 bytes, ?8 games. */
export const INSERT_UPLOAD = `INSERT OR IGNORE INTO game_master_bot_uploads
  (ref, uploaded_by, created_at, seed, r2_key, sha256, bytes, games) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`;

/** ?1 = JSON mảng `summariseUpload().scores`. */
export const INSERT_SCORES = `INSERT OR IGNORE INTO game_master_bot_scores
  (ref, scale, bot, spec_hash, elo, bound, games, mu, sigma, ordinal, status, median_ms, p90_ms, moves)
  SELECT ${columns(14)} FROM json_each(?1)`;

/** Ván của sổ cũ trong D1, gộp theo cặp. ?1 = JSON mảng [seed, scale, spec_hash]; ?2 = id lớn nhất được đọc. */
export const LEGACY_LEDGER = `SELECT seed, scale, spec_hash, bot_a, bot_b, MIN(game) AS game, MIN(preset) AS preset,
    MAX(recorded_at) AS at, json_group_array(json_array(game_index, result)) AS games
  FROM game_master_bot_results
  WHERE (seed, scale, spec_hash) IN (SELECT value ->> 0, value ->> 1, value ->> 2 FROM json_each(?1))
    AND (?2 IS NULL OR id <= ?2)
  GROUP BY seed, scale, spec_hash, bot_a, bot_b`;

export interface LegacyRow {
  seed: number;
  scale: string;
  spec_hash: string;
  bot_a: string;
  bot_b: string;
  game: string;
  preset: string | null;
  at: number;
  games: string;
}

export function legacyPair(row: LegacyRow): IncomingPair {
  const chars: string[] = [];
  for (const [i, r] of JSON.parse(row.games) as [number, string][]) chars[i] = r;
  return { bot_a: row.bot_a, bot_b: row.bot_b, at: row.at, results: Array.from(chars, (c) => c ?? "-").join("") };
}

/** ?1 = JSON mảng [seed, scale]. */
export const LEGACY_TIMING = `SELECT seed, scale, run, bot, speed, bins FROM game_master_bot_timing
  WHERE (seed, scale) IN (SELECT value ->> 0, value ->> 1 FROM json_each(?1))`;

export interface LegacyTimingRow {
  seed: number;
  scale: string;
  run: string;
  bot: string;
  speed: number;
  bins: string;
}
