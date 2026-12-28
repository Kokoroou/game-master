/**
 * Bảng xếp hạng bot: phiên bản và tag lấy từ `games/bots.json`, điểm OpenSkill lấy từ kết quả `gm ratings` mà admin đã tải lên máy
 * chủ. Điểm chỉ dành cho admin: không import file kết quả nào vào web, vì file JS ai cũng tải được.
 */
import { msPerIteration, THINK_BUDGET_MS } from '../engine/bots';
import { algorithmOf, iterationsOf, REGISTRY, searchCost, type Algorithm, type BotRegistry, type BotTag } from '../engine/botRegistry';
import type { BotLevel } from '../engine/EngineClient';
import { GAME_IDS, type GameId } from '../engine/specs';

export type Status = 'unranked' | 'provisional' | 'ranked' | 'established';
export type Advantage = 'balanced' | 'slight' | 'large' | 'decisive';
export interface OpenSkill {
  mu: number;
  sigma: number;
  ordinal: number;
  status: Status;
  wins: number;
  draws: number;
  losses: number;
}
export interface Balance {
  games: number;
  first_score: number;
  draw_rate: number;
  advantage: Advantage | null;
}
/** Kết quả của một cặp bot: mỗi ván một chữ (`a`/`b` thắng, `d` hoà, `t` chạm giới hạn nước, `-` chưa đấu). */
export interface Pair {
  a_bot: string;
  b_bot: string;
  results: string;
}
export interface Wdl {
  wins: number;
  draws: number;
  losses: number;
}
/** Kết quả của một bot tách theo ghế. */
export interface SeatRecord {
  first: Wdl;
  second: Wdl;
}
/** `gm ratings`; `openskill`, `pairs`, `balance`, `timing` không có trong file cũ. */
export interface Ratings {
  scales: {
    id: string;
    bots: { version: string; bot: string; games: number; openskill?: OpenSkill }[];
    pairs?: Pair[];
    balance?: Balance;
    timing?: { bot: string; bins: number[] }[];
  }[];
}
export { REGISTRY, type Algorithm, type BotRegistry, type BotTag };
/** Khi máy chủ chưa có bản nào: mọi bot là "chưa đo". */
export const NO_RATINGS: Ratings = { scales: [] };

export type Slot = '1' | '2' | '3' | '4' | '5' | '6' | '7';
/** Bot ngẫu nhiên giữ một màu ở mọi game; các bot khác lấy màu theo thứ tự đăng ký. */
const RANDOM_SLOT: Slot = '7';
const SLOTS: readonly Slot[] = ['1', '2', '3', '4', '5', '6'];

export interface BotRow {
  key: string;
  /** "Chess GM Bot 1.2" */
  name: string;
  scaleId: string;
  gameName: string;
  gameId: string;
  version: string;
  tags: BotTag[];
  /** Mức trên web mà bot này đang giữ (theo tag). */
  level: Exclude<BotLevel, 'random'> | null;
  algorithm: Algorithm;
  iterations: number;
  /** Màu cố định của bot trong thang; `null` (quá số màu) = màu trung tính. */
  slot: Slot | null;
  games: number;
  /** `null` khi chưa đấu ván nào. */
  openskill: OpenSkill | null;
  /** `null` khi bản tải lên không có kết quả từng ván của bot. */
  seats: SeatRecord | null;
  /** Trung vị và p90 đo được lúc đấu (máy chuẩn, bản native). */
  measured: { median: number; p90: number } | null;
  /** Ước lượng thời gian mỗi nước trên trình duyệt (xem `msPerIteration`); `null` với thang không chơi trên web. */
  msPerMove: number | null;
}

const LEVEL_TAGS = ['easy', 'medium', 'hard'] as const;

/** Cạnh dưới của ô đầu trong biểu đồ thời gian (crates/gm-bot/src/timing.rs); mỗi ô sau rộng gấp √2. */
const FIRST_BIN_MS = 0.1;

/** Thời gian mà tỉ lệ `q` số nước không vượt quá: giữa (theo hình học) của ô chứa nó. */
export function quantileMs(bins: readonly number[], q: number): number | null {
  const total = bins.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const want = Math.min(total, Math.max(1, Math.ceil(q * total)));
  let seen = 0;
  const i = bins.findIndex((n) => (seen += n) >= want);
  return i === 0 ? FIRST_BIN_MS / 2 : FIRST_BIN_MS * Math.SQRT2 ** (i - 0.5);
}

/** Cộng biểu đồ của mọi lần chạy cho một cấu hình bot. */
function measuredTime(timing: { bot: string; bins: number[] }[], bot: string): BotRow['measured'] {
  const bins: number[] = [];
  for (const run of timing.filter((t) => t.bot === bot)) run.bins.forEach((n, i) => (bins[i] = (bins[i] ?? 0) + n));
  const median = quantileMs(bins, 0.5);
  return median === null ? null : { median, p90: quantileMs(bins, 0.9)! };
}

const none = (): Wdl => ({ wins: 0, draws: 0, losses: 0 });
export const played = (r: Wdl) => r.wins + r.draws + r.losses;
/** Tỉ lệ điểm 0–1, hoà tính nửa điểm; chưa có ván nào → `null`. */
export const scoreOf = (r: Wdl) => (played(r) === 0 ? null : (r.wins + r.draws / 2) / played(r));

/** Tách kết quả theo ghế: hai bot đổi ghế sau mỗi ván, ván chẵn do `a` đi trước (`played` trong crates/gm-bot/src/ratings.rs). */
export function seatRecord(pairs: readonly Pair[], bot: string): SeatRecord | null {
  const out: SeatRecord = { first: none(), second: none() };
  for (const p of pairs) {
    if (p.a_bot === p.b_bot || (p.a_bot !== bot && p.b_bot !== bot)) continue;
    const me = p.a_bot === bot ? 'a' : 'b';
    [...p.results].forEach((c, i) => {
      if (c === '-') return;
      const seat = (i % 2 === 0) === (me === 'a') ? out.first : out.second;
      if (c === 'd' || c === 't') seat.draws++;
      else if (c === me) seat.wins++;
      else seat.losses++;
    });
  }
  return played(out.first) + played(out.second) === 0 ? null : out;
}

/** Mỗi bot đã đăng ký một dòng. Kết quả đo của cấu hình khác với cấu hình đã đăng ký thì bỏ, coi như chưa đo. */
export function botRows(registry: BotRegistry = REGISTRY, ratings: Ratings = NO_RATINGS): BotRow[] {
  return registry.games.flatMap((g) => {
    const scale = ratings.scales.find((s) => s.id === g.id);
    const coloured = g.bots.filter((b) => algorithmOf(b.bot) !== 'random');
    return g.bots.map((b): BotRow => {
      // Ghép theo cấu hình: bản tải lên có thể đánh số phiên bản kiểu cũ.
      const r = scale?.bots.find((x) => x.bot === b.bot);
      const iterations = iterationsOf(b.bot);
      return {
        key: `${g.id}/${b.version}`,
        name: `${g.name} GM Bot ${b.version}`,
        scaleId: g.id,
        gameName: g.name,
        gameId: g.game,
        version: b.version,
        tags: b.tags,
        level: LEVEL_TAGS.find((t) => b.tags.includes(t)) ?? null,
        algorithm: algorithmOf(b.bot),
        iterations,
        slot: algorithmOf(b.bot) === 'random' ? RANDOM_SLOT : (SLOTS[coloured.indexOf(b)] ?? null),
        games: r?.games ?? 0,
        openskill: r && r.games > 0 ? (r.openskill ?? null) : null,
        seats: seatRecord(scale?.pairs ?? [], b.bot),
        measured: measuredTime(scale?.timing ?? [], b.bot),
        msPerMove: isWebGame(g.game) ? searchCost(b.bot) * msPerIteration(g.game, g.preset ? { preset: g.preset } : {}, 2) : null,
      };
    });
  });
}

export const isWebGame = (id: string): id is GameId => (GAME_IDS as readonly string[]).includes(id);

export type BotSort = 'skill' | 'game' | 'name';
export interface BotFilter {
  /** Id thang điểm, `''` = mọi game. */
  scale: string;
  tag: BotTag | '';
  sort: BotSort;
}

/** OpenSkill giảm dần; bot chưa có điểm xuống cuối, giữ thứ tự đăng ký. */
export const bySkill = (a: BotRow, b: BotRow) => (b.openskill?.ordinal ?? -1e9) - (a.openskill?.ordinal ?? -1e9);

export function selectRows(rows: readonly BotRow[], f: BotFilter): BotRow[] {
  const out = rows.filter((r) => (!f.scale || r.scaleId === f.scale) && (!f.tag || r.tags.includes(f.tag)));
  if (f.sort === 'name') return out.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  if (f.sort === 'skill') return out.sort(bySkill);
  return out.sort((a, b) => a.gameName.localeCompare(b.gameName, 'en') || bySkill(a, b));
}

export const LEADERBOARD_SIZE = 10;

/**
 * Tối đa `limit` bot có OpenSkill cao nhất, trong đó luôn có các phiên bản đang dùng trên web: bot web nằm ngoài nhóm đầu
 * thì thay chỗ bot thấp nhất không dùng trên web. `rank` là hạng trong cả thang, `null` khi chưa có điểm.
 */
export function leaderboard(rows: readonly BotRow[], web: ReadonlySet<string>, limit = LEADERBOARD_SIZE): { row: BotRow; rank: number | null }[] {
  if (!rows.some((r) => r.openskill)) return [];
  const ranked = rows.filter((r) => r.openskill || web.has(r.version)).sort(bySkill);
  const others = limit - ranked.filter((r) => web.has(r.version)).length;
  const kept = new Set(ranked.filter((r) => !web.has(r.version)).slice(0, Math.max(0, others)));
  return ranked.flatMap((row, i) => (web.has(row.version) || kept.has(row) ? [{ row, rank: row.openskill ? i + 1 : null }] : []));
}

export interface ScaleTable {
  id: string;
  name: string;
  gameId: string;
  rows: BotRow[];
  /** `key` của bot có OpenSkill cao nhất; `null` khi ngoài bot ngẫu nhiên chưa bot nào có điểm. */
  strongest: string | null;
  balance: Balance | null;
  /** Tỉ lệ điểm của bot hàng trước bot cột, theo `key`; cặp chưa đấu thì không có. */
  duels: Map<string, Map<string, Wdl>>;
}

function duelsOf(rows: readonly BotRow[], pairs: readonly Pair[], registry: BotRegistry): ScaleTable['duels'] {
  const bots = registry.games.find((g) => g.id === rows[0]?.scaleId)?.bots ?? [];
  const keyOf = new Map(bots.map((b) => [b.bot, rows.find((r) => r.version === b.version)?.key]));
  const out: ScaleTable['duels'] = new Map();
  for (const p of pairs) {
    const a = keyOf.get(p.a_bot);
    const b = keyOf.get(p.b_bot);
    const s = seatRecord([p], p.a_bot);
    if (!a || !b || !s) continue;
    // Một cặp có thể được ghi theo cả hai chiều.
    for (const [row, col, w] of [[a, b, 1], [b, a, -1]] as const) {
      const line = out.get(row) ?? new Map<string, Wdl>();
      const sum = line.get(col) ?? none();
      for (const seat of [s.first, s.second]) {
        sum.wins += w === 1 ? seat.wins : seat.losses;
        sum.draws += seat.draws;
        sum.losses += w === 1 ? seat.losses : seat.wins;
      }
      out.set(row, line.set(col, sum));
    }
  }
  return out;
}

/** Mỗi thang điểm một bảng: điểm của hai thang không so được với nhau. */
export function scaleTables(rows: readonly BotRow[], sort: BotSort, ratings: Ratings = NO_RATINGS, registry: BotRegistry = REGISTRY): ScaleTable[] {
  return [...new Set(rows.map((r) => r.scaleId))].map((id) => {
    const own = selectRows(rows, { scale: id, tag: '', sort });
    const scored = own.filter((r) => r.openskill).sort(bySkill);
    const strongest = scored.some((r) => r.algorithm !== 'random') ? scored[0]!.key : null;
    const scale = ratings.scales.find((s) => s.id === id);
    const balance = scale?.balance;
    return {
      id,
      name: own[0]!.gameName,
      gameId: own[0]!.gameId,
      rows: own,
      strongest,
      balance: balance && balance.games > 0 ? balance : null,
      duels: duelsOf(own, scale?.pairs ?? [], registry),
    };
  });
}

/** Tỉ lệ ván mà ghế đi trước thắng, hoà và thua, suy từ tỉ lệ điểm và tỉ lệ hoà (điểm = thắng + hoà / 2). */
export function firstSeatShares(b: Balance): { win: number; draw: number; loss: number } {
  const win = Math.max(0, b.first_score - b.draw_rate / 2);
  return { win, draw: b.draw_rate, loss: Math.max(0, 1 - win - b.draw_rate) };
}

/** Vị trí của một thời gian trên thang log, từ nửa ô đo đầu tiên (0) tới ngưỡng web tự tắt mức (1). */
export function timeShare(ms: number): number {
  const low = FIRST_BIN_MS / 2;
  return Math.min(1, Math.max(0, Math.log(ms / low) / Math.log(THINK_BUDGET_MS / low)));
}

export const ABILITIES = ['strength', 'speed', 'certainty', 'second', 'first'] as const;
export type Ability = (typeof ABILITIES)[number];
export interface AbilityRow {
  row: BotRow;
  values: Partial<Record<Ability, number>>;
}

/** Độ lệch chuẩn của bot chưa đấu ván nào (`SIGMA` trong crates/gm-bot/src/openskill.rs). */
const START_SIGMA = 25 / 3;

/**
 * Năng lực 0–1 của các bot đang dùng: phiên bản trên web (`web`) và bản Released của API. Thang không dùng ở đâu (chỉ để
 * đánh giá) thì lấy mọi bot. Chỉ từ số đã đo. Sức mạnh là vị trí của μ − 3σ giữa bot thấp nhất và cao nhất của thang.
 * Chỉ giữ trục mà mọi bot được vẽ đều có số, để hình của chúng so được với nhau; dưới ba trục thì không thành hình.
 */
export function abilities(rows: readonly BotRow[], web: ReadonlySet<string>): { axes: Ability[]; bots: AbilityRow[] } | null {
  const scored = rows.flatMap((r) => (r.openskill ? [r.openskill.ordinal] : []));
  const low = Math.min(...scored);
  const span = Math.max(...scored) - low;
  const used = rows.filter((r) => web.has(r.version) || r.tags.includes('released'));
  const bots = (used.length > 0 ? used : [...rows])
    .filter((r) => r.openskill)
    .sort((a, b) => a.version.localeCompare(b.version, 'en', { numeric: true }))
    .map((row): AbilityRow => {
      const o = row.openskill!;
      const first = row.seats && scoreOf(row.seats.first);
      const second = row.seats && scoreOf(row.seats.second);
      return {
        row,
        values: {
          ...(span > 0 && { strength: (o.ordinal - low) / span }),
          ...(row.measured && { speed: 1 - timeShare(row.measured.median) }),
          certainty: Math.min(1, Math.max(0, 1 - o.sigma / START_SIGMA)),
          ...(second !== null && { second }),
          ...(first !== null && { first }),
        },
      };
    });
  const axes = ABILITIES.filter((a) => bots.every((b) => b.values[a] !== undefined));
  return bots.length > 0 && axes.length >= 3 ? { axes, bots } : null;
}
