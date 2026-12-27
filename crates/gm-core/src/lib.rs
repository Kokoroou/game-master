//! Game Master engine core.
//!
//! Games are data: a [`RuleSpec`] (JSON) is resolved with a [`Variant`], compiled into a
//! [`Game`] and interpreted by [`State`]. Rule logic is integer-only and deterministic: the only
//! randomness is the seeded ChaCha8 chance stream of each game.
//!
//! ```
//! use gm_core::{Game, Variant, new_game, legal_moves, apply, is_terminal};
//! let spec = include_str!("../../../games/mnk/spec.json");
//! let game = Game::from_json(spec, &Variant::preset("tictactoe")).unwrap();
//! let mut s = new_game(&game, 42, 2).unwrap();
//! while !is_terminal(&s) {
//!     let mv = legal_moves(&s)[0];
//!     s = apply(&s, &mv).unwrap();
//! }
//! assert_eq!(gm_core::returns(&s), vec![1, -1]);
//! ```

pub mod builtin;
mod builtin_games;
pub mod diff;
pub mod error;
pub mod game;
pub mod lineage;
pub mod moves;
pub mod notation;
pub mod playout;
pub mod record;
pub mod reftest;
pub mod schema;
pub mod spec;
pub mod state;
pub mod variant;

pub use error::{ReplayError, RuleError, SpecError};
pub use game::{Game, SeatExpr};
pub use moves::{Args, Move, Name};
pub use record::{GameRecord, GameResult, replay};
pub use spec::RuleSpec;
pub use state::{Outcome, PieceView, State, StateSnapshot};
pub use variant::{Variant, canonical_json, json_hash, spec_hash};

/// Starts a game of `game` with `players` seats; `seed` drives all chance events.
pub fn new_game(game: &Game, seed: u64, players: u8) -> Result<State, RuleError> {
    State::new(game, seed, players)
}

/// Legal moves in `state` (chance outcomes at a chance node, empty when terminal).
pub fn legal_moves(state: &State) -> Vec<Move> {
    state.legal_moves()
}

/// Applies `mv` to `state`, returning the next state.
pub fn apply(state: &State, mv: &Move) -> Result<State, RuleError> {
    state.apply(mv)
}

pub fn is_terminal(state: &State) -> bool {
    state.is_terminal()
}

/// Integer return per seat (zeros until the game ends).
pub fn returns(state: &State) -> Vec<i64> {
    state.returns()
}
