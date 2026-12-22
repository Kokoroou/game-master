//! Heuristic search: UCT without rollouts, on positions scored by a [`Heuristic`].
//!
//! Each iteration walks down to a leaf, creates **all** its children, scores every child with the
//! heuristic (or its real result when the game is over) and backs up the child that is best for
//! the seat to move at the leaf. Everything else is as in [`crate::mcts`]: one value per seat
//! (max^n), sampled chance outcomes, integer rewards, portable arithmetic. Games without a
//! heuristic are searched by [`MctsBot`]. See `docs/adr/0010-bot-heuristics.md`.

use gm_core::{Move, State};
use rand_chacha::ChaCha8Rng;

use crate::heuristic::Heuristic;
use crate::mcts::{MctsBot, MctsConfig, MoveStat, REWARD_SCALE, SearchResult, reward, shuffle};
use crate::rng::{STREAM_MCTS, decision_rng, weighted_index};
use crate::{Bot, detmath};

const NONE: u32 = u32::MAX;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Decision(u8),
    Chance,
    Terminal,
}

struct Node {
    kind: Kind,
    visits: u32,
    /// Filled when the node is expanded (empty before).
    moves: Vec<Move>,
    /// Chance outcome weights.
    weights: Vec<u32>,
    children: Vec<u32>,
}

struct Tree<'a> {
    heuristic: &'a Heuristic,
    players: usize,
    exploration: f64,
    nodes: Vec<Node>,
    /// Accumulated rewards, `players` entries per node.
    values: Vec<i64>,
}

impl Tree<'_> {
    /// Adds a node for `state`, scored once.
    fn add_scored(&mut self, state: &mut State) -> (u32, Vec<i64>) {
        let kind = if state.is_terminal() {
            Kind::Terminal
        } else if state.is_chance_node() {
            Kind::Chance
        } else {
            Kind::Decision(state.current_player().expect("not terminal"))
        };
        let value = if kind == Kind::Terminal {
            None
        } else {
            self.heuristic.rewards(state)
        }
        .unwrap_or_else(|| reward(state));
        self.nodes.push(Node {
            kind,
            visits: 1,
            moves: Vec::new(),
            weights: Vec::new(),
            children: Vec::new(),
        });
        self.values.extend_from_slice(&value);
        ((self.nodes.len() - 1) as u32, value)
    }

    fn mean(&self, node: u32, player: u8) -> f64 {
        let v = self.values[node as usize * self.players + player as usize];
        v as f64 / (self.nodes[node as usize].visits as f64 * REWARD_SCALE as f64)
    }

    /// UCT child of an expanded decision node.
    fn select(&self, node: u32, player: u8) -> usize {
        let n = &self.nodes[node as usize];
        let log_n = detmath::ln(n.visits as f64);
        let mut best = 0;
        let mut best_score = f64::NEG_INFINITY;
        for (i, &ch) in n.children.iter().enumerate() {
            let visits = self.nodes[ch as usize].visits as f64;
            let score = self.mean(ch, player) + self.exploration * (log_n / visits).sqrt();
            if score > best_score {
                best_score = score;
                best = i;
            }
        }
        best
    }

    /// Creates and scores every child of decision node `node`; returns the value of the child
    /// that is best for `player`.
    fn expand(&mut self, node: u32, player: u8, state: &State, rng: &mut ChaCha8Rng) -> Vec<i64> {
        let mut moves = state.legal_moves();
        shuffle(&mut moves, rng);
        let mut best: Option<Vec<i64>> = None;
        let mut children = Vec::with_capacity(moves.len());
        for mv in &moves {
            let mut next = state.clone();
            next.apply_in_place(mv).expect("legal move");
            let (id, value) = self.add_scored(&mut next);
            children.push(id);
            let p = player as usize;
            if best.as_ref().is_none_or(|b| value[p] > b[p]) {
                best = Some(value);
            }
        }
        let n = &mut self.nodes[node as usize];
        n.moves = moves;
        n.children = children;
        best.expect("a decision node has a legal move")
    }

    /// A root move ends the game with the best possible result for `player`: no need to search.
    /// (Its mean is then the highest of the root moves, which all have one visit.)
    fn wins_now(&self, player: u8) -> bool {
        self.nodes[0].children.iter().any(|&ch| {
            self.nodes[ch as usize].kind == Kind::Terminal
                && self.values[ch as usize * self.players + player as usize] == REWARD_SCALE
        })
    }

    fn iterate(&mut self, root: &State, rng: &mut ChaCha8Rng, path: &mut Vec<u32>) {
        let mut state = root.clone();
        let mut node = 0u32;
        path.clear();
        path.push(node);
        let value = loop {
            match self.nodes[node as usize].kind {
                Kind::Terminal => break reward(&state),
                Kind::Chance => {
                    if self.nodes[node as usize].moves.is_empty() {
                        let (moves, weights): (Vec<_>, Vec<_>) =
                            state.chance_outcomes().into_iter().unzip();
                        let n = &mut self.nodes[node as usize];
                        n.children = vec![NONE; moves.len()];
                        n.moves = moves;
                        n.weights = weights;
                    }
                    let n = &self.nodes[node as usize];
                    let i = weighted_index(rng, &n.weights);
                    let child = n.children[i];
                    state
                        .apply_in_place(&n.moves[i])
                        .expect("legal chance outcome");
                    if child == NONE {
                        let (id, value) = self.add_scored(&mut state);
                        self.nodes[node as usize].children[i] = id;
                        break value;
                    }
                    node = child;
                }
                Kind::Decision(p) => {
                    if self.nodes[node as usize].children.is_empty() {
                        break self.expand(node, p, &state, rng);
                    }
                    let i = self.select(node, p);
                    let n = &self.nodes[node as usize];
                    state.apply_in_place(&n.moves[i]).expect("legal move");
                    node = n.children[i];
                }
            }
            path.push(node);
        };
        for &id in path.iter() {
            self.nodes[id as usize].visits += 1;
            let base = id as usize * self.players;
            for (k, r) in value.iter().enumerate() {
                self.values[base + k] += r;
            }
        }
    }
}

/// MCTS guided by the game's built-in heuristic (`games/<id>/bot.json`). A game without a
/// heuristic is searched exactly like [`MctsBot`] with the same number of simulations.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GuidedBot {
    /// Leaf expansions per move.
    pub iterations: u32,
    /// `None` = the constant of `bot.json`.
    pub exploration: Option<f64>,
    pub seed: u64,
}

impl GuidedBot {
    pub fn new(iterations: u32, seed: u64) -> GuidedBot {
        GuidedBot {
            iterations,
            exploration: None,
            seed,
        }
    }

    /// Searches `state` (not terminal, not a chance node) with the built-in heuristic.
    pub fn search(&self, state: &State) -> SearchResult {
        match Heuristic::builtin(state.game()) {
            Some(h) => self.search_with(&h, state),
            None => self.plain().search(state),
        }
    }

    /// Search with a given heuristic instead of the built-in one.
    pub fn search_with(&self, heuristic: &Heuristic, state: &State) -> SearchResult {
        self.run(heuristic, state, &mut |_| true)
    }

    /// Like [`MctsBot::search_timed`]: not deterministic, native only.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn search_timed(
        &self,
        heuristic: &Heuristic,
        state: &State,
        budget: std::time::Duration,
    ) -> SearchResult {
        let start = std::time::Instant::now();
        self.run(heuristic, state, &mut |i| {
            i % 8 != 0 || start.elapsed() < budget
        })
    }

    fn plain(&self) -> MctsBot {
        let mut config = MctsConfig::new(self.iterations, self.seed);
        config.exploration = self.exploration.unwrap_or(config.exploration);
        MctsBot::new(config)
    }

    fn run(
        &self,
        heuristic: &Heuristic,
        state: &State,
        keep_going: &mut dyn FnMut(u32) -> bool,
    ) -> SearchResult {
        assert!(!state.is_terminal(), "search on a terminal state");
        assert!(!state.is_chance_node(), "search on a chance node");
        let player = state.current_player().expect("not terminal");
        let legal = state.legal_moves();
        if legal.len() == 1 {
            return SearchResult {
                best: legal[0],
                player,
                iterations: 0,
                moves: Vec::new(),
            };
        }
        let mut rng = decision_rng(self.seed, STREAM_MCTS, state);
        let mut tree = Tree {
            heuristic,
            players: state.players() as usize,
            exploration: self.exploration.unwrap_or(heuristic.exploration),
            nodes: Vec::new(),
            values: Vec::new(),
        };
        tree.add_scored(&mut state.clone());
        let mut path = Vec::new();
        let mut done = 0;
        // The first iteration creates the root moves, so it always runs.
        while done < self.iterations.max(1) && (done == 0 || keep_going(done)) {
            tree.iterate(state, &mut rng, &mut path);
            done += 1;
            if done == 1 && tree.wins_now(player) {
                break;
            }
        }
        let root = &tree.nodes[0];
        let mut order: Vec<(u32, f64, usize)> = root
            .children
            .iter()
            .enumerate()
            .map(|(i, &ch)| (tree.nodes[ch as usize].visits, tree.mean(ch, player), i))
            .collect();
        // Most visits, then higher mean, then earlier in the (seeded) expansion order.
        order.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.total_cmp(&a.1)).then(a.2.cmp(&b.2)));
        SearchResult {
            best: root.moves[order[0].2],
            player,
            iterations: done,
            moves: order
                .into_iter()
                .map(|(visits, value, i)| MoveStat {
                    mv: root.moves[i],
                    visits,
                    value: detmath::round_to(value, 6),
                })
                .collect(),
        }
    }
}

impl Bot for GuidedBot {
    fn choose(&mut self, state: &State) -> Move {
        assert!(!state.is_terminal(), "choose() on a terminal state");
        if state.is_chance_node() {
            return state.sample_chance().expect("chance node");
        }
        self.search(state).best
    }
}
