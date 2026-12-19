//! Game Master bots for any game compiled from a Rule Spec.
//!
//! - [`RandomBot`] (level 0): uniform among legal moves.
//! - [`MctsBot`] (level 2): UCT with explicit chance nodes and one value per seat (max^n),
//!   so it works for 1–N players and dice games without game-specific code.
//! - [`Level`]: difficulty presets mapped to a number of MCTS iterations.
//! - [`sim`]: batch games between bots (parallel with rayon on native), [`stats`]: Wilson
//!   intervals and Elo, [`report`]: balance report v0 (JSON + Markdown).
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

pub mod detmath;
pub mod mcts;
pub mod random;
pub mod report;
pub mod rng;
pub mod sim;
pub mod stats;

use gm_core::{Move, State};
use serde::{Deserialize, Serialize};

pub use mcts::{MctsBot, MctsConfig, MoveStat, SearchResult};
pub use random::RandomBot;
pub use report::{BalanceReport, ReportConfig, balance_report};
pub use sim::{BotSpec, GameSummary, PlayedGame, SeriesConfig, play_game, run_series};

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

    /// The bot configuration of this level.
    pub fn spec(self) -> BotSpec {
        match self {
            Level::Random => BotSpec::Random,
            _ => BotSpec::Mcts {
                iterations: self.iterations(),
                exploration: MctsConfig::DEFAULT_EXPLORATION,
            },
        }
    }

    /// Builds the bot of this level with `seed`.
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
