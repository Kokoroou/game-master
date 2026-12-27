//! Rule specs compiled into the binaries (shared by `gm-cli`, `gm-mcp`).

pub use crate::builtin_games::BUILTIN;

/// Spec JSON of the built-in game `id`.
pub fn builtin_spec(id: &str) -> Option<&'static str> {
    BUILTIN.iter().find(|(i, _)| *i == id).map(|(_, s)| *s)
}
