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
    (
        "nine-mens-morris",
        include_str!("../../../games/nine-mens-morris/spec.json"),
    ),
    ("reversi", include_str!("../../../games/reversi/spec.json")),
    (
        "draughts",
        include_str!("../../../games/draughts/spec.json"),
    ),
    ("co-ganh", include_str!("../../../games/co-ganh/spec.json")),
    ("oware", include_str!("../../../games/oware/spec.json")),
    (
        "breakthrough",
        include_str!("../../../games/breakthrough/spec.json"),
    ),
    (
        "fox-and-hounds",
        include_str!("../../../games/fox-and-hounds/spec.json"),
    ),
    (
        "alquerque",
        include_str!("../../../games/alquerque/spec.json"),
    ),
    (
        "fanorona",
        include_str!("../../../games/fanorona/spec.json"),
    ),
    (
        "fox-and-geese",
        include_str!("../../../games/fox-and-geese/spec.json"),
    ),
    (
        "bagh-chal",
        include_str!("../../../games/bagh-chal/spec.json"),
    ),
    ("tafl", include_str!("../../../games/tafl/spec.json")),
    ("chess", include_str!("../../../games/chess/spec.json")),
    ("xiangqi", include_str!("../../../games/xiangqi/spec.json")),
    (
        "shatranj",
        include_str!("../../../games/shatranj/spec.json"),
    ),
    ("makruk", include_str!("../../../games/makruk/spec.json")),
    ("nim", include_str!("../../../games/nim/spec.json")),
    ("congkak", include_str!("../../../games/congkak/spec.json")),
    (
        "snakes-and-ladders",
        include_str!("../../../games/snakes-and-ladders/spec.json"),
    ),
    (
        "royal-game-of-ur",
        include_str!("../../../games/royal-game-of-ur/spec.json"),
    ),
    (
        "game-of-the-goose",
        include_str!("../../../games/game-of-the-goose/spec.json"),
    ),
];

/// Spec JSON of the built-in game `id`.
pub fn builtin_spec(id: &str) -> Option<&'static str> {
    BUILTIN.iter().find(|(i, _)| *i == id).map(|(_, s)| *s)
}
