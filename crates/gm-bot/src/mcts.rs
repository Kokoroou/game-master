//! Level-2 bot: Monte Carlo Tree Search (UCT) with chance nodes and N players.
//!
//! - **Values:** every node keeps one accumulated reward per seat (a vector). At a decision node
//!   the seat to move picks the child that maximises *its own* component (max^n UCT). With two
//!   zero-sum players this is plain UCT. See `docs/adr/0003-mcts-multiplayer.md`.
//! - **Chance nodes:** an outcome is sampled with the outcome weights using the bot's own RNG
//!   (never the game's chance stream, which would leak future dice); each outcome gets its own
//!   child, so the tree averages over outcomes in proportion to their weights.
//! - **Rewards:** terminal returns are mapped to integers in `0..=REWARD_SCALE` with the spec's
//!   scoring range, summed as `i64`. UCB uses `f64` with `+ - * / sqrt` and [`detmath::ln`], so the
//!   search is bit-identical on native and wasm32.
//! - **Final move:** most visited root child; ties go to the higher mean, then to the earlier
//!   child in the (seeded) expansion order.

use gm_core::{Move, State};
use rand_chacha::ChaCha8Rng;
use serde::{Deserialize, Serialize};

use crate::Bot;
use crate::detmath;
use crate::rng::{STREAM_MCTS, decision_rng, sample_outcome, uniform_index, weighted_index};

/// Rewards are scaled to `0..=REWARD_SCALE` (loss .. win of the spec's scoring).
pub const REWARD_SCALE: i64 = 1_000_000;

const NONE: u32 = u32::MAX;

/// MCTS parameters. The search is deterministic for a given config and state.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct MctsConfig {
    /// Simulations per move (each = selection, expansion, random rollout, backpropagation).
    pub iterations: u32,
    /// UCT exploration constant `c` in `mean + c * sqrt(ln N / n)` (rewards in `[0, 1]`).
    pub exploration: f64,
    /// Seed of the bot's private RNG stream.
    pub seed: u64,
    /// Rollouts longer than this many moves (chance moves included) stop and score as a draw.
    pub max_rollout_moves: u32,
}

impl MctsConfig {
    pub const DEFAULT_EXPLORATION: f64 = 1.0;
    pub const DEFAULT_MAX_ROLLOUT_MOVES: u32 = 2_000;

    pub fn new(iterations: u32, seed: u64) -> MctsConfig {
        MctsConfig {
            iterations,
            exploration: Self::DEFAULT_EXPLORATION,
            seed,
            max_rollout_moves: Self::DEFAULT_MAX_ROLLOUT_MOVES,
        }
    }
}

impl Default for MctsConfig {
    fn default() -> Self {
        MctsConfig::new(1_000, 0)
    }
}

/// Statistics of one root move after a search.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MoveStat {
    #[serde(rename = "move")]
    pub mv: Move,
    pub visits: u32,
    /// Mean reward of the seat to move after this move, in `[0, 1]` (1 = win, 0 = loss).
    pub value: f64,
}

/// Result of [`MctsBot::search`]: chosen move plus per-move statistics (for hints/analysis).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SearchResult {
    #[serde(rename = "move")]
    pub best: Move,
    /// Seat that moves in the searched state.
    pub player: u8,
    pub iterations: u32,
    /// Root moves in decreasing visit order (unvisited moves omitted).
    pub moves: Vec<MoveStat>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Decision(u8),
    Chance,
    Terminal,
}

struct Node {
    kind: Kind,
    visits: u32,
    /// Decision: legal moves in seeded random order. Chance: outcome moves.
    moves: Vec<Move>,
    /// Chance outcome weights.
    weights: Vec<u32>,
    children: Vec<u32>,
    /// Decision: children created so far (moves[..expanded] have children).
    expanded: u32,
}

struct Tree {
    players: usize,
    nodes: Vec<Node>,
    /// Accumulated rewards, `players` entries per node.
    values: Vec<i64>,
    lo: i64,
    hi: i64,
}

impl Tree {
    fn new(state: &State) -> Tree {
        let sc = state.game().spec().scoring;
        Tree {
            players: state.players() as usize,
            nodes: Vec::new(),
            values: Vec::new(),
            lo: sc.win.min(sc.loss).min(sc.draw),
            hi: sc.win.max(sc.loss).max(sc.draw),
        }
    }

    fn add_node(&mut self, state: &State, rng: &mut ChaCha8Rng) -> u32 {
        let (kind, moves, weights) = if state.is_terminal() {
            (Kind::Terminal, Vec::new(), Vec::new())
        } else if state.is_chance_node() {
            let (m, w) = state.chance_outcomes().into_iter().unzip();
            (Kind::Chance, m, w)
        } else {
            let mut m = state.legal_moves();
            shuffle(&mut m, rng);
            (
                Kind::Decision(state.current_player().expect("not terminal")),
                m,
                Vec::new(),
            )
        };
        let children = vec![NONE; moves.len()];
        self.nodes.push(Node {
            kind,
            visits: 0,
            moves,
            weights,
            children,
            expanded: 0,
        });
        self.values.extend(std::iter::repeat_n(0, self.players));
        (self.nodes.len() - 1) as u32
    }

    /// Integer reward per seat in `0..=REWARD_SCALE`.
    fn reward(&self, state: &State) -> Vec<i64> {
        let span = self.hi - self.lo;
        if !state.is_terminal() || span == 0 {
            let draw = if span == 0 {
                REWARD_SCALE / 2
            } else {
                let d = state.game().spec().scoring.draw.clamp(self.lo, self.hi);
                (d - self.lo) * REWARD_SCALE / span
            };
            return vec![draw; self.players];
        }
        state
            .returns()
            .into_iter()
            .map(|r| (r.clamp(self.lo, self.hi) - self.lo) * REWARD_SCALE / span)
            .collect()
    }

    fn mean(&self, node: u32, player: u8) -> f64 {
        let n = &self.nodes[node as usize];
        if n.visits == 0 {
            return 0.0;
        }
        let v = self.values[node as usize * self.players + player as usize];
        v as f64 / (n.visits as f64 * REWARD_SCALE as f64)
    }

    /// UCT child of a fully expanded decision node.
    fn select(&self, node: u32, player: u8, c: f64) -> usize {
        let n = &self.nodes[node as usize];
        let log_n = detmath::ln(n.visits.max(1) as f64);
        let mut best = 0;
        let mut best_score = f64::NEG_INFINITY;
        for (i, &ch) in n.children.iter().enumerate() {
            let visits = self.nodes[ch as usize].visits.max(1) as f64;
            let score = self.mean(ch, player) + c * (log_n / visits).sqrt();
            if score > best_score {
                best_score = score;
                best = i;
            }
        }
        best
    }
}

fn shuffle(moves: &mut [Move], rng: &mut ChaCha8Rng) {
    for i in (1..moves.len()).rev() {
        let j = uniform_index(rng, i + 1);
        moves.swap(i, j);
    }
}

/// UCT bot with chance nodes and vector (per-seat) values.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MctsBot {
    pub config: MctsConfig,
}

impl MctsBot {
    pub fn new(config: MctsConfig) -> MctsBot {
        MctsBot { config }
    }

    /// Runs `config.iterations` simulations from `state` (not terminal, not a chance node).
    pub fn search(&self, state: &State) -> SearchResult {
        self.run(state, &mut |_| true)
    }

    /// Like [`Self::search`] but also stops after `budget` wall-clock time (and never exceeds
    /// `config.iterations`). **Not deterministic:** the number of simulations depends on the
    /// machine. Native only (wasm32 has no clock in `std`).
    #[cfg(not(target_arch = "wasm32"))]
    pub fn search_timed(&self, state: &State, budget: std::time::Duration) -> SearchResult {
        let start = std::time::Instant::now();
        self.run(state, &mut |i| i % 32 != 0 || start.elapsed() < budget)
    }

    fn run(&self, state: &State, keep_going: &mut dyn FnMut(u32) -> bool) -> SearchResult {
        assert!(!state.is_terminal(), "search on a terminal state");
        assert!(!state.is_chance_node(), "search on a chance node");
        let player = state.current_player().expect("not terminal");
        let mut rng = decision_rng(self.config.seed, STREAM_MCTS, state);
        let mut tree = Tree::new(state);
        let root = tree.add_node(state, &mut rng);
        let mut done = 0;
        if tree.nodes[0].moves.len() > 1 {
            let mut path = Vec::new();
            while done < self.config.iterations && keep_going(done) {
                self.iterate(&mut tree, state, &mut rng, &mut path);
                done += 1;
            }
        }
        let r = &tree.nodes[root as usize];
        let mut stats: Vec<(usize, MoveStat)> = r
            .children
            .iter()
            .enumerate()
            .filter(|(_, ch)| **ch != NONE)
            .map(|(i, &ch)| {
                (
                    i,
                    MoveStat {
                        mv: r.moves[i],
                        visits: tree.nodes[ch as usize].visits,
                        value: tree.mean(ch, player),
                    },
                )
            })
            .collect();
        // Most visits, then higher mean, then earlier in expansion order.
        stats.sort_by(|(ia, a), (ib, b)| {
            b.visits
                .cmp(&a.visits)
                .then(b.value.total_cmp(&a.value))
                .then(ia.cmp(ib))
        });
        let best = stats.first().map_or(r.moves[0], |(_, s)| s.mv);
        SearchResult {
            best,
            player,
            iterations: done,
            moves: stats
                .into_iter()
                .map(|(_, mut s)| {
                    s.value = detmath::round_to(s.value, 6);
                    s
                })
                .collect(),
        }
    }

    fn iterate(&self, tree: &mut Tree, root: &State, rng: &mut ChaCha8Rng, path: &mut Vec<u32>) {
        let mut state = root.clone();
        path.clear();
        let mut node = 0u32;
        path.push(node);
        loop {
            let n = &tree.nodes[node as usize];
            match n.kind {
                Kind::Terminal => break,
                Kind::Chance => {
                    let i = weighted_index(rng, &n.weights);
                    let mv = n.moves[i];
                    let child = n.children[i];
                    state.apply_in_place(&mv).expect("legal chance outcome");
                    node = if child == NONE {
                        let c = tree.add_node(&state, rng);
                        tree.nodes[node as usize].children[i] = c;
                        c
                    } else {
                        child
                    };
                    path.push(node);
                }
                Kind::Decision(p) => {
                    if (n.expanded as usize) < n.moves.len() {
                        let i = n.expanded as usize;
                        let mv = n.moves[i];
                        state.apply_in_place(&mv).expect("legal move");
                        let c = tree.add_node(&state, rng);
                        let parent = &mut tree.nodes[node as usize];
                        parent.children[i] = c;
                        parent.expanded += 1;
                        path.push(c);
                        break;
                    }
                    let i = tree.select(node, p, self.config.exploration);
                    let n = &tree.nodes[node as usize];
                    state.apply_in_place(&n.moves[i]).expect("legal move");
                    node = n.children[i];
                    path.push(node);
                }
            }
        }
        self.rollout(&mut state, rng);
        let reward = tree.reward(&state);
        let p = tree.players;
        for &id in path.iter() {
            tree.nodes[id as usize].visits += 1;
            let base = id as usize * p;
            for (k, r) in reward.iter().enumerate() {
                tree.values[base + k] += r;
            }
        }
    }

    /// Uniform random playout; chance outcomes drawn from their weights with the bot RNG.
    fn rollout(&self, state: &mut State, rng: &mut ChaCha8Rng) {
        let mut steps = 0;
        while !state.is_terminal() && steps < self.config.max_rollout_moves {
            let mv = if state.is_chance_node() {
                sample_outcome(rng, state)
            } else {
                let legal = state.legal_moves();
                legal[uniform_index(rng, legal.len())]
            };
            state.apply_in_place(&mv).expect("legal move");
            steps += 1;
        }
    }
}

impl Bot for MctsBot {
    fn choose(&mut self, state: &State) -> Move {
        assert!(!state.is_terminal(), "choose() on a terminal state");
        if state.is_chance_node() {
            return state.sample_chance().expect("chance node");
        }
        self.search(state).best
    }
}
