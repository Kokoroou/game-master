//! Greedy search: one ply. It takes the move whose position is worth most to the mover, by the
//! game's [`Heuristic`] (the real result when the move ends the game). Any number of players.
//! In a game without a heuristic it only takes an immediate win and otherwise avoids an
//! immediate loss. See `docs/adr/0018-bot-greedy-alphabeta.md`.

use gm_core::{Move, State};

use crate::Bot;
use crate::heuristic::Heuristic;
use crate::mcts::{reward, shuffle};
use crate::rng::{STREAM_GREEDY, decision_rng};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GreedyBot {
    /// Breaks ties between equal moves.
    pub seed: u64,
}

impl GreedyBot {
    pub fn new(seed: u64) -> GreedyBot {
        GreedyBot { seed }
    }
}

impl Bot for GreedyBot {
    fn choose(&mut self, state: &State) -> Move {
        assert!(!state.is_terminal(), "choose() on a terminal state");
        if state.is_chance_node() {
            return state.sample_chance().expect("chance node");
        }
        let player = state.current_player().expect("not terminal") as usize;
        let heuristic = Heuristic::builtin(state.game());
        let mut moves = state.legal_moves();
        shuffle(
            &mut moves,
            &mut decision_rng(self.seed, STREAM_GREEDY, state),
        );
        let mut best: Option<(i64, Move)> = None;
        for mv in moves {
            let mut next = state.clone();
            next.apply_in_place(&mv).expect("legal move");
            let scored = heuristic
                .as_ref()
                .filter(|_| !next.is_terminal())
                .and_then(|h| h.rewards(&mut next));
            let value = scored.unwrap_or_else(|| reward(&next))[player];
            if best.is_none_or(|(b, _)| value > b) {
                best = Some((value, mv));
            }
        }
        best.expect("a decision node has a legal move").1
    }
}
