//! Level-0 bot: uniform among legal moves.

use gm_core::{Move, State};

use crate::Bot;
use crate::rng::{STREAM_RANDOM, decision_rng, uniform_index};

/// Picks uniformly among legal moves; the draw depends only on `seed` and the position.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RandomBot {
    pub seed: u64,
}

impl RandomBot {
    pub fn new(seed: u64) -> RandomBot {
        RandomBot { seed }
    }
}

impl Bot for RandomBot {
    fn choose(&mut self, state: &State) -> Move {
        assert!(!state.is_terminal(), "choose() on a terminal state");
        if state.is_chance_node() {
            return state.sample_chance().expect("chance node");
        }
        let legal = state.legal_moves();
        let mut rng = decision_rng(self.seed, STREAM_RANDOM, state);
        legal[uniform_index(&mut rng, legal.len())]
    }
}
