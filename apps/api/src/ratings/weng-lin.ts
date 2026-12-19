/**
 * Weng-Lin, mô hình Plackett-Luce không đội (mỗi người chơi là một "đội" một người), cho game từ 3 người.
 * Cài đặt theo Weng & Lin (2011), "A Bayesian Approximation Method for Online Ranking", JMLR 12, Algorithm 4.
 * Hằng số mặc định theo kiểu OpenSkill (https://github.com/philihp/openskill.js, MIT; chỉ tham khảo giá trị
 * mặc định và dạng gamma = sigma / c, không chép mã).
 */

export const WL_MU = 25;
export const WL_SIGMA = WL_MU / 3;
export const WL_BETA = WL_SIGMA / 2;
/** Sàn của hệ số co sigma, giữ sigma dương. */
export const WL_KAPPA = 1e-4;
/** Điểm hiển thị bảo thủ: mu - 3*sigma. */
export const WL_CONSERVATIVE_Z = 3;

export interface WlPlayer {
  mu: number;
  sigma: number;
}

export function conservativeRating(p: WlPlayer): number {
  return p.mu - WL_CONSERVATIVE_Z * p.sigma;
}

/**
 * `ranks[i]` là hạng của người chơi i (số nhỏ hơn = tốt hơn, bằng nhau = hoà).
 * Trả mu/sigma mới theo cùng thứ tự đầu vào.
 */
export function wengLinUpdate(players: readonly WlPlayer[], ranks: readonly number[]): WlPlayer[] {
  const n = players.length;
  if (n < 2) throw new Error("Weng-Lin cần ít nhất 2 người chơi");
  if (ranks.length !== n) throw new Error("ranks phải cùng độ dài với players");

  const betaSq = WL_BETA * WL_BETA;
  let c2 = 0;
  for (const p of players) c2 += p.sigma * p.sigma + betaSq;
  const c = Math.sqrt(c2);

  const exps = players.map((p) => Math.exp(p.mu / c));
  // sumQ[q] = tổng exp(mu_s / c) của mọi s không hơn q (rank_s >= rank_q)
  const sumQ = players.map((_, q) => {
    let s = 0;
    for (let k = 0; k < n; k++) if (ranks[k]! >= ranks[q]!) s += exps[k]!;
    return s;
  });
  // a[q] = số người cùng hạng với q (kể cả q)
  const a = players.map((_, q) => ranks.filter((r) => r === ranks[q]).length);

  return players.map((p, i) => {
    let omega = 0;
    let delta = 0;
    for (let q = 0; q < n; q++) {
      if (ranks[q]! > ranks[i]!) continue;
      const pq = exps[i]! / sumQ[q]!;
      omega += ((q === i ? 1 : 0) - pq) / a[q]!;
      delta += (pq * (1 - pq)) / a[q]!;
    }
    const sigmaSq = p.sigma * p.sigma;
    const gamma = p.sigma / c;
    omega *= sigmaSq / c;
    delta *= (gamma * sigmaSq) / c2;
    return { mu: p.mu + omega, sigma: p.sigma * Math.sqrt(Math.max(1 - delta, WL_KAPPA)) };
  });
}
