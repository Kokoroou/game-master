//! `apply_traced`: the frames are for presentation only and never change the result of a move.

use gm_core::{Game, Variant, new_game};

const O_AN_QUAN: &str = include_str!("../../../games/o-an-quan/spec.json");

#[test]
fn a_sowing_move_is_traced_seed_by_seed() {
    let game = Game::from_json(O_AN_QUAN, &Variant::default()).unwrap();
    let mut state = new_game(&game, 1, 2).unwrap();
    while !state.is_terminal() {
        let mv = state.legal_moves()[0];
        let (next, frames) = state.apply_traced(&mv).unwrap();
        assert_eq!(next, state.apply(&mv).unwrap());
        // At least the pick-up and one seed.
        assert!(frames.len() >= 2);
        state = next;
    }
}
