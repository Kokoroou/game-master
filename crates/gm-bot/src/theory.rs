//! Exact play from a game's mathematical theory, declared as data: `games/<id>/theory.json`.
//!
//! The only theory so far is Nim (Bouton): take from one of several heaps, any positive amount,
//! normal or misère. The file names the heaps and the misère flag as [`IntExpr`]s; no code is
//! specific to a game. Before using the formula the bot checks that the legal moves of the
//! position really are Nim moves, and falls back to plain MCTS otherwise. See
//! `docs/adr/0017-bot-theory.md`.

use gm_core::spec::IntExpr;
use gm_core::{Game, Move, SeatExpr, SpecError, State};
use serde::{Deserialize, Serialize};

use crate::mcts::{MctsBot, MctsConfig, REWARD_SCALE, reward};
use crate::rng::{STREAM_THEORY, decision_rng, uniform_index};
use crate::{Bot, Level};

/// Version of the `theory.json` format.
pub const THEORY_VERSION: &str = "0";

/// `(game id, theory.json)` of every built-in game that is solved by a theory.
pub const BUILTIN_THEORIES: &[(&str, &str)] =
    &[("nim", include_str!("../../../games/nim/theory.json"))];

/// Which theorem solves the game.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TheoryKind {
    Nim,
}

/// Contents of `games/<id>/theory.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TheoryFile {
    pub theory_version: String,
    /// Id of the game the file belongs to.
    pub game: String,
    pub kind: TheoryKind,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// Size of each heap.
    pub heaps: Vec<IntExpr>,
    /// Not 0: whoever takes the last object loses.
    pub misere: IntExpr,
}

/// A [`TheoryFile`] compiled for one game and its parameters.
pub struct Theory {
    heaps: Vec<SeatExpr>,
    misere: SeatExpr,
}

impl Theory {
    pub fn new(file: &TheoryFile, game: &Game) -> Result<Theory, SpecError> {
        if file.theory_version != THEORY_VERSION {
            return Err(SpecError::new(format!(
                "theory.json of `{}`: unsupported theory_version `{}`",
                file.game, file.theory_version
            )));
        }
        Ok(Theory {
            heaps: file
                .heaps
                .iter()
                .map(|e| game.compile_seat_expr(e))
                .collect::<Result<_, _>>()?,
            misere: game.compile_seat_expr(&file.misere)?,
        })
    }

    /// The built-in theory of `game`, by game id. `None` when there is none or when it does not
    /// compile against these rules.
    pub fn builtin(game: &Game) -> Option<Theory> {
        let (_, json) = BUILTIN_THEORIES.iter().find(|(id, _)| *id == game.id())?;
        let file: TheoryFile = serde_json::from_str(json).ok()?;
        Theory::new(&file, game).ok()
    }

    fn heaps(&self, state: &mut State) -> Option<Vec<i64>> {
        self.heaps
            .iter()
            .map(|e| state.eval_seat(e, 0).ok().filter(|h| *h >= 0))
            .collect()
    }

    /// The winning moves of the player to move; when there is none, the moves that remove the
    /// fewest objects (the longest game, so the most chances for the opponent to slip).
    /// `None` when the position does not follow Nim rules.
    pub fn best_moves(&self, state: &State) -> Option<Vec<Move>> {
        let player = state.current_player()?;
        let mut now = state.clone();
        let heaps = self.heaps(&mut now)?;
        let misere = now.eval_seat(&self.misere, 0).ok()? != 0;
        let legal = state.legal_moves();
        // Nim has exactly one move per (heap, amount) pair.
        if legal.len() as i64 != heaps.iter().try_fold(0i64, |s, h| s.checked_add(*h))? {
            return None;
        }
        let mut seen = std::collections::BTreeSet::new();
        let (mut winning, mut longest, mut most_left) = (Vec::new(), Vec::new(), 0);
        for mv in legal {
            let mut next = state.clone();
            next.apply_in_place(&mv).ok()?;
            let after = self.heaps(&mut next)?;
            let mut changed = heaps.iter().zip(&after).filter(|(a, b)| a != b);
            let (before, left) = changed.next()?;
            if changed.next().is_some() || left > before || !seen.insert(after.clone()) {
                return None;
            }
            let wins = if next.is_terminal() {
                reward(&next)[player as usize] == REWARD_SCALE
            } else {
                next.current_player() != Some(player) && is_lost(&after, misere)
            };
            if wins {
                winning.push(mv);
            }
            let total: i64 = after.iter().sum();
            if total > most_left {
                most_left = total;
                longest.clear();
            }
            if total == most_left {
                longest.push(mv);
            }
        }
        Some(if winning.is_empty() { longest } else { winning })
    }
}

/// Whether the player to move loses against perfect play (Bouton).
fn is_lost(heaps: &[i64], misere: bool) -> bool {
    if misere && heaps.iter().all(|h| *h <= 1) {
        heaps.iter().filter(|h| **h == 1).count() % 2 == 1
    } else {
        heaps.iter().fold(0, |x, h| x ^ h) == 0
    }
}

/// Perfect player of the games that have a `theory.json`. Elsewhere it is plain MCTS with the
/// simulations of [`Level::Hard`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TheoryBot {
    pub seed: u64,
}

impl TheoryBot {
    pub fn new(seed: u64) -> TheoryBot {
        TheoryBot { seed }
    }
}

impl Bot for TheoryBot {
    fn choose(&mut self, state: &State) -> Move {
        assert!(!state.is_terminal(), "choose() on a terminal state");
        if state.is_chance_node() {
            return state.sample_chance().expect("chance node");
        }
        match Theory::builtin(state.game()).and_then(|t| t.best_moves(state)) {
            Some(moves) if !moves.is_empty() => {
                let mut rng = decision_rng(self.seed, STREAM_THEORY, state);
                moves[uniform_index(&mut rng, moves.len())]
            }
            _ => MctsBot::new(MctsConfig::new(Level::Hard.iterations(), self.seed)).choose(state),
        }
    }
}
