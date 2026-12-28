//! Expectiminimax with iterative deepening, for two-player games with chance: the player to move
//! takes the best child and a chance node is worth the average of its outcomes, weighted as the
//! rules weight them. The bot reads all outcomes and never the game's seed. Positions at the
//! horizon are scored by the game's [`Heuristic`] (a draw when there is none). The budget counts
//! positions, not time; integers only. With 3+ players it is [`GuidedBot`]. See
//! `docs/adr/0019-bot-expectiminimax-retro.md`.

use gm_core::{Move, Outcome, State};

use crate::heuristic::Heuristic;
use crate::mcts::{MoveStat, REWARD_SCALE, SearchResult, shuffle};
use crate::rng::{STREAM_EXPECTIMINIMAX, decision_rng};
use crate::{Bot, GuidedBot, Level, detmath};

/// Deepest iteration, in player decisions.
const MAX_DEPTH: u32 = 32;
/// Chance events in a row that do not count as depth; later ones do, so the search ends.
const FREE_CHANCE: u32 = 2;
/// Values are rewards times this, leaving room to rank finished positions by their distance.
const FINE: i64 = 1024;
/// A certain win of seat 0.
const WIN: i64 = REWARD_SCALE * FINE;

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

    /// Value of `state` from seat 0, in `0..=WIN`, looking `depth` decisions ahead; `None`
    /// when the budget runs out. `chances` counts the chance events just passed and `ply` the
    /// positions from the root: a sooner win and a later loss are worth more. A draw is half,
    /// whatever the rules score it, since the other seat's value is `WIN - v`.
    fn value(&mut self, state: &mut State, depth: u32, chances: u32, ply: i64) -> Option<i64> {
        match state.outcome() {
            Some(Outcome::Winner(0)) => return Some(WIN - ply),
            Some(Outcome::Winner(_)) => return Some(ply),
            Some(Outcome::Draw) => return Some(WIN / 2),
            None => {}
        }
        if depth == 0 {
            self.cut = true;
            return Some(
                self.heuristic
                    .and_then(|h| h.rewards(state))
                    .map_or(WIN / 2, |v| v[0] * FINE),
            );
        }
        if state.is_chance_node() {
            let next_depth = depth - u32::from(chances >= FREE_CHANCE);
            let (mut sum, mut total) = (0i128, 0i128);
            for (mv, weight) in state.chance_outcomes() {
                let mut next = self.child(state, &mv)?;
                let v = self.value(&mut next, next_depth, chances + 1, ply + 1)?;
                sum += i128::from(v) * i128::from(weight);
                total += i128::from(weight);
            }
            return Some((sum / total.max(1)) as i64);
        }
        let maximising = state.current_player() == Some(0);
        let mut best = None;
        for mv in state.legal_moves() {
            let mut next = self.child(state, &mv)?;
            let v = self.value(&mut next, depth - 1, 0, ply + 1)?;
            best = Some(best.map_or(v, |b: i64| if maximising { b.max(v) } else { b.min(v) }));
        }
        best
    }
}

/// Expectiminimax value of `state` from seat 0, `depth` decisions ahead, in
/// `0..=REWARD_SCALE * 1024` (tests and analysis).
pub fn value(heuristic: Option<&Heuristic>, state: &State, depth: u32) -> i64 {
    Search {
        heuristic,
        used: 0,
        limit: u32::MAX,
        cut: false,
    }
    .value(&mut state.clone(), depth, 0, 0)
    .expect("no budget limit")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ExpectiminimaxBot {
    /// Positions to search per move. One decision ahead is always searched completely.
    pub nodes: u32,
    /// Breaks ties between equal moves.
    pub seed: u64,
}

impl ExpectiminimaxBot {
    pub fn new(nodes: u32, seed: u64) -> ExpectiminimaxBot {
        ExpectiminimaxBot { nodes, seed }
    }

    /// Searches `state` (not terminal, not a chance node). `iterations` of the result is the
    /// number of positions searched; `moves` holds every root move with its expected value at
    /// the deepest finished depth, best first.
    pub fn search(&self, state: &State) -> SearchResult {
        assert!(!state.is_terminal(), "search on a terminal state");
        assert!(!state.is_chance_node(), "search on a chance node");
        if state.players() != 2 {
            return GuidedBot::new(self.nodes.min(Level::Hard.iterations()), self.seed)
                .search(state);
        }
        let player = state.current_player().expect("not terminal");
        let mut root = state.legal_moves();
        shuffle(
            &mut root,
            &mut decision_rng(self.seed, STREAM_EXPECTIMINIMAX, state),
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
            let values: Option<Vec<(Move, i64)>> = root
                .iter()
                .map(|mv| {
                    let mut next = search.child(state, mv)?;
                    let v = search.value(&mut next, depth - 1, 0, 1)?;
                    Some((*mv, if player == 0 { v } else { WIN - v }))
                })
                .collect();
            // An unfinished depth is dropped: its moves were not compared on equal terms.
            let Some(mut values) = values else { break };
            // Stable: equal moves keep their shuffled order.
            values.sort_by_key(|(_, v)| -v);
            result.best = values[0].0;
            result.moves = values
                .into_iter()
                .map(|(mv, v)| MoveStat {
                    mv,
                    visits: depth,
                    value: detmath::round_to(v as f64 / WIN as f64, 6),
                })
                .collect();
            search.limit = self.nodes;
            if !search.cut || search.used >= self.nodes {
                break;
            }
        }
        result.iterations = search.used;
        result
    }
}

impl Bot for ExpectiminimaxBot {
    fn choose(&mut self, state: &State) -> Move {
        assert!(!state.is_terminal(), "choose() on a terminal state");
        if state.is_chance_node() {
            return state.sample_chance().expect("chance node");
        }
        self.search(state).best
    }
}
