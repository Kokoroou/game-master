//! Retrograde analysis: exact play when the rest of the game is small enough to list.
//!
//! The bot collects every position reachable from the current one (equal positions merged by
//! [`State::identity`]), then works backwards from the finished ones. A position is won by the
//! player to move when one child is, and won by the opponent when every child is; what stays
//! unlabelled can be repeated for ever and is a draw. Winners take the shortest way, losers the
//! longest. Two players and no chance; when more than `positions` positions are reachable (or in
//! other games) it is [`GuidedBot`] at [`Level::Hard`]. See
//! `docs/adr/0019-bot-expectiminimax-retro.md`.

use std::collections::{BTreeMap, VecDeque};

use gm_core::{Move, Outcome, State};

use crate::rng::{STREAM_RETRO, decision_rng, uniform_index};
use crate::{Bot, GuidedBot, Level};

/// Result of a position with perfect play: the winning seat and the plies to the end.
/// `None` is a draw.
pub type Verdict = Option<(u8, u32)>;

struct Node {
    /// Seat to move (of a finished position: unused).
    mover: u8,
    parents: Vec<u32>,
    /// Children not yet known to be won by the opponent.
    open: u32,
    verdict: Verdict,
}

/// Solves `state` and returns its legal moves with the verdict of the position after each;
/// `None` when the game is not two-player without chance or has more than `positions` positions.
pub fn solve(state: &State, positions: u32) -> Option<Vec<(Move, Verdict)>> {
    if state.players() != 2 || !state.game().spec().chance.is_empty() || state.is_terminal() {
        return None;
    }
    let counted =
        serde_json::to_string(state.game().spec()).is_ok_and(|s| s.contains("move_count"));
    let node = |s: &State| Node {
        mover: s.current_player().unwrap_or(0),
        parents: Vec::new(),
        open: 0,
        verdict: match s.outcome() {
            Some(Outcome::Winner(w)) => Some((w, 0)),
            _ => None,
        },
    };
    let mut ids: BTreeMap<Vec<u8>, u32> = BTreeMap::from([(state.identity(counted), 0)]);
    let mut nodes = vec![node(state)];
    let mut todo = VecDeque::from([(0u32, state.clone())]);
    let mut root = Vec::new();
    // Won positions, in order of distance to the end.
    let mut solved = VecDeque::new();
    while let Some((id, at)) = todo.pop_front() {
        for mv in at.legal_moves() {
            let mut next = at.clone();
            next.apply_in_place(&mv).expect("legal move");
            let next_id = match ids.entry(next.identity(counted)) {
                std::collections::btree_map::Entry::Occupied(e) => *e.get(),
                std::collections::btree_map::Entry::Vacant(e) => {
                    let new = nodes.len() as u32;
                    if new >= positions {
                        return None;
                    }
                    e.insert(new);
                    let child = node(&next);
                    if child.verdict.is_some() {
                        solved.push_back(new);
                    }
                    nodes.push(child);
                    if !next.is_terminal() {
                        todo.push_back((new, next));
                    }
                    new
                }
            };
            if id == 0 {
                root.push((mv, next_id));
            }
            nodes[next_id as usize].parents.push(id);
            nodes[id as usize].open += 1;
        }
    }
    while let Some(child) = solved.pop_front() {
        let (winner, plies) = nodes[child as usize].verdict.expect("queued as won");
        for parent in std::mem::take(&mut nodes[child as usize].parents) {
            let p = &mut nodes[parent as usize];
            if p.verdict.is_some() {
                continue;
            }
            if p.mover != winner {
                p.open -= 1;
                if p.open > 0 {
                    continue;
                }
            }
            p.verdict = Some((winner, plies + 1));
            solved.push_back(parent);
        }
    }
    Some(
        root.into_iter()
            .map(|(mv, id)| (mv, nodes[id as usize].verdict))
            .collect(),
    )
}

/// The best moves of `player` among solved moves: the quickest win, else any draw, else the
/// slowest loss.
fn best(player: u8, moves: &[(Move, Verdict)]) -> Vec<Move> {
    let rank = |v: &Verdict| match *v {
        Some((w, plies)) if w == player => (2, -i64::from(plies)),
        None => (1, 0),
        Some((_, plies)) => (0, i64::from(plies)),
    };
    let top = moves.iter().map(|(_, v)| rank(v)).max();
    moves
        .iter()
        .filter(|(_, v)| Some(rank(v)) == top)
        .map(|(mv, _)| *mv)
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RetroBot {
    /// Most positions to analyse in one move.
    pub positions: u32,
    /// Breaks ties between equal moves.
    pub seed: u64,
}

impl RetroBot {
    pub fn new(positions: u32, seed: u64) -> RetroBot {
        RetroBot { positions, seed }
    }
}

impl Bot for RetroBot {
    fn choose(&mut self, state: &State) -> Move {
        assert!(!state.is_terminal(), "choose() on a terminal state");
        if state.is_chance_node() {
            return state.sample_chance().expect("chance node");
        }
        let player = state.current_player().expect("not terminal");
        match solve(state, self.positions) {
            Some(moves) => {
                let moves = best(player, &moves);
                let mut rng = decision_rng(self.seed, STREAM_RETRO, state);
                moves[uniform_index(&mut rng, moves.len())]
            }
            None => GuidedBot::new(Level::Hard.iterations(), self.seed).choose(state),
        }
    }
}
