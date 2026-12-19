//! Game records and replay.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::error::ReplayError;
use crate::game::Game;
use crate::moves::Move;
use crate::state::{Outcome, State};

/// Final result of a game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameResult {
    /// Winning seat, `null` for a draw.
    pub winner: Option<u8>,
    /// Integer return per seat.
    pub returns: Vec<i64>,
}

impl GameResult {
    /// Result of a terminal state (`None` if not terminal).
    pub fn of(state: &State) -> Option<GameResult> {
        let outcome = state.outcome()?;
        Some(GameResult {
            winner: match outcome {
                Outcome::Winner(w) => Some(w),
                Outcome::Draw => None,
            },
            returns: state.returns(),
        })
    }
}

/// A complete game: enough to replay it and verify the result. Chance outcomes appear in
/// `moves` as `{"action": "chance", "args": {"outcome": i}}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameRecord {
    /// Content hash of the resolved spec.
    pub spec_hash: String,
    pub seed: u64,
    pub players: u8,
    pub moves: Vec<Move>,
    pub result: GameResult,
    /// Optional hint: spec id, used by tools to find the spec.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub game: Option<String>,
    /// Optional hint: bound parameter values, used by tools to rebuild the variant.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, i64>,
}

impl GameRecord {
    /// Builds a record from a finished game.
    pub fn new(final_state: &State, moves: Vec<Move>) -> Option<GameRecord> {
        let game = final_state.game();
        Some(GameRecord {
            spec_hash: game.spec_hash().to_string(),
            seed: final_state.seed(),
            players: final_state.players(),
            moves,
            result: GameResult::of(final_state)?,
            game: Some(game.id().to_string()),
            params: game.params().clone(),
        })
    }
}

/// Replays `record` on `game` and checks that it ends with the recorded result.
pub fn replay(game: &Game, record: &GameRecord) -> Result<State, ReplayError> {
    if record.spec_hash != game.spec_hash() {
        return Err(ReplayError::SpecHash {
            record: record.spec_hash.clone(),
            game: game.spec_hash().to_string(),
        });
    }
    let mut state = State::new(game, record.seed, record.players).map_err(ReplayError::Setup)?;
    for (index, mv) in record.moves.iter().enumerate() {
        state
            .apply_in_place(mv)
            .map_err(|error| ReplayError::Move { index, error })?;
    }
    let result = GameResult::of(&state).ok_or(ReplayError::NotTerminal(record.moves.len()))?;
    if result != record.result {
        return Err(ReplayError::Result {
            record: serde_json::to_string(&record.result).unwrap_or_default(),
            replay: serde_json::to_string(&result).unwrap_or_default(),
        });
    }
    Ok(state)
}
