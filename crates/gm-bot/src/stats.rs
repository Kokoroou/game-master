//! Statistics for simulation results: Wilson intervals, Elo, length summaries.
//!
//! Only `+ - * / sqrt` and [`crate::detmath`] are used, so reports are bit-identical across
//! platforms for the same games.

use serde::{Deserialize, Serialize};

use crate::detmath::{log10, round_to};

/// Two-sided 95% normal quantile.
pub const Z95: f64 = 1.959_963_984_540_054;

/// A proportion with its 95% Wilson score interval.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Proportion {
    pub count: f64,
    pub n: u64,
    pub rate: f64,
    pub ci95: [f64; 2],
}

/// Wilson score interval for `k` successes in `n` trials (`k` may be fractional, e.g. a score
/// with draws as 1/2). Returns `[0, 1]` when `n = 0`.
pub fn wilson(k: f64, n: u64, z: f64) -> [f64; 2] {
    if n == 0 {
        return [0.0, 1.0];
    }
    let n = n as f64;
    let p = (k / n).clamp(0.0, 1.0);
    let z2 = z * z;
    let denom = 1.0 + z2 / n;
    let center = (p + z2 / (2.0 * n)) / denom;
    let half = z * (p * (1.0 - p) / n + z2 / (4.0 * n * n)).sqrt() / denom;
    [(center - half).max(0.0), (center + half).min(1.0)]
}

impl Proportion {
    pub fn new(count: f64, n: u64) -> Proportion {
        let rate = if n == 0 { 0.0 } else { count / n as f64 };
        let ci = wilson(count, n, Z95);
        Proportion {
            count,
            n,
            rate: round_to(rate, 4),
            ci95: [round_to(ci[0], 4), round_to(ci[1], 4)],
        }
    }
}

/// Elo difference implied by an expected score `s` in `(0, 1)`: `400 log10(s / (1 - s))`.
/// `None` at 0 or 1 (unbounded).
pub fn elo_from_score(s: f64) -> Option<f64> {
    if s <= 0.0 || s >= 1.0 || s.is_nan() {
        None
    } else {
        Some(400.0 * log10(s / (1.0 - s)))
    }
}

/// Elo difference of bot A over bot B from a 2-player head-to-head.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct EloEstimate {
    pub wins: u64,
    pub draws: u64,
    pub losses: u64,
    /// Score of A: (wins + draws / 2) / games.
    pub score: f64,
    /// `None` when the score is 0 or 1 (difference unbounded).
    pub elo_diff: Option<f64>,
    /// Elo of the Wilson 95% bounds of the score; `None` for an unbounded side.
    pub ci95: [Option<f64>; 2],
}

/// Elo estimate with a 95% interval (Wilson interval on the score, mapped through the Elo
/// curve; draws count as half a win).
pub fn elo_estimate(wins: u64, draws: u64, losses: u64) -> EloEstimate {
    let n = wins + draws + losses;
    let k = wins as f64 + draws as f64 / 2.0;
    let s = if n == 0 { 0.5 } else { k / n as f64 };
    let ci = wilson(k, n, Z95);
    let r = |x: Option<f64>| x.map(|v| round_to(v, 1));
    EloEstimate {
        wins,
        draws,
        losses,
        score: round_to(s, 4),
        elo_diff: r(elo_from_score(s)),
        ci95: [r(elo_from_score(ci[0])), r(elo_from_score(ci[1]))],
    }
}

/// Mean, median and nearest-rank percentiles of game lengths.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct LengthSummary {
    pub mean: f64,
    pub median: f64,
    pub p95: u32,
    pub min: u32,
    pub max: u32,
}

pub fn length_summary(lengths: &[u32]) -> LengthSummary {
    if lengths.is_empty() {
        return LengthSummary {
            mean: 0.0,
            median: 0.0,
            p95: 0,
            min: 0,
            max: 0,
        };
    }
    let mut v = lengths.to_vec();
    v.sort_unstable();
    let n = v.len();
    let sum: u64 = v.iter().map(|&x| x as u64).sum();
    let median = if n % 2 == 1 {
        v[n / 2] as f64
    } else {
        (v[n / 2 - 1] as f64 + v[n / 2] as f64) / 2.0
    };
    // Nearest rank: ceil(0.95 n), 1-based.
    let rank = (95 * n).div_ceil(100).max(1);
    LengthSummary {
        mean: round_to(sum as f64 / n as f64, 2),
        median,
        p95: v[rank - 1],
        min: v[0],
        max: v[n - 1],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wilson_known_values() {
        // 50/100 -> about [0.4038, 0.5962].
        let [lo, hi] = wilson(50.0, 100, Z95);
        assert!((lo - 0.4038).abs() < 1e-4 && (hi - 0.5962).abs() < 1e-4);
        let [lo, hi] = wilson(0.0, 10, Z95);
        assert_eq!(lo, 0.0);
        assert!((hi - 0.2775).abs() < 1e-4);
        assert_eq!(wilson(0.0, 0, Z95), [0.0, 1.0]);
    }

    #[test]
    fn elo_curve() {
        assert_eq!(elo_from_score(0.5), Some(0.0));
        assert!((elo_from_score(0.75).unwrap() - 190.85).abs() < 0.01);
        assert_eq!(elo_from_score(1.0), None);
        let e = elo_estimate(60, 20, 20);
        assert_eq!(e.score, 0.7);
        let d = e.elo_diff.unwrap();
        assert!(e.ci95[0].unwrap() < d && d < e.ci95[1].unwrap());
        let e = elo_estimate(10, 0, 0);
        assert_eq!(e.elo_diff, None);
        assert!(e.ci95[0].unwrap() > 0.0);
    }

    #[test]
    fn lengths() {
        let s = length_summary(&[5, 1, 3, 2, 4, 6, 7, 8, 9, 10]);
        assert_eq!(s.median, 5.5);
        assert_eq!(s.p95, 10);
        assert_eq!(s.mean, 5.5);
        assert_eq!((s.min, s.max), (1, 10));
        let s = length_summary(&(1..=100).collect::<Vec<_>>());
        assert_eq!(s.p95, 95);
    }
}
