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

export type ReportId =
  | 'tictactoe'
  | 'gomoku-freestyle'
  | 'caro-19'
  | 'ludo-2'
  | 'ludo-3'
  | 'ludo-4'
  | 'ludo-safe-4'
  | 'ludo-short-2';

export const reports: Record<ReportId, Report> = {
  tictactoe: tictactoe as unknown as Report,
  'gomoku-freestyle': gomoku as unknown as Report,
  'caro-19': caro19 as unknown as Report,
  'ludo-2': ludo2 as unknown as Report,
  'ludo-3': ludo3 as unknown as Report,
  'ludo-4': ludo4 as unknown as Report,
  'ludo-safe-4': ludoSafe4 as unknown as Report,
  'ludo-short-2': ludoShort2 as unknown as Report,
};

export const reportTitles: Record<ReportId, string> = {
  tictactoe: 'Tic-tac-toe 3×3 (k = 3)',
  'gomoku-freestyle': 'Caro tự do 15×15 (k = 5)',
  'caro-19': 'Caro 19×19 (k = 5)',
  'ludo-2': 'Luật gốc, 2 người',
  'ludo-3': 'Luật gốc, 3 người',
  'ludo-4': 'Luật gốc, 4 người',
  'ludo-safe-4': 'Đi qua ngựa + ô an toàn + đá được tung thêm, 4 người',
  'ludo-short-2': 'Mỗi người 2 ngựa, 2 người',
};

const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const ni = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

/** 0.5873 -> "58,7%" */
export const pct = (rate: number): string => `${nf.format(rate * 100)}%`;
/** Khoảng tin cậy "57,4–60,1%" */
export const ci = (p: Proportion): string => `${nf.format(p.ci95[0] * 100)}–${nf.format(p.ci95[1] * 100)}%`;
export const num = (x: number): string => ni.format(x);
export const num1 = (x: number): string => nf.format(x);

export function skillBotLabel(spec: string): string {
  const m = /^mcts:(\d+)/.exec(spec);
  return m ? `bot MCTS (${m[1]} mô phỏng mỗi nước)` : spec;
}

/** Câu giải thích lợi thế người đi trước (hai người) hoặc ghế đầu (nhiều người). */
export function firstPlayerSentence(r: Report): string {
  const f = r.first_player_advantage;
  const s0 = f.seats[0]!;
  const n = r.game.players;
  const fair = 1 / n;
  const diff = s0.wins.rate - fair;
  const verdict =
    s0.wins.ci95[0] > fair
      ? 'cao hơn phần công bằng, và khoảng tin cậy không chứa phần công bằng nên chênh lệch này có ý nghĩa thống kê'
      : s0.wins.ci95[1] < fair
        ? 'thấp hơn phần công bằng, và khoảng tin cậy không chứa phần công bằng nên chênh lệch này có ý nghĩa thống kê'
        : 'không khác phần công bằng một cách đáng tin cậy (khoảng tin cậy chứa phần công bằng)';
  return (
    `Khi ${n} bên đều chơi ngẫu nhiên (${num(f.games)} ván), người đi trước thắng ${pct(s0.wins.rate)} ` +
    `(khoảng tin cậy 95%: ${ci(s0.wins)}); phần công bằng là ${pct(fair)}. ` +
    `Chênh ${diff >= 0 ? '+' : '−'}${nf.format(Math.abs(diff) * 100)} điểm phần trăm, ${verdict}.`
  );
}

export function skillSentence(r: Report): string {
  const s = r.skill_vs_luck;
  const opp = r.game.players - 1;
  const vs = opp === 1 ? 'một bot ngẫu nhiên' : `${opp} bot ngẫu nhiên`;
  return (
    `${skillBotLabel(s.skill_bot)[0]!.toUpperCase()}${skillBotLabel(s.skill_bot).slice(1)} đấu ${vs} trong ${num(s.games)} ván ` +
    `(đổi ghế luân phiên) thắng ${pct(s.wins.rate)} (khoảng ${ci(s.wins)}), so với phần công bằng ${pct(s.fair_share)}.`
  );
}
