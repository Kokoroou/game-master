/**
 * Kế hoạch đấu (`research/bot-ratings/plan.json`, không chứa điểm): số ván cần đấu của từng thang và lệnh chạy một job.
 * Cách mở `round_robin` giống `ScalePlan::all_pairs` trong crates/gm-bot/src/ratings.rs.
 */
import planJson from '../../../../research/bot-ratings/plan.json';
import { REGISTRY } from '../engine/botRegistry';

interface ScalePlan {
  id: string;
  pairs?: { a: string; b: string; games: number }[];
  round_robin?: { bots: string[]; games: number; games_with?: Record<string, number> };
}

/** Số giờ của một job; phiên Kaggle tối đa 12 giờ. */
export const JOB_HOURS = 10;
/** Số luồng của máy dùng để quy đổi thời gian (notebook CPU của Kaggle). */
export const JOB_THREADS = 4;

function gamesOf(scale: ScalePlan): number {
  const bots = REGISTRY.games.find((g) => g.id === scale.id)?.bots ?? [];
  const resolve = (entry: string) => bots.find((b) => b.version === entry)?.bot ?? entry;
  const key = (a: string, b: string) => [resolve(a), resolve(b)].sort().join(' ');
  const seen = new Set<string>();
  let games = 0;
  for (const p of scale.pairs ?? []) {
    seen.add(key(p.a, p.b));
    games += p.games;
  }
  const rr = scale.round_robin;
  rr?.bots.forEach((a, i) => {
    for (const b of rr.bots.slice(0, i)) {
      if (seen.has(key(a, b))) continue;
      seen.add(key(a, b));
      games += Math.min(rr.games, rr.games_with?.[a] ?? rr.games, rr.games_with?.[b] ?? rr.games);
    }
  });
  return games;
}

export const PLANNED: ReadonlyMap<string, number> = new Map((planJson.scales as ScalePlan[]).map((s) => [s.id, gamesOf(s)]));

export const jobCommand = (scaleId: string) => `python3 research/bot-ratings/run.py --only ${scaleId} --dispatch --upload --hours ${JOB_HOURS}`;
