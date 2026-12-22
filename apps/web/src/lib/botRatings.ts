/**
 * Bảng xếp hạng bot: phiên bản và tag lấy từ `games/bots.json`, Elo lấy từ kết quả `gm ratings`
 * (`docs/research/bot-ratings/ratings.json`, hoặc bản admin tải lên cùng định dạng).
 */
import publishedJson from '../../../../docs/research/bot-ratings/ratings.json';
import { msPerIteration } from '../engine/bots';
import { algorithmOf, iterationsOf, REGISTRY, type Algorithm, type BotRegistry, type BotTag } from '../engine/botRegistry';
import type { BotLevel } from '../engine/EngineClient';
import { GAME_IDS, type GameId } from '../engine/specs';

export type Bound = 'anchor' | 'estimate' | 'at_least' | 'unmeasured';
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
/** `gm ratings`; `openskill`, `balance`, `timing` không có trong file cũ. */
export interface Ratings {
  scales: {
    id: string;
    bots: { version: string; bot: string; bound: Bound; elo: number | null; ci95: (number | null)[]; games: number; openskill?: OpenSkill }[];
    balance?: Balance;
    timing?: { bot: string; bins: number[] }[];
  }[];
}
export { REGISTRY, type Algorithm, type BotRegistry, type BotTag };
export const PUBLISHED_RATINGS = publishedJson as unknown as Ratings;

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
  bound: Bound;
  elo: number | null;
  ci95: (number | null)[];
  games: number;
  /** `null` khi chưa đấu ván nào. */
  openskill: OpenSkill | null;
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

/** Mỗi bot đã đăng ký một dòng. Kết quả đo của cấu hình khác với cấu hình đã đăng ký thì bỏ, coi như chưa đo. */
export function botRows(registry: BotRegistry = REGISTRY, ratings: Ratings = PUBLISHED_RATINGS): BotRow[] {
  return registry.games.flatMap((g) => {
    const scale = ratings.scales.find((s) => s.id === g.id);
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
        bound: r?.bound ?? 'unmeasured',
        elo: r?.elo ?? null,
        ci95: r?.ci95 ?? [null, null],
        games: r?.games ?? 0,
        openskill: r && r.games > 0 ? (r.openskill ?? null) : null,
        measured: measuredTime(scale?.timing ?? [], b.bot),
        msPerMove: isWebGame(g.game) ? iterations * msPerIteration(g.game, g.preset ? { preset: g.preset } : {}, 2) : null,
      };
    });
  });
}

export const isWebGame = (id: string): id is GameId => (GAME_IDS as readonly string[]).includes(id);

export type BotSort = 'skill' | 'game' | 'elo' | 'name';
export interface BotFilter {
  /** Id thang điểm, `''` = mọi game. */
  scale: string;
  tag: BotTag | '';
  sort: BotSort;
}

/** Elo giảm dần, chưa đo xuống cuối. */
const byElo = (a: BotRow, b: BotRow) => (b.elo ?? -1e9) - (a.elo ?? -1e9);
/** OpenSkill giảm dần; bot chưa có điểm xếp theo Elo ở cuối. */
const bySkill = (a: BotRow, b: BotRow) => (b.openskill?.ordinal ?? -1e9) - (a.openskill?.ordinal ?? -1e9) || byElo(a, b);

export function selectRows(rows: readonly BotRow[], f: BotFilter): BotRow[] {
  const out = rows.filter((r) => (!f.scale || r.scaleId === f.scale) && (!f.tag || r.tags.includes(f.tag)));
  if (f.sort === 'name') return out.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  if (f.sort === 'elo') return out.sort(byElo);
  if (f.sort === 'skill') return out.sort(bySkill);
  return out.sort((a, b) => a.gameName.localeCompare(b.gameName, 'en') || byElo(a, b));
}

export interface ScaleTable {
  id: string;
  name: string;
  gameId: string;
  rows: BotRow[];
  /** `key` của bot có Elo cao nhất; `null` khi ngoài mốc ngẫu nhiên chưa đo được bot nào. */
  strongest: string | null;
  balance: Balance | null;
}

/** Mỗi thang điểm một bảng: Elo của hai thang không so được với nhau. */
export function scaleTables(rows: readonly BotRow[], sort: BotSort, ratings: Ratings = PUBLISHED_RATINGS): ScaleTable[] {
  return [...new Set(rows.map((r) => r.scaleId))].map((id) => {
    const own = selectRows(rows, { scale: id, tag: '', sort });
    const measured = own.filter((r) => r.elo !== null).sort(byElo);
    const strongest = measured.some((r) => r.bound !== 'anchor') ? measured[0]!.key : null;
    const balance = ratings.scales.find((s) => s.id === id)?.balance;
    return { id, name: own[0]!.gameName, gameId: own[0]!.gameId, rows: own, strongest, balance: balance && balance.games > 0 ? balance : null };
  });
}
