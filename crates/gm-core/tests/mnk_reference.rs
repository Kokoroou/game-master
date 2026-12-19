//! Hand-written reference tests for the m,n,k spec.

mod common;

use common::*;
use gm_core::{Outcome, RuleError, State};

#[test]
fn tictactoe_row_win() {
    let g = mnk(3, 3, 3);
    // X: (0,0) (0,1) (0,2); O: (1,0) (1,1)
    let s = play_rc(&g, &[(0, 0), (1, 0), (0, 1), (1, 1), (0, 2)]);
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    assert_eq!(s.returns(), vec![1, -1]);
    assert!(s.legal_moves().is_empty());
    assert_eq!(s.current_player(), None);
}

#[test]
fn tictactoe_column_win_for_second_player() {
    let g = mnk(3, 3, 3);
    let s = play_rc(&g, &[(0, 0), (0, 2), (1, 0), (1, 2), (2, 1), (2, 2)]);
    assert_eq!(s.outcome(), Some(Outcome::Winner(1)));
    assert_eq!(s.returns(), vec![-1, 1]);
}

#[test]
fn tictactoe_main_diagonal_win() {
    let g = mnk(3, 3, 3);
    let s = play_rc(&g, &[(0, 0), (0, 1), (1, 1), (0, 2), (2, 2)]);
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn tictactoe_anti_diagonal_win() {
    let g = mnk(3, 3, 3);
    let s = play_rc(&g, &[(0, 2), (0, 0), (1, 1), (0, 1), (2, 0)]);
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn tictactoe_full_board_draw() {
    let g = mnk(3, 3, 3);
    // X O X / X O O / O X X
    let s = play_rc(
        &g,
        &[
            (0, 0),
            (0, 1),
            (0, 2),
            (1, 1),
            (1, 0),
            (1, 2),
            (2, 1),
            (2, 0),
            (2, 2),
        ],
    );
    assert_eq!(s.outcome(), Some(Outcome::Draw));
    assert_eq!(s.returns(), vec![0, 0]);
    assert!(s.legal_moves().is_empty());
}

#[test]
fn not_terminal_before_k() {
    let g = mnk(15, 15, 5);
    let s = play_rc(
        &g,
        &[(7, 3), (0, 0), (7, 4), (0, 1), (7, 5), (0, 2), (7, 6)],
    );
    assert!(!s.is_terminal());
    assert_eq!(s.current_player(), Some(1));
    assert_eq!(s.returns(), vec![0, 0]);
    assert_eq!(s.legal_moves().len(), 225 - 7);
}

#[test]
fn five_in_a_row_at_board_edges() {
    let g = mnk(15, 15, 5);
    // Top edge, right end: X on (0,10)..(0,14).
    let mut moves = Vec::new();
    for i in 0..5 {
        moves.push((0, 10 + i));
        if i < 4 {
            moves.push((5, i));
        }
    }
    assert_eq!(play_rc(&g, &moves).outcome(), Some(Outcome::Winner(0)));

    // Left edge column, bottom: X on (10,0)..(14,0).
    let mut moves = Vec::new();
    for i in 0..5 {
        moves.push((10 + i, 0));
        if i < 4 {
            moves.push((5, 5 + i));
        }
    }
    assert_eq!(play_rc(&g, &moves).outcome(), Some(Outcome::Winner(0)));

    // Anti-diagonal touching the corner (14,0): (10,4) (11,3) (12,2) (13,1) (14,0).
    let mut moves = Vec::new();
    for i in 0..5 {
        moves.push((10 + i, 4 - i));
        if i < 4 {
            moves.push((0, 5 + i));
        }
    }
    assert_eq!(play_rc(&g, &moves).outcome(), Some(Outcome::Winner(0)));

    // Main diagonal ending at the corner (14,14), completed in the middle of the run.
    let moves = [
        (10, 10),
        (0, 0),
        (11, 11),
        (0, 1),
        (13, 13),
        (0, 2),
        (14, 14),
        (0, 3),
        (12, 12),
    ];
    assert_eq!(play_rc(&g, &moves).outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn line_does_not_wrap_around_rows() {
    let g = mnk(5, 5, 3);
    // X at (0,3) (0,4) (1,0): consecutive indices 3,4,5 but not a line.
    let s = play_rc(&g, &[(0, 3), (4, 4), (0, 4), (4, 3), (1, 0)]);
    assert!(!s.is_terminal());
}

#[test]
fn overline_wins_in_freestyle() {
    let g = mnk(15, 15, 5);
    // X builds 0..=3 and 5..=6 on row 7, then fills (7,4) making six in a row.
    let s = play_rc(
        &g,
        &[
            (7, 0),
            (0, 0),
            (7, 1),
            (0, 2),
            (7, 2),
            (0, 4),
            (7, 3),
            (0, 6),
            (7, 5),
            (0, 8),
            (7, 6),
            (0, 10),
            (7, 4),
        ],
    );
    // (7,3)+(7,5)... the run is (7,0)..(7,6): seven stones, an overline.
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn occupied_cell_is_rejected() {
    let g = mnk(3, 3, 3);
    let s = play_rc(&g, &[(1, 1)]);
    let err = s.apply(&place(4)).unwrap_err();
    assert!(matches!(err, RuleError::Illegal(_)), "{err}");
    assert!(!s.legal_moves().contains(&place(4)));
}

#[test]
fn malformed_moves_are_rejected() {
    let g = mnk(3, 3, 3);
    let s = State::new(&g, 0, 2).unwrap();
    assert!(matches!(s.apply(&place(9)), Err(RuleError::BadArgs { .. })));
    assert!(matches!(
        s.apply(&place(-1)),
        Err(RuleError::BadArgs { .. })
    ));
    let unknown = gm_core::Move::new("jump", &[("cell", 0)]).unwrap();
    assert!(matches!(
        s.apply(&unknown),
        Err(RuleError::UnknownAction(_))
    ));
    let wrong_arg = gm_core::Move::new("place", &[("square", 0)]).unwrap();
    assert!(matches!(
        s.apply(&wrong_arg),
        Err(RuleError::BadArgs { .. })
    ));
    let extra = gm_core::Move::new("place", &[("cell", 0), ("x", 1)]).unwrap();
    assert!(matches!(s.apply(&extra), Err(RuleError::BadArgs { .. })));
}

#[test]
fn moves_after_game_over_are_rejected() {
    let g = mnk(3, 3, 3);
    let s = play_rc(&g, &[(0, 0), (1, 0), (0, 1), (1, 1), (0, 2)]);
    assert_eq!(s.apply(&place(8)).unwrap_err(), RuleError::GameOver);
}

#[test]
fn wrong_player_count_is_rejected() {
    let g = mnk(3, 3, 3);
    assert!(matches!(
        State::new(&g, 0, 3),
        Err(RuleError::BadPlayerCount { .. })
    ));
    assert!(matches!(
        State::new(&g, 0, 1),
        Err(RuleError::BadPlayerCount { .. })
    ));
}

#[test]
fn k_larger_than_board_ends_in_draw() {
    let g = mnk(3, 3, 4);
    let s = play_rc(
        &g,
        &[
            (0, 0),
            (1, 0),
            (0, 1),
            (1, 1),
            (0, 2),
            (1, 2),
            (2, 0),
            (2, 1),
            (2, 2),
        ],
    );
    assert_eq!(s.outcome(), Some(Outcome::Draw));
}

#[test]
fn k_one_first_move_wins() {
    let g = mnk(4, 4, 1);
    let s = play_rc(&g, &[(2, 3)]);
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn rectangular_board_cell_index_is_row_major() {
    let g = mnk(3, 5, 3);
    assert_eq!(g.grid_size(), (3, 5));
    // X on column 4 rows 0..2 => cells 4, 9, 14.
    let s = play_rc(&g, &[(0, 4), (0, 0), (1, 4), (0, 1), (2, 4)]);
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    assert_eq!(s.cell_owner(14), Some(0));
    assert_eq!(s.last_cell(), Some(14));
}
