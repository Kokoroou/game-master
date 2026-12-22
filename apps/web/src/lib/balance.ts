// Số liệu cân bằng: import JSON lúc build (docs/research/balance), không fetch lúc chạy.
// Sinh lại bằng `bash docs/research/balance/generate.sh`.
import tictactoe from '../../../../docs/research/balance/mnk-tictactoe.json';
import gomoku from '../../../../docs/research/balance/mnk-gomoku-freestyle.json';
import caro19 from '../../../../docs/research/balance/mnk-caro-19.json';
import ludo2 from '../../../../docs/research/balance/ludo-dan-gian-2.json';
import ludo3 from '../../../../docs/research/balance/ludo-dan-gian-3.json';
import ludo4 from '../../../../docs/research/balance/ludo-dan-gian-4.json';
import ludoSafe4 from '../../../../docs/research/balance/ludo-nhay-qua-o-an-toan-4.json';
import ludoShort2 from '../../../../docs/research/balance/ludo-nhanh-2-ngua-2.json';
import harvest2 from '../../../../docs/research/balance/harvest-chuan-2.json';
import harvest3 from '../../../../docs/research/balance/harvest-chuan-3.json';
import harvest4 from '../../../../docs/research/balance/harvest-chuan-4.json';

export interface Proportion {
  count: number;
  n: number;
  rate: number;
  ci95: [number, number];
}
export interface Report {
  game: { id: string; name: string; params: Record<string, number>; spec_hash: string; players: number };
  config: { games: number; skill_games: number; seed: number };
  first_player_advantage: {
    bot: string;
    games: number;
    seats: { seat: number; wins: Proportion }[];
    draws: Proportion;
    first_seat_edge: number;
  };
  game_length: {
    decisions: { mean: number; median: number; p95: number; min: number; max: number };
    chance_moves_mean: number;
  };
  skill_vs_luck: {
    skill_bot: string;
    baseline: string;
    games: number;
    wins: Proportion;
    draws: Proportion;
    fair_share: number;
    elo: { wins: number; draws: number; losses: number; elo_diff: number; ci95: [number, number] } | null;
    decisions: { mean: number };
  };
}

import { DEFAULT_LOCALE, INTL_TAG, fmt, type Locale } from '../i18n';
import { guide } from '../i18n/guide';

export type ReportId =
  | 'tictactoe'
  | 'gomoku-freestyle'
  | 'caro-19'
  | 'ludo-2'
  | 'ludo-3'
  | 'ludo-4'
  | 'ludo-safe-4'
  | 'ludo-short-2'
  | 'harvest-2'
  | 'harvest-3'
  | 'harvest-4';

export const reports: Record<ReportId, Report> = {
  tictactoe: tictactoe as unknown as Report,
  'gomoku-freestyle': gomoku as unknown as Report,
  'caro-19': caro19 as unknown as Report,
  'ludo-2': ludo2 as unknown as Report,
  'ludo-3': ludo3 as unknown as Report,
  'ludo-4': ludo4 as unknown as Report,
  'ludo-safe-4': ludoSafe4 as unknown as Report,
  'ludo-short-2': ludoShort2 as unknown as Report,
  'harvest-2': harvest2 as unknown as Report,
  'harvest-3': harvest3 as unknown as Report,
  'harvest-4': harvest4 as unknown as Report,
};

export const reportTitles = (locale: Locale = DEFAULT_LOCALE): Record<ReportId, string> => guide[locale].reportTitles;

const nfCache = new Map<string, Intl.NumberFormat>();
function nfmt(locale: Locale, digits: 0 | 1): Intl.NumberFormat {
  const key = `${locale}${digits}`;
  let f = nfCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(INTL_TAG[locale], { maximumFractionDigits: digits, minimumFractionDigits: digits });
    nfCache.set(key, f);
  }
  return f;
}

/** 0.5873 -> "58,7%" (vi) / "58.7%" (en) */
export const pct = (rate: number, locale: Locale = DEFAULT_LOCALE): string => `${nfmt(locale, 1).format(rate * 100)}%`;
/** Khoảng tin cậy "57,4–60,1%" */
export const ci = (p: Proportion, locale: Locale = DEFAULT_LOCALE): string =>
  `${nfmt(locale, 1).format(p.ci95[0] * 100)}–${nfmt(locale, 1).format(p.ci95[1] * 100)}%`;
export const num = (x: number, locale: Locale = DEFAULT_LOCALE): string => nfmt(locale, 0).format(x);
export const num1 = (x: number, locale: Locale = DEFAULT_LOCALE): string => nfmt(locale, 1).format(x);

export function skillBotLabel(spec: string, locale: Locale = DEFAULT_LOCALE): string {
  const m = /^mcts:(\d+)/.exec(spec);
  return m ? fmt(guide[locale].mctsBot, { n: m[1]! }) : spec;
}

/** Câu giải thích lợi thế người đi trước (hai người) hoặc ghế đầu (nhiều người). */
export function firstPlayerSentence(r: Report, locale: Locale = DEFAULT_LOCALE): string {
  const L = guide[locale];
  const f = r.first_player_advantage;
  const s0 = f.seats[0]!;
  const n = r.game.players;
  const fair = 1 / n;
  const diff = s0.wins.rate - fair;
  const verdict = s0.wins.ci95[0] > fair ? L.fpHigher : s0.wins.ci95[1] < fair ? L.fpLower : L.fpSame;
  return fmt(L.fpSentence, {
    n,
    games: num(f.games, locale),
    rate: pct(s0.wins.rate, locale),
    ci: ci(s0.wins, locale),
    fair: pct(fair, locale),
    sign: diff >= 0 ? '+' : '\u2212',
    diff: nfmt(locale, 1).format(Math.abs(diff) * 100),
    verdict,
  });
}

export function skillSentence(r: Report, locale: Locale = DEFAULT_LOCALE): string {
  const L = guide[locale];
  const s = r.skill_vs_luck;
  const opp = r.game.players - 1;
  const vs = opp === 1 ? L.oneRandomBot : fmt(L.manyRandomBots, { n: opp });
  return fmt(L.skillSentence, {
    bot: skillBotLabel(s.skill_bot, locale),
    vs,
    games: num(s.games, locale),
    rate: pct(s.wins.rate, locale),
    ci: ci(s.wins, locale),
    fair: pct(s.fair_share, locale),
  });
}
