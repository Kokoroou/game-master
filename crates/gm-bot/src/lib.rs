//! Game Master bots for any game compiled from a Rule Spec.
//!
//! - [`RandomBot`] (level 0): uniform among legal moves.
//! - [`MctsBot`] (level 2): UCT with explicit chance nodes and one value per seat (max^n),
//!   so it works for 1–N players and dice games without game-specific code.
//! - [`GuidedBot`]: the same tree search without rollouts, for games with a position evaluation in
//!   `games/<id>/bot.json` ([`heuristic`]).
//! - [`TheoryBot`]: perfect play in games with a `games/<id>/theory.json` ([`theory`]).
//! - [`GreedyBot`] and [`AlphaBetaBot`]: one ply, and minimax with pruning (two players, no
//!   chance), on the same heuristics. No level uses them by default.
//! - [`ExpectiminimaxBot`]: minimax with chance nodes averaged by their weights (two players).
//! - [`RetroBot`]: exact play by retrograde analysis when the rest of the game is small enough.
//! - [`Level`]: difficulty presets mapped to a number of iterations.
//! - [`sim`]: batch games between bots (parallel with rayon on native), [`stats`]: Wilson
//!   intervals and Elo, [`report`]: balance report v0 (JSON + Markdown), [`ratings`]: Elo and
//!   OpenSkill ([`openskill`]) scales of the bots of each game, [`timing`]: move time histograms.
//!
//! Determinism: a bot's choice is a pure function of its configuration and the state (its RNG is
//! re-derived from `seed` and the position on each call, ChaCha8 on a private stream). The search
//! uses integer rewards and IEEE `+ - * / sqrt` only (the logarithm is [`detmath::ln`], built from
//! those), so native and wasm32 pick the same move.
//!
//! ```
//! use gm_bot::{Bot, Level};
//! use gm_core::{Game, Variant, new_game};
//! let spec = include_str!("../../../games/mnk/spec.json");
//! let game = Game::from_json(spec, &Variant::preset("tictactoe")).unwrap();
//! let mut s = new_game(&game, 1, 2).unwrap();
//! let mut bots = [Level::Easy.bot(7), Level::Random.bot(8)];
//! while !s.is_terminal() {
//!     let mv = if s.is_chance_node() {
//!         s.sample_chance().unwrap()
//!     } else {
//!         bots[s.current_player().unwrap() as usize].choose(&s)
//!     };
//!     s = s.apply(&mv).unwrap();
//! }
//! ```

pub mod alphabeta;
pub mod detmath;
pub mod expectiminimax;
pub mod greedy;
pub mod guided;
pub mod heuristic;
mod heuristic_games;
pub mod mcts;
pub mod openskill;
pub mod random;
pub mod ratings;
pub mod report;
mod results_key;
pub mod retro;
pub mod rng;
pub mod sim;
pub mod stats;
pub mod theory;
pub mod timing;

use gm_core::{Game, Move, State};
use serde::{Deserialize, Serialize};

pub use alphabeta::AlphaBetaBot;
pub use expectiminimax::ExpectiminimaxBot;
pub use greedy::GreedyBot;
pub use guided::GuidedBot;
pub use heuristic::{BotFile, Heuristic};
pub use mcts::{MctsBot, MctsConfig, MoveStat, SearchResult};
pub use random::RandomBot;
pub use report::{BalanceReport, ReportConfig, balance_report};
pub use retro::RetroBot;
pub use sim::{BotSpec, GameSummary, PlayedGame, SeriesConfig, play_game, run_series};
pub use theory::TheoryBot;

/// A player strategy.
pub trait Bot: Send {
    /// Picks a legal move for the player to move in `state`.
    ///
    /// `state` must not be terminal (panics otherwise). At a chance node the bot does not decide:
    /// it returns the outcome dictated by the game seed (`State::sample_chance`).
    fn choose(&mut self, state: &State) -> Move;
}

/// Difficulty presets. `Random` is level 0; the others are MCTS with more iterations.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Level {
    Random,
    Easy,
    Medium,
    Hard,
}

impl Level {
    pub const ALL: [Level; 4] = [Level::Random, Level::Easy, Level::Medium, Level::Hard];

    /// MCTS iterations (simulations) per move; 0 for `Random`.
    pub fn iterations(self) -> u32 {
        match self {
            Level::Random => 0,
            Level::Easy => 100,
            Level::Medium => 1_000,
            Level::Hard => 5_000,
        }
    }

    /// The plain MCTS configuration of this level, whatever the game (reports use it so that
    /// games stay comparable). See [`Level::spec_for`].
    pub fn spec(self) -> BotSpec {
        match self {
            Level::Random => BotSpec::Random,
            _ => BotSpec::Mcts {
                iterations: self.iterations(),
                exploration: MctsConfig::DEFAULT_EXPLORATION,
            },
        }
    }

    /// The bot of this level for `game`: at `Hard`, exact play when the game has a
    /// `theory.json` ([`theory`]); otherwise heuristic search when the game has a `bot.json` that fits
    /// its rules, plain MCTS otherwise.
    pub fn spec_for(self, game: &Game) -> BotSpec {
        match self {
            Level::Random => BotSpec::Random,
            Level::Hard if theory::Theory::builtin(game).is_some() => BotSpec::Theory,
            _ if Heuristic::builtin(game).is_some() => BotSpec::Guided {
                iterations: self.iterations(),
                exploration: None,
            },
            _ => self.spec(),
        }
    }

    /// Builds the plain bot of this level with `seed`.
    pub fn bot(self, seed: u64) -> Box<dyn Bot> {
        self.spec().build(seed)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Level::Random => "random",
            Level::Easy => "easy",
            Level::Medium => "medium",
            Level::Hard => "hard",
        }
    }

    pub fn parse(s: &str) -> Option<Level> {
        Level::ALL.into_iter().find(|l| l.as_str() == s)
    }
}

impl std::fmt::Display for Level {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}
