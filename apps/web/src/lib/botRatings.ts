/**
 * Bảng xếp hạng bot: phiên bản và tag lấy từ `games/bots.json`, Elo lấy từ kết quả `gm ratings`
 * (`docs/research/bot-ratings/ratings.json`, hoặc bản admin tải lên cùng định dạng).
 */
import publishedJson from '../../../../docs/research/bot-ratings/ratings.json';
import { msPerIteration } from '../engine/bots';
import { algorithmOf, iterationsOf, REGISTRY, type Algorithm, type BotRegistry, type BotTag } from '../engine/botRegistry';
import type { BotLevel } from '../engine/EngineClient';
import type { GameId } from '../engine/specs';

export type Bound = 'anchor' | 'estimate' | 'at_least' | 'unmeasured';
export interface Ratings {
  scales: {
    id: string;
    bots: { version: string; bot: string; bound: Bound; elo: number | null; ci95: (number | null)[]; games: number }[];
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
  /** Ước lượng thời gian mỗi nước trên trình duyệt (xem `msPerIteration`). */
  msPerMove: number;
}

const LEVEL_TAGS = ['easy', 'medium', 'hard'] as const;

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
        msPerMove: iterations * msPerIteration(g.game as GameId, g.preset ? { preset: g.preset } : {}, 2),
      };
    });
  });
}

export type BotSort = 'game' | 'elo' | 'name';
export interface BotFilter {
  /** Id thang điểm, `''` = mọi game. */
  scale: string;
  tag: BotTag | '';
  sort: BotSort;
}

/** Elo giảm dần, chưa đo xuống cuối. */
const byElo = (a: BotRow, b: BotRow) => (b.elo ?? -1e9) - (a.elo ?? -1e9);

export function selectRows(rows: readonly BotRow[], f: BotFilter): BotRow[] {
  const out = rows.filter((r) => (!f.scale || r.scaleId === f.scale) && (!f.tag || r.tags.includes(f.tag)));
  if (f.sort === 'name') return out.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  if (f.sort === 'elo') return out.sort(byElo);
  return out.sort((a, b) => a.gameName.localeCompare(b.gameName, 'en') || byElo(a, b));
}

export interface ScaleTable {
  id: string;
  name: string;
  gameId: string;
  rows: BotRow[];
  /** `key` của bot có Elo cao nhất; `null` khi ngoài mốc ngẫu nhiên chưa đo được bot nào. */
  strongest: string | null;
}

/** Mỗi thang điểm một bảng: Elo của hai thang không so được với nhau. */
export function scaleTables(rows: readonly BotRow[], sort: BotSort): ScaleTable[] {
  return [...new Set(rows.map((r) => r.scaleId))].map((id) => {
    const own = selectRows(rows, { scale: id, tag: '', sort });
    const measured = own.filter((r) => r.elo !== null).sort(byElo);
    const strongest = measured.some((r) => r.bound !== 'anchor') ? measured[0]!.key : null;
    return { id, name: own[0]!.gameName, gameId: own[0]!.gameId, rows: own, strongest };
  });
}
