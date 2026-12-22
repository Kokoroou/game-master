//! Move times as fixed log-scale histograms: a few slow moves do not shift the median or p90, and
//! the size does not grow with the number of games. Wall-clock times are not deterministic, so
//! nothing here feeds back into play or ratings.

use serde::{Deserialize, Serialize};

/// Number of bins. Bin `i` holds times in `[FIRST_MS * 2^((i-1)/2), FIRST_MS * 2^(i/2))`; bin 0
/// holds everything below `FIRST_MS`, the last bin everything above.
pub const BINS: usize = 48;
pub const FIRST_MS: f64 = 0.1;

/// Move times of one bot in one run of `gm ratings`. Runs are kept apart so that merging the same
/// file twice does not count its moves twice.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimingRun {
    /// Random id of the run.
    pub run: String,
    /// Exact bot, e.g. `mcts:100`.
    pub bot: String,
    /// Factor applied to the measured times to express them on the reference machine.
    pub speed: f64,
    pub bins: Vec<u64>,
}

impl TimingRun {
    pub fn new(run: &str, bot: &str, speed: f64) -> TimingRun {
        TimingRun {
            run: run.into(),
            bot: bot.into(),
            speed,
            bins: vec![0; BINS],
        }
    }

    /// Adds one move that took `ms` on this machine.
    pub fn add(&mut self, ms: f64) {
        self.bins[bin(ms * self.speed)] += 1;
    }

    pub fn moves(&self) -> u64 {
        self.bins.iter().sum()
    }
}

fn bin(ms: f64) -> usize {
    // Upper edges instead of a logarithm: exact at the edges and no libm.
    let mut edge = FIRST_MS;
    for i in 0..BINS - 1 {
        if ms < edge {
            return i;
        }
        edge *= std::f64::consts::SQRT_2;
    }
    BINS - 1
}

/// Time below which a share `q` of the moves fall: the geometric middle of that bin. `None`
/// without moves.
pub fn quantile(bins: &[u64], q: f64) -> Option<f64> {
    let total: u64 = bins.iter().sum();
    if total == 0 {
        return None;
    }
    let want = ((q * total as f64).ceil() as u64).clamp(1, total);
    let mut seen = 0;
    let i = bins.iter().position(|&n| {
        seen += n;
        seen >= want
    })?;
    let mut upper = FIRST_MS;
    for _ in 0..i {
        upper *= std::f64::consts::SQRT_2;
    }
    Some(if i == 0 {
        upper / 2.0
    } else {
        upper / std::f64::consts::SQRT_2.sqrt()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_slow_move_does_not_shift_the_median() {
        let mut t = TimingRun::new("r", "mcts:100", 1.0);
        for _ in 0..99 {
            t.add(10.0);
        }
        t.add(60_000.0);
        let median = quantile(&t.bins, 0.5).unwrap();
        assert!((7.0..15.0).contains(&median), "{median}");
        assert_eq!(quantile(&t.bins, 0.9), Some(median));
        assert!(quantile(&t.bins, 1.0).unwrap() > 10_000.0);
        assert_eq!(t.moves(), 100);
    }

    #[test]
    fn speed_scales_the_times() {
        let mut slow = TimingRun::new("r", "x", 0.5);
        slow.add(20.0);
        let mut reference = TimingRun::new("r", "x", 1.0);
        reference.add(10.0);
        assert_eq!(slow.bins, reference.bins);
        assert_eq!(quantile(&[0; BINS], 0.5), None);
    }

    #[test]
    fn extremes_land_in_the_end_bins() {
        let mut t = TimingRun::new("r", "x", 1.0);
        t.add(0.0);
        t.add(1e12);
        assert_eq!((t.bins[0], t.bins[BINS - 1]), (1, 1));
    }
}
