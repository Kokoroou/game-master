#![allow(dead_code)]

use gm_core::{Game, Move, State, Variant};

pub const MNK: &str = include_str!("../../../../games/mnk/spec.json");
pub const DICE_RACE: &str = include_str!("../fixtures/dice_race.json");
pub const LUDO: &str = include_str!("../../../../games/ludo/spec.json");

pub fn ludo(variant: &Variant) -> Game {
    Game::from_json(LUDO, variant).expect("valid ludo variant")
}

pub fn mnk(m: i64, n: i64, k: i64) -> Game {
    Game::from_json(
        MNK,
        &Variant::default()
            .with_param("m", m)
            .with_param("n", n)
            .with_param("k", k),
    )
    .expect("valid mnk variant")
}

pub fn place(cell: i64) -> Move {
    Move::new("place", &[("cell", cell)]).unwrap()
}

/// Plays `cells` (row, col) alternately from the start; panics on an illegal move.
pub fn play_rc(game: &Game, moves: &[(i64, i64)]) -> State {
    let cols = game.grid_size().1 as i64;
    let mut s = State::new(game, 0, 2).unwrap();
    for (r, c) in moves {
        s = s.apply(&place(r * cols + c)).unwrap();
    }
    s
}
