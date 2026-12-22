//! Rule specs compiled into the binaries (shared by `gm-cli`, `gm-mcp`).

/// `(game id, spec JSON)` of every built-in game.
pub const BUILTIN: &[(&str, &str)] = &[
    ("mnk", include_str!("../../../games/mnk/spec.json")),
    ("ludo", include_str!("../../../games/ludo/spec.json")),
    ("harvest", include_str!("../../../games/harvest/spec.json")),
    ("kalah", include_str!("../../../games/kalah/spec.json")),
    (
        "o-an-quan",
        include_str!("../../../games/o-an-quan/spec.json"),
    ),
    (
        "dots-and-boxes",
        include_str!("../../../games/dots-and-boxes/spec.json"),
    ),
];

/// Spec JSON of the built-in game `id`.
pub fn builtin_spec(id: &str) -> Option<&'static str> {
    BUILTIN.iter().find(|(i, _)| *i == id).map(|(_, s)| *s)
}
