//! Hand-written reference situations for Cờ cá ngựa (`games/ludo/spec.json`).
//!
//! Board numbering: ring cells `0..52`, seat `s` enters the ring at cell `13 * s`; its home
//! column is cells `52 + 6 * s ..= 57 + 6 * s`. A horse's progress is the index along its
//! own path: `0..=50` on the ring, `51..=56` in the home column, `56` is the goal.

mod common;

use common::*;
use gm_core::{Game, Move, Outcome, State, Variant};

const GOAL: i32 = 56;

fn roll() -> Move {
    Move::new("roll", &[]).unwrap()
}
fn pass() -> Move {
    Move::new("pass", &[]).unwrap()
}
fn face(v: i64) -> Move {
    Move::new("chance", &[("outcome", v - 1)]).unwrap()
}
fn enter(i: i64) -> Move {
    Move::new("enter", &[("piece", i)]).unwrap()
}
fn mv(i: i64) -> Move {
    Move::new("move", &[("piece", i)]).unwrap()
}

/// Progress of `seat`'s path that lands on ring cell `cell`.
fn ring_progress(seat: u8, cell: i32) -> i32 {
    (cell - 13 * seat as i32).rem_euclid(52)
}

/// A position with `current` to move in phase `phase` (`start` to roll, `move` with `roll`
/// already rolled) and the given horses `(owner, index, progress)`; others stay in reserve.
fn position(
    game: &Game,
    players: u8,
    current: u8,
    phase: &str,
    roll: i64,
    horses: &[(u8, u32, i32)],
) -> State {
    let mut snap = State::new(game, 0, players).unwrap().snapshot();
    snap.current_player = Some(current);
    snap.phase = phase.to_string();
    snap.vars.global.insert("roll".into(), roll);
    for &(owner, index, progress) in horses {
        let p = snap
            .pieces
            .iter_mut()
            .find(|p| p.owner == owner && p.index == index)
            .expect("horse exists");
        p.progress = progress;
    }
    State::restore(game, &snap).unwrap()
}

fn progress(s: &State, owner: u8, index: u32) -> i32 {
    s.piece_progress("horse", owner, index).unwrap()
}

fn base() -> Game {
    ludo(&Variant::default())
}

#[test]
fn turn_starts_with_an_explicit_roll() {
    let g = base();
    let s = State::new(&g, 3, 4).unwrap();
    assert_eq!(s.legal_moves(), vec![roll()]);
    let s = s.apply(&roll()).unwrap();
    assert!(s.is_chance_node());
    assert_eq!(s.chance_outcomes().len(), 6);
    let s = s.apply(&face(4)).unwrap();
    assert_eq!(s.snapshot().vars.global["roll"], 4);
    assert_eq!(s.snapshot().phase, "move");
}

#[test]
fn six_enters_a_horse_and_grants_another_roll() {
    let g = base();
    let s = State::new(&g, 0, 2).unwrap();
    let s = s.apply(&roll()).unwrap().apply(&face(6)).unwrap();
    assert_eq!(
        s.legal_moves(),
        vec![enter(0), enter(1), enter(2), enter(3)]
    );
    let s = s.apply(&enter(2)).unwrap();
    assert_eq!(progress(&s, 0, 2), 0);
    let view = &s.snapshot().pieces[2];
    assert_eq!((view.cell, view.finished), (Some(0), false));
    // Bonus roll: same player, roll again.
    assert_eq!(s.current_player(), Some(0));
    assert_eq!(s.snapshot().phase, "again");
    assert_eq!(s.legal_moves(), vec![roll()]);
}

#[test]
fn without_a_six_a_full_stable_must_pass() {
    let g = base();
    let s = State::new(&g, 0, 3).unwrap();
    let s = s.apply(&roll()).unwrap().apply(&face(5)).unwrap();
    assert_eq!(s.legal_moves(), vec![pass()]);
    let s = s.apply(&pass()).unwrap();
    assert_eq!(s.current_player(), Some(1));
    assert_eq!(s.legal_moves(), vec![roll()]);
}

#[test]
fn pass_is_rejected_when_a_move_exists() {
    let g = base();
    let s = position(&g, 2, 0, "move", 3, &[(0, 0, 10)]);
    assert_eq!(s.legal_moves(), vec![mv(0)]);
    assert!(s.apply(&pass()).is_err());
    assert!(s.apply(&enter(1)).is_err(), "enter needs a six");
}

#[test]
fn horse_moves_by_the_roll_and_turn_passes() {
    let g = base();
    let s = position(&g, 2, 0, "move", 3, &[(0, 0, 10)]);
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(progress(&s, 0, 0), 13);
    assert_eq!(s.snapshot().pieces[0].cell, Some(13));
    assert_eq!(s.current_player(), Some(1));
    assert_eq!(s.snapshot().phase, "start");
}

#[test]
fn landing_on_an_opponent_sends_it_home() {
    let g = base();
    let s = position(
        &g,
        2,
        0,
        "move",
        3,
        &[(0, 0, 5), (1, 0, ring_progress(1, 8))],
    );
    assert_eq!(s.snapshot().pieces[4].cell, Some(8));
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(progress(&s, 0, 0), 8);
    assert_eq!(
        progress(&s, 1, 0),
        -1,
        "captured horse is back in its stable"
    );
    // Base rules: capturing alone gives no extra roll.
    assert_eq!(s.current_player(), Some(1));
}

#[test]
fn horses_cannot_jump_over_others_in_base_rules() {
    let g = base();
    // Opponent on cell 7 blocks a 3 from cell 5 (path 6, 7, destination 8).
    let s = position(
        &g,
        2,
        0,
        "move",
        3,
        &[(0, 0, 5), (1, 0, ring_progress(1, 7))],
    );
    assert_eq!(s.legal_moves(), vec![pass()]);
    assert!(s.apply(&mv(0)).is_err());
    // Own horses block too.
    let s = position(&g, 2, 0, "move", 3, &[(0, 0, 5), (0, 1, 6)]);
    assert_eq!(s.legal_moves(), vec![mv(1)]);
    // A roll of 2 lands exactly on the opponent: allowed (capture).
    let s = position(
        &g,
        2,
        0,
        "move",
        2,
        &[(0, 0, 5), (1, 0, ring_progress(1, 7))],
    );
    assert_eq!(s.legal_moves(), vec![mv(0)]);
}

#[test]
fn jumping_variant_passes_over_and_protects_safe_cells() {
    let g = ludo(&Variant::preset("nhay-qua-o-an-toan"));
    // Jump over cell 7 to 8; cell 8 is a safe star so the opponent there is not captured.
    let s = position(
        &g,
        2,
        0,
        "move",
        3,
        &[
            (0, 0, 5),
            (1, 0, ring_progress(1, 7)),
            (1, 1, ring_progress(1, 8)),
        ],
    );
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(progress(&s, 0, 0), 8);
    assert_eq!(
        progress(&s, 1, 1),
        ring_progress(1, 8),
        "safe cell protects"
    );
    assert_eq!(s.current_player(), Some(1), "no capture, no bonus");
    // A capture on an ordinary cell gives another roll in this variant.
    let s = position(
        &g,
        2,
        0,
        "move",
        2,
        &[(0, 0, 5), (1, 0, ring_progress(1, 7))],
    );
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(progress(&s, 1, 0), -1);
    assert_eq!(s.current_player(), Some(0));
    assert_eq!(s.snapshot().phase, "again");
}

#[test]
fn cannot_land_on_own_horse() {
    let g = ludo(&Variant::preset("nhay-qua-o-an-toan"));
    let s = position(&g, 2, 0, "move", 3, &[(0, 0, 5), (0, 1, 8)]);
    assert_eq!(s.legal_moves(), vec![mv(1)]);
}

#[test]
fn own_horse_on_the_start_cell_blocks_entering() {
    let g = base();
    let s = position(&g, 2, 0, "move", 6, &[(0, 0, 0)]);
    assert_eq!(s.legal_moves(), vec![mv(0)]);
}

#[test]
fn entering_captures_an_opponent_on_the_start_cell() {
    let g = base();
    let s = position(&g, 2, 0, "move", 6, &[(1, 3, ring_progress(1, 0))]);
    let s = s.apply(&enter(0)).unwrap();
    assert_eq!(progress(&s, 0, 0), 0);
    assert_eq!(progress(&s, 1, 3), -1);
    // In the safe-cell variant the start cell protects instead.
    let g = ludo(&Variant::preset("nhay-qua-o-an-toan"));
    let s = position(&g, 2, 0, "move", 6, &[(1, 3, ring_progress(1, 0))]);
    let s = s.apply(&enter(0)).unwrap();
    assert_eq!(progress(&s, 1, 3), ring_progress(1, 0));
    assert_eq!(s.snapshot().pieces[0].cell, Some(0));
    assert_eq!(
        s.snapshot().pieces[7].cell,
        Some(0),
        "both horses share the cell"
    );
}

#[test]
fn enter_on_one_variant() {
    let s = position(&base(), 2, 0, "move", 1, &[]);
    assert_eq!(s.legal_moves(), vec![pass()]);
    let g = ludo(&Variant::preset("ra-quan-1-6"));
    let s = position(&g, 2, 0, "move", 1, &[]);
    assert_eq!(s.legal_moves().len(), 4);
    let s = s.apply(&enter(0)).unwrap();
    assert_eq!(s.current_player(), Some(1), "a 1 gives no bonus roll");
}

#[test]
fn horse_turns_into_its_own_home_column() {
    let g = base();
    // Seat 1 at progress 49 is on ring cell 10; a 4 takes it to progress 53 = home cell 60.
    let s = position(&g, 2, 1, "move", 4, &[(1, 0, 49)]);
    assert_eq!(s.snapshot().pieces[4].cell, Some(10));
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(progress(&s, 1, 0), 53);
    assert_eq!(s.snapshot().pieces[4].cell, Some(52 + 6 + 2));
}

#[test]
fn exact_roll_needed_to_reach_the_goal() {
    let g = base();
    let s = position(&g, 2, 0, "move", 4, &[(0, 0, 53)]);
    assert_eq!(s.legal_moves(), vec![pass()], "overshoot is not allowed");
    let s = position(&g, 2, 0, "move", 3, &[(0, 0, 53)]);
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(progress(&s, 0, 0), GOAL);
    let view = &s.snapshot().pieces[0];
    assert!(view.finished);
    assert_eq!(view.cell, Some(57));
    // A finished horse cannot move again.
    let s = position(&g, 2, 0, "move", 1, &[(0, 0, GOAL)]);
    assert_eq!(s.legal_moves(), vec![pass()]);
}

#[test]
fn free_finish_variant_stops_at_the_goal() {
    let g = ludo(&Variant::preset("ve-dich-tu-do"));
    let s = position(&g, 2, 0, "move", 5, &[(0, 0, 53)]);
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(progress(&s, 0, 0), GOAL);
}

#[test]
fn horses_stack_on_the_goal_only() {
    let g = base();
    let s = position(
        &g,
        2,
        0,
        "move",
        1,
        &[(0, 0, GOAL), (0, 1, GOAL), (0, 2, 55)],
    );
    assert_eq!(s.legal_moves(), vec![mv(2)]);
    let s = s.apply(&mv(2)).unwrap();
    assert_eq!(progress(&s, 0, 2), GOAL);
    // In the home column a horse cannot pass the one ahead (no jumping).
    let s = position(&g, 2, 0, "move", 3, &[(0, 0, 55), (0, 1, 53)]);
    assert_eq!(s.legal_moves(), vec![pass()]);
}

#[test]
fn three_sixes_in_a_row_lose_the_turn() {
    let g = base();
    let s = position(&g, 2, 0, "start", 0, &[(0, 0, 10)]);
    let s = s.apply(&roll()).unwrap().apply(&face(6)).unwrap();
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(
        (s.current_player(), s.snapshot().phase.as_str()),
        (Some(0), "again")
    );
    let s = s.apply(&roll()).unwrap().apply(&face(6)).unwrap();
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(progress(&s, 0, 0), 22);
    assert_eq!(s.current_player(), Some(0));
    let s = s.apply(&roll()).unwrap().apply(&face(6)).unwrap();
    assert_eq!(s.current_player(), Some(1), "third six ends the turn");
    assert_eq!(s.snapshot().phase, "start");
    assert_eq!(progress(&s, 0, 0), 22);
    // The streak restarts on the next turn.
    let s = s.apply(&roll()).unwrap().apply(&face(6)).unwrap();
    assert_eq!(s.snapshot().vars.global["streak"], 1);
    assert_eq!(s.current_player(), Some(1));
}

#[test]
fn six_streak_limit_and_bonus_are_parameters() {
    let g = base();
    // A six followed by a non-six: the streak resets for the next six.
    let s = position(&g, 2, 0, "start", 0, &[(0, 0, 10)]);
    let s = s.apply(&roll()).unwrap().apply(&face(6)).unwrap();
    let s = s.apply(&mv(0)).unwrap();
    let s = s.apply(&roll()).unwrap().apply(&face(2)).unwrap();
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(s.current_player(), Some(1));

    let g = ludo(&Variant::default().with_param("bonus_roll_on_six", 0));
    let s = position(&g, 2, 0, "move", 6, &[(0, 0, 10)]);
    let s = s.apply(&mv(0)).unwrap();
    assert_eq!(s.current_player(), Some(1));

    let g = ludo(&Variant::default().with_param("six_limit", 10));
    let mut s = position(&g, 2, 0, "start", 0, &[(0, 0, 0)]);
    for _ in 0..5 {
        s = s.apply(&roll()).unwrap().apply(&face(6)).unwrap();
        s = s.apply(&mv(0)).unwrap();
        assert_eq!(
            s.current_player(),
            Some(0),
            "five sixes are fine with a limit of 10"
        );
    }
    assert_eq!(progress(&s, 0, 0), 30);
}

#[test]
fn passing_after_a_six_ends_the_turn() {
    let g = base();
    // A six, but entering is blocked by the own horse on the start cell and that horse is
    // blocked by an opponent two cells ahead.
    let s = position(
        &g,
        2,
        0,
        "move",
        6,
        &[(0, 0, 0), (1, 0, ring_progress(1, 2))],
    );
    assert_eq!(s.legal_moves(), vec![pass()]);
    let s = s.apply(&pass()).unwrap();
    assert_eq!(s.current_player(), Some(1));
    assert_eq!(s.snapshot().phase, "start");
}

fn finish_game(players: u8, winner: u8) -> State {
    let g = base();
    let mut horses = vec![
        (winner, 0, GOAL),
        (winner, 1, GOAL),
        (winner, 2, GOAL),
        (winner, 3, 55),
    ];
    // Other players have something on the board.
    for p in 0..players {
        if p != winner {
            horses.push((p, 0, 20));
        }
    }
    let s = position(&g, players, winner, "move", 1, &horses);
    assert!(!s.is_terminal());
    s.apply(&mv(3)).unwrap()
}

#[test]
fn all_horses_home_wins_for_2_3_4_players() {
    for (players, winner) in [(2u8, 1u8), (3, 0), (4, 2)] {
        let s = finish_game(players, winner);
        assert!(s.is_terminal());
        assert_eq!(s.outcome(), Some(Outcome::Winner(winner)));
        assert_eq!(s.current_player(), None);
        assert!(s.legal_moves().is_empty());
        let mut expected = vec![0; players as usize];
        expected[winner as usize] = 1;
        assert_eq!(gm_core::returns(&s), expected);
        let v: serde_json::Value = serde_json::from_str(&s.to_json()).unwrap();
        assert_eq!(v["winner"], winner);
        assert_eq!(v["returns"], serde_json::json!(expected));
        assert_eq!(State::from_json(s.game(), &s.to_json()).unwrap(), s);
    }
}

#[test]
fn fewer_horses_variant_needs_only_those_home() {
    let g = ludo(&Variant::preset("nhanh-2-ngua"));
    let s = State::new(&g, 0, 2).unwrap();
    assert_eq!(s.snapshot().pieces.len(), 4);
    let s = position(&g, 2, 0, "move", 2, &[(0, 0, GOAL), (0, 1, 54)]);
    assert_eq!(s.legal_moves(), vec![mv(1)], "piece index is 0..pieces");
    let s = s.apply(&mv(1)).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn state_json_lists_every_horse() {
    let g = base();
    let s = position(&g, 3, 1, "move", 2, &[(1, 2, 7)]);
    let v: serde_json::Value = serde_json::from_str(&s.to_json()).unwrap();
    let pieces = v["pieces"].as_array().unwrap();
    assert_eq!(pieces.len(), 12);
    assert_eq!(
        pieces[0],
        serde_json::json!({"kind": "horse", "owner": 0, "index": 0, "progress": -1, "cell": null, "finished": false})
    );
    assert_eq!(
        pieces[6],
        serde_json::json!({"kind": "horse", "owner": 1, "index": 2, "progress": 7, "cell": 20, "finished": false})
    );
    assert_eq!(v["board"]["rows"], 1);
    assert_eq!(v["board"]["cols"], 76);
    assert_eq!(v["vars"]["global"]["roll"], 2);
    assert_eq!(State::from_json(&g, &s.to_json()).unwrap(), s);

    // Invalid positions are rejected.
    let mut bad = s.snapshot();
    bad.pieces[0].progress = 57;
    assert!(State::restore(&g, &bad).is_err());
    let mut bad = s.snapshot();
    bad.pieces.pop();
    assert!(State::restore(&g, &bad).is_err());
    let mut bad = s.snapshot();
    bad.pieces[1].index = 0;
    assert!(State::restore(&g, &bad).is_err());
}

#[test]
fn presets_hash_like_explicit_params() {
    let a = ludo(&Variant::preset("dan-gian"));
    let b = ludo(&Variant::default());
    assert_eq!(a.spec_hash(), b.spec_hash());
    let c = ludo(&Variant::default().with_param("exact_finish", 0));
    assert_eq!(
        c.spec_hash(),
        ludo(&Variant::preset("ve-dich-tu-do")).spec_hash()
    );
    assert_ne!(a.spec_hash(), c.spec_hash());
    assert!(State::new(&a, 0, 1).is_err());
    assert!(State::new(&a, 0, 5).is_err());
}

#[test]
fn invalid_track_specs_are_rejected() {
    use serde_json::json;
    let base: serde_json::Value = serde_json::from_str(LUDO).unwrap();
    type Mutation = Box<dyn Fn(&mut serde_json::Value)>;
    let cases: Vec<(&str, Mutation)> = vec![
        (
            "track piece without track",
            Box::new(|v| {
                v["components"]["pieces"][0]
                    .as_object_mut()
                    .unwrap()
                    .remove("track");
            }),
        ),
        (
            "unknown track",
            Box::new(|v| v["components"]["pieces"][0]["track"] = json!("nope")),
        ),
        (
            "too few seat paths",
            Box::new(|v| {
                v["components"]["board"]["graph"]["tracks"][0]["per_seat"]
                    .as_array_mut()
                    .unwrap()
                    .pop();
            }),
        ),
        (
            "track cell outside the board",
            Box::new(|v| {
                v["components"]["board"]["graph"]["tracks"][0]["per_seat"][3][1]["from"] = json!(75)
            }),
        ),
        (
            "ring outside the board",
            Box::new(|v| {
                v["components"]["board"]["graph"]["tracks"][0]["per_seat"][0][0]["wrap"]["size"] =
                    json!(100)
            }),
        ),
        (
            "tag cell outside the board",
            Box::new(|v| v["components"]["board"]["graph"]["tags"]["safe"] = json!([76])),
        ),
        (
            "unknown tag",
            Box::new(|v| {
                v["components"]["board"]["graph"]["tags"]
                    .as_object_mut()
                    .unwrap()
                    .remove("safe");
            }),
        ),
        (
            "place a track piece",
            Box::new(|v| {
                v["actions"][0]["effects"][0] =
                    json!({"place": {"cell": 0, "piece": "horse", "owner": "current"}})
            }),
        ),
        (
            "unknown piece kind in a reference",
            Box::new(|v| {
                v["actions"][1]["precondition"][0]["compare"]["left"]["progress"]["kind"] =
                    json!("cow")
            }),
        ),
        (
            "empty min",
            Box::new(|v| v["actions"][2]["effects"][2]["move_piece"]["to"] = json!({"min": []})),
        ),
        (
            "too many pieces",
            Box::new(|v| v["components"]["pieces"][0]["per_player"] = json!(65)),
        ),
    ];
    for (name, mutate) in cases {
        let mut v = base.clone();
        mutate(&mut v);
        let text = serde_json::to_string(&v).unwrap();
        assert!(
            Game::from_json(&text, &Variant::default()).is_err(),
            "{name}: accepted"
        );
    }
}
