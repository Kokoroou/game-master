//! OpenSkill (Weng–Lin, Plackett–Luce) for two sides.
//!
//! Weng & Lin (2011), "A Bayesian Approximation Method for Online Ranking", JMLR 12, Algorithm 4,
//! with the default constants of OpenSkill and no dynamics (`tau = 0`): a bot version never changes
//! strength. The result depends on the order of the matches, so callers feed them in a fixed order.
//! Only IEEE `+ - * / sqrt` and [`crate::detmath::exp`], so every platform gets the same numbers.

use crate::detmath::exp;

pub const MU: f64 = 25.0;
pub const SIGMA: f64 = MU / 3.0;
pub const BETA: f64 = SIGMA / 2.0;
/// Floor of the factor that shrinks `sigma`, so it stays positive.
const KAPPA: f64 = 1e-4;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Skill {
    pub mu: f64,
    pub sigma: f64,
}

impl Default for Skill {
    fn default() -> Self {
        Skill {
            mu: MU,
            sigma: SIGMA,
        }
    }
}

impl Skill {
    /// Conservative score shown on a board: `mu - 3 sigma`.
    pub fn ordinal(self) -> f64 {
        self.mu - 3.0 * self.sigma
    }
}

/// Result of one match, from the first side's point of view.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Win,
    Draw,
    Loss,
}

/// New skills of both sides after one match.
pub fn update(a: Skill, b: Skill, outcome: Outcome) -> (Skill, Skill) {
    let c2 = a.sigma * a.sigma + b.sigma * b.sigma + 2.0 * BETA * BETA;
    let c = c2.sqrt();
    let (ea, eb) = (exp(a.mu / c), exp(b.mu / c));
    let p = ea / (ea + eb);
    // Share of the win that the first side gets.
    let score = match outcome {
        Outcome::Win => 1.0,
        Outcome::Draw => 0.5,
        Outcome::Loss => 0.0,
    };
    let side = |s: Skill, score: f64, p: f64| {
        let var = s.sigma * s.sigma;
        let gamma = s.sigma / c;
        let delta = gamma * var / c2 * p * (1.0 - p);
        Skill {
            mu: s.mu + var / c * (score - p),
            sigma: s.sigma * (1.0 - delta).max(KAPPA).sqrt(),
        }
    };
    (side(a, score, p), side(b, 1.0 - score, 1.0 - p))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_win_between_equals_is_symmetric() {
        let (a, b) = update(Skill::default(), Skill::default(), Outcome::Win);
        // c^2 = 2 sigma^2 + 2 beta^2, p = 1/2.
        let c = (2.0 * SIGMA * SIGMA + 2.0 * BETA * BETA).sqrt();
        let gain = SIGMA * SIGMA / c * 0.5;
        assert!((a.mu - (MU + gain)).abs() < 1e-12);
        assert!((b.mu - (MU - gain)).abs() < 1e-12);
        assert_eq!(a.sigma, b.sigma);
        assert!(a.sigma < SIGMA && a.sigma > 0.9 * SIGMA);
    }

    #[test]
    fn a_draw_between_equals_only_adds_confidence() {
        let (a, b) = update(Skill::default(), Skill::default(), Outcome::Draw);
        assert_eq!((a.mu, b.mu), (MU, MU));
        assert!(a.sigma < SIGMA);
    }

    #[test]
    fn a_loss_is_a_win_seen_from_the_other_side() {
        let (x, y) = (
            Skill {
                mu: 30.0,
                sigma: 4.0,
            },
            Skill::default(),
        );
        let (a, b) = update(x, y, Outcome::Loss);
        let (b2, a2) = update(y, x, Outcome::Win);
        assert!((a.mu - a2.mu).abs() < 1e-12 && (b.mu - b2.mu).abs() < 1e-12);
        assert!(a.mu < x.mu && b.mu > y.mu);
    }
}
