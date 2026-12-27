//! Alpha-beta (minimax with pruning) with iterative deepening, for two-player games without
//! chance. Positions at the search horizon are scored by the game's [`Heuristic`] (a draw when
//! there is none). The budget counts positions, not time, so the choice is the same on every
//! machine; integers only. In other games it is [`GuidedBot`]. See
//! `docs/adr/0018-bot-greedy-alphabeta.md`.

use gm_core::{Move, State};

use crate::heuristic::Heuristic;
use crate::mcts::{MoveStat, REWARD_SCALE, SearchResult, shuffle};
use crate::rng::{STREAM_ALPHABETA, decision_rng};
use crate::{Bot, GuidedBot, Level, detmath};

/// Deepest iteration.
const MAX_DEPTH: u32 = 64;

/// Value of a finished or unscored position, from seat 0. A real result lies outside
/// `0..=REWARD_SCALE`, where the heuristic scores are, and a quicker win is worth more.
fn evaluate(heuristic: Option<&Heuristic>, state: &mut State, ply: i64) -> i64 {
    if state.is_terminal() {
        let returns = state.returns();
        return match returns[0].cmp(&returns[1]) {
            std::cmp::Ordering::Greater => 2 * REWARD_SCALE - ply,
            std::cmp::Ordering::Less => ply - REWARD_SCALE,
            std::cmp::Ordering::Equal => REWARD_SCALE / 2,
        };
    }
    heuristic
        .and_then(|h| h.rewards(state))
        .map_or(REWARD_SCALE / 2, |v| v[0])
}

struct Search<'a> {
    heuristic: Option<&'a Heuristic>,
    /// Positions reached so far.
    used: u32,
    /// Stop once `used` reaches this.
    limit: u32,
    /// The current iteration stopped a line at the horizon.
    cut: bool,
}

impl Search<'_> {
    fn child(&mut self, state: &State, mv: &Move) -> Option<State> {
        if self.used >= self.limit {
            return None;
        }
        self.used += 1;
        let mut next = state.clone();
        next.apply_in_place(mv).expect("legal move");
        Some(next)
    }

    /// Value of `state` searched `depth` plies; `None` when the budget runs out. The side to move
    /// is read from the state, so a player who moves twice keeps maximising.
    fn value(
        &mut self,
        state: &mut State,
        depth: u32,
        ply: i64,
        alpha: i64,
        beta: i64,
    ) -> Option<i64> {
        if state.is_terminal() || depth == 0 {
            self.cut |= !state.is_terminal();
            return Some(evaluate(self.heuristic, state, ply));
        }
        let maximising = state.current_player() == Some(0);
        let moves = state.legal_moves();
        let mut window = Window::new(maximising, alpha, beta);
        if depth == 1 {
            // The children are leaves: create them one by one, so a cutoff saves the rest.
            for mv in &moves {
                let mut next = self.child(state, mv)?;
                self.cut |= !next.is_terminal();
                if window.take(evaluate(self.heuristic, &mut next, ply + 1)) {
                    break;
                }
            }
        } else {
            // Best-looking children first, so that more of the others are pruned.
            let mut children = Vec::with_capacity(moves.len());
            for mv in &moves {
                let mut next = self.child(state, mv)?;
                children.push((evaluate(self.heuristic, &mut next, ply + 1), next));
            }
            children.sort_by_key(|c| if maximising { -c.0 } else { c.0 });
            for (_, mut next) in children {
                let v = self.value(&mut next, depth - 1, ply + 1, window.alpha, window.beta)?;
                if window.take(v) {
                    break;
                }
            }
        }
        Some(window.best)
    }
}

/// The bounds of one decision node and its best child so far.
struct Window {
    maximising: bool,
    alpha: i64,
    beta: i64,
    best: i64,
}

impl Window {
    fn new(maximising: bool, alpha: i64, beta: i64) -> Window {
        let best = if maximising { i64::MIN } else { i64::MAX };
        Window {
            maximising,
            alpha,
            beta,
            best,
        }
    }

    /// Adds a child; true when the other side will never allow this position.
    fn take(&mut self, v: i64) -> bool {
        if self.maximising {
            self.best = self.best.max(v);
            self.alpha = self.alpha.max(v);
        } else {
            self.best = self.best.min(v);
            self.beta = self.beta.min(v);
        }
        self.alpha >= self.beta
    }
}

/// Alpha-beta value of `state` from seat 0, searched exactly `depth` plies. Same number as plain
/// minimax. For two-player games without chance (tests and analysis).
pub fn value(heuristic: Option<&Heuristic>, state: &State, depth: u32) -> i64 {
    Search {
        heuristic,
        used: 0,
        limit: u32::MAX,
        cut: false,
    }
    .value(&mut state.clone(), depth, 0, i64::MIN, i64::MAX)
    .expect("no budget limit")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AlphaBetaBot {
    /// Positions to search per move. The first ply is always searched completely.
    pub nodes: u32,
    /// Breaks ties between equal moves.
    pub seed: u64,
}

impl AlphaBetaBot {
    pub fn new(nodes: u32, seed: u64) -> AlphaBetaBot {
        AlphaBetaBot { nodes, seed }
    }

    /// Searches `state` (not terminal, not a chance node). `iterations` of the result is the
    /// number of positions searched and `moves` holds the chosen move only (pruning leaves no
    /// exact value for the others).
    pub fn search(&self, state: &State) -> SearchResult {
        assert!(!state.is_terminal(), "search on a terminal state");
        assert!(!state.is_chance_node(), "search on a chance node");
        if state.players() != 2 || !state.game().spec().chance.is_empty() {
            return GuidedBot::new(self.nodes.min(Level::Hard.iterations()), self.seed)
                .search(state);
        }
        let player = state.current_player().expect("not terminal");
        let maximising = player == 0;
        let mut root = state.legal_moves();
        shuffle(
            &mut root,
            &mut decision_rng(self.seed, STREAM_ALPHABETA, state),
        );
        let mut result = SearchResult {
            best: root[0],
            player,
            iterations: 0,
            moves: Vec::new(),
        };
        if root.len() == 1 {
            return result;
        }
        let heuristic = Heuristic::builtin(state.game());
        let mut search = Search {
            heuristic: heuristic.as_ref(),
            used: 0,
            limit: u32::MAX,
            cut: false,
        };
        for depth in 1..=MAX_DEPTH {
            search.cut = false;
            let (mut alpha, mut beta) = (i64::MIN, i64::MAX);
            let mut top: Option<(i64, usize)> = None;
            for (i, mv) in root.iter().enumerate() {
                let value = search
                    .child(state, mv)
                    .and_then(|mut next| search.value(&mut next, depth - 1, 1, alpha, beta));
                let Some(v) = value else {
                    result.iterations = search.used;
                    return result;
                };
                // A later move must be strictly better: a pruned one only reaches the bound.
                if top.is_none_or(|(t, _)| if maximising { v > t } else { v < t }) {
                    top = Some((v, i));
                }
                if maximising {
                    alpha = alpha.max(v);
                } else {
                    beta = beta.min(v);
                }
            }
            let (v, i) = top.expect("a decision node has a legal move");
            // The best move goes first in the next iteration.
            root[..=i].rotate_right(1);
            let own = if maximising { v } else { REWARD_SCALE - v };
            result.best = root[0];
            result.moves = vec![MoveStat {
                mv: root[0],
                visits: depth,
                value: detmath::round_to(
                    own.clamp(0, REWARD_SCALE) as f64 / REWARD_SCALE as f64,
                    6,
                ),
            }];
            // Stop when every line was followed to its end, or the result is already forced.
            if !search.cut || !(0..=REWARD_SCALE).contains(&v) {
                break;
            }
            search.limit = self.nodes;
            if search.used >= self.nodes {
                break;
            }
        }
        result.iterations = search.used;
        result
    }
}

impl Bot for AlphaBetaBot {
    fn choose(&mut self, state: &State) -> Move {
        assert!(!state.is_terminal(), "choose() on a terminal state");
        if state.is_chance_node() {
            return state.sample_chance().expect("chance node");
        }
        self.search(state).best
    }
}
