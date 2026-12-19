import { describe, expect, it } from "vitest";
import { computeUpdate, initialRating, placesFromReturns } from "../src/ratings/apply";
import { eloExpected, eloK, eloUpdate } from "../src/ratings/elo";
import { conservativeRating, WL_BETA, WL_SIGMA, wengLinUpdate } from "../src/ratings/weng-lin";

describe("Elo", () => {
  it("cùng điểm, K=32: thắng +16 / thua -16", () => {
    const r = eloUpdate({ rating: 1500, gamesPlayed: 0 }, { rating: 1500, gamesPlayed: 0 }, 1);
    expect(r.a).toBeCloseTo(1516, 9);
    expect(r.b).toBeCloseTo(1484, 9);
  });
  it("hoà cùng điểm không đổi", () => {
    const r = eloUpdate({ rating: 1500, gamesPlayed: 0 }, { rating: 1500, gamesPlayed: 0 }, 0.5);
    expect(r).toEqual({ a: 1500, b: 1500 });
  });
  it("1600 vs 1400: kỳ vọng 0,759747; thắng +7,688; hoà -8,312 cho người mạnh", () => {
    expect(eloExpected(1600, 1400)).toBeCloseTo(0.7597469, 6);
    const win = eloUpdate({ rating: 1600, gamesPlayed: 0 }, { rating: 1400, gamesPlayed: 0 }, 1);
    expect(win.a - 1600).toBeCloseTo(7.688, 3);
    expect(win.b - 1400).toBeCloseTo(-7.688, 3);
    const draw = eloUpdate({ rating: 1600, gamesPlayed: 0 }, { rating: 1400, gamesPlayed: 0 }, 0.5);
    expect(draw.a - 1600).toBeCloseTo(-8.312, 3);
    expect(draw.b - 1400).toBeCloseTo(8.312, 3);
  });
  it("K giảm sau 30 ván, theo từng người", () => {
    expect(eloK(29)).toBe(32);
    expect(eloK(30)).toBe(16);
    const r = eloUpdate({ rating: 1500, gamesPlayed: 30 }, { rating: 1500, gamesPlayed: 0 }, 1);
    expect(r.a).toBeCloseTo(1508, 9);
    expect(r.b).toBeCloseTo(1484, 9);
  });
});

describe("placesFromReturns", () => {
  it("hạng cạnh tranh, hoà chung hạng", () => {
    expect(placesFromReturns([3, 1, 2])).toEqual([1, 3, 2]);
    expect(placesFromReturns([1, 1, 0])).toEqual([1, 1, 3]);
    expect(placesFromReturns([0, 0, 0])).toEqual([1, 1, 1]);
  });
});

describe("Weng-Lin (Plackett-Luce)", () => {
  const p = { mu: 25, sigma: WL_SIGMA };
  it("3 người cùng điểm, hạng 1,2,3 khớp giá trị tính tay", () => {
    // c^2 = 3*(sigma^2+beta^2); omega = sigma^2/c * {2/3, 1/6, -5/6}; delta = gamma*sigma^2/c^2 * {2/9, 17/36, 17/36}
    const c2 = 3 * (WL_SIGMA ** 2 + WL_BETA ** 2);
    const c = Math.sqrt(c2);
    const k = WL_SIGMA ** 2 / c;
    const g = (WL_SIGMA / c) * (WL_SIGMA ** 2 / c2);
    const out = wengLinUpdate([p, p, p], [1, 2, 3]);
    expect(out[0]!.mu).toBeCloseTo(25 + (2 / 3) * k, 9);
    expect(out[1]!.mu).toBeCloseTo(25 + (1 / 6) * k, 9);
    expect(out[2]!.mu).toBeCloseTo(25 - (5 / 6) * k, 9);
    expect(out[0]!.sigma).toBeCloseTo(WL_SIGMA * Math.sqrt(1 - (2 / 9) * g), 9);
    expect(out[1]!.sigma).toBeCloseTo(WL_SIGMA * Math.sqrt(1 - (17 / 36) * g), 9);
    expect(out[2]!.sigma).toBeCloseTo(WL_SIGMA * Math.sqrt(1 - (17 / 36) * g), 9);
    // giá trị số: +2,869 / +0,717 / -3,586
    expect(out[0]!.mu).toBeCloseTo(27.869, 3);
    expect(out[1]!.mu).toBeCloseTo(25.717, 3);
    expect(out[2]!.mu).toBeCloseTo(21.414, 3);
  });
  it("tổng mu bảo toàn khi cùng sigma; sigma luôn giảm", () => {
    const out = wengLinUpdate([p, p, p, p], [2, 1, 4, 3]);
    expect(out.reduce((s, x) => s + x.mu, 0)).toBeCloseTo(100, 9);
    for (const x of out) expect(x.sigma).toBeLessThan(WL_SIGMA);
  });
  it("hoà hạng chia đều: hai người hoà cùng nhận như nhau", () => {
    const out = wengLinUpdate([p, p, p], [1, 1, 3]);
    expect(out[0]!.mu).toBeCloseTo(out[1]!.mu, 12);
    expect(out[0]!.mu).toBeGreaterThan(25);
    expect(out[2]!.mu).toBeLessThan(25);
    // hoà toàn bộ: không ai đổi mu
    const all = wengLinUpdate([p, p, p], [1, 1, 1]);
    for (const x of all) expect(x.mu).toBeCloseTo(25, 12);
  });
  it("kết quả bất ngờ dịch nhiều hơn kết quả dự kiến", () => {
    const strong = { mu: 30, sigma: 4 };
    const weak = { mu: 20, sigma: 4 };
    const mid = { mu: 25, sigma: 4 };
    const expected = wengLinUpdate([strong, mid, weak], [1, 2, 3]);
    const upset = wengLinUpdate([strong, mid, weak], [3, 2, 1]);
    expect(upset[2]!.mu - weak.mu).toBeGreaterThan(expected[2]!.mu - weak.mu);
  });
  it("điểm bảo thủ = mu - 3 sigma; người mới = 0", () => {
    expect(conservativeRating({ mu: 25, sigma: 25 / 3 })).toBeCloseTo(0, 12);
    expect(conservativeRating({ mu: 30, sigma: 2 })).toBe(24);
  });
  it("tất định: cùng đầu vào cùng đầu ra", () => {
    expect(wengLinUpdate([p, p, p], [1, 2, 3])).toEqual(wengLinUpdate([p, p, p], [1, 2, 3]));
  });
});

describe("computeUpdate", () => {
  it("Elo hoà theo returns bằng nhau", () => {
    const b = initialRating("elo");
    const [x, y] = computeUpdate("elo", [b, b], placesFromReturns([0, 0]));
    expect(x).toEqual({ mu: 1500, sigma: 0, gamesPlayed: 1 });
    expect(y).toEqual({ mu: 1500, sigma: 0, gamesPlayed: 1 });
  });
});
