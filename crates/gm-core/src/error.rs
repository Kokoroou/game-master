//! Error types.

use thiserror::Error;

/// The spec (or variant) is invalid.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
#[error("invalid rule spec: {message}")]
pub struct SpecError {
    pub message: String,
}

impl SpecError {
    pub fn new(message: impl Into<String>) -> SpecError {
        SpecError {
            message: message.into(),
        }
    }

    pub fn context(self, ctx: &str) -> SpecError {
        SpecError::new(format!("{ctx}: {}", self.message))
    }
}

/// A move or game setup was rejected by the rules.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum RuleError {
    #[error("the game is over")]
    GameOver,
    #[error("unsupported number of players {players} (allowed {min}..={max})")]
    BadPlayerCount { players: u8, min: u8, max: u8 },
    #[error("action `{0}` is not available now")]
    UnknownAction(String),
    #[error("bad arguments for `{action}`: {reason}")]
    BadArgs { action: String, reason: String },
    #[error("illegal move: {0}")]
    Illegal(String),
    #[error("rule evaluation failed: {0}")]
    Eval(String),
    #[error("state does not match this game: {0}")]
    BadState(String),
}

/// A recorded game could not be replayed or its result differs.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ReplayError {
    #[error("spec hash mismatch: record has {record}, game has {game}")]
    SpecHash { record: String, game: String },
    #[error("move {index} rejected: {error}")]
    Move { index: usize, error: RuleError },
    #[error("game not finished after {0} moves")]
    NotTerminal(usize),
    #[error("setup failed: {0}")]
    Setup(RuleError),
    #[error("result mismatch: record has {record}, replay gives {replay}")]
    Result { record: String, replay: String },
}
