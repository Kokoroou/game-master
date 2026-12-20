//! Hand-written reference situations for Mùa vụ (`games/harvest/spec.json`).
//!
//! Resources and producers are indexed 0 = rice / paddy, 1 = wood / forest, 2 = fish / pond;
//! `build(kind)` takes 3 for a house. Die faces: 1–2 rice season, 3–4 wood, 5 fish, 6 storm.

use gm_core::{Game, Move, Outcome, State, Variant};

const HARVEST: &str = include_str!("../../../games/harvest/spec.json");

fn game(v: &Variant) -> Game {
    Game::from_json(HARVEST, v).unwrap()
}
fn roll() -> Move {
    Move::new("roll", &[]).unwrap()
}
fn face(v: i64) -> Move {
    Move::new("chance", &[("outcome", v - 1)]).unwrap()
}
fn build(kind: i64) -> Move {
    Move::new("build", &[("kind", kind)]).unwrap()
}
fn trade(give: i64, get: i64) -> Move {
    Move::new("trade", &[("give", give), ("get", get)]).unwrap()
}
fn end() -> Move {
    Move::new("end", &[]).unwrap()
}

fn var(s: &State, name: &str, seat: usize) -> i64 {
    s.snapshot().vars.per_player[name][seat]
}

fn play(s: &State, moves: &[Move]) -> State {
    let mut s = s.clone();
    for m in moves {
        s = s.apply(m).unwrap_or_else(|e| panic!("{m}: {e}"));
    }
    s
}

/// A position in the build phase of `current` with per-player variables overridden.
fn position(g: &Game, players: u8, current: u8, vars: &[(&str, &[i64])]) -> State {
    let mut snap = State::new(g, 0, players).unwrap().snapshot();
    snap.current_player = Some(current);
    snap.phase = "build".into();
    for (name, values) in vars {
        snap.vars
            .per_player
            .insert(name.to_string(), values.to_vec());
    }
    State::restore(g, &snap).unwrap()
}

#[test]
fn start_position() {
    let g = game(&Variant::default());
    let s = State::new(&g, 7, 3).unwrap();
    for seat in 0..3 {
        for v in ["rice", "wood", "fish", "paddy", "forest", "pond"] {
            assert_eq!(var(&s, v, seat), 1);
        }
        assert_eq!(var(&s, "points", seat), 3);
        assert_eq!(var(&s, "house", seat), 0);
    }
    assert_eq!(s.legal_moves(), vec![roll()]);
    let s = s.apply(&roll()).unwrap();
    assert!(s.is_chance_node());
    assert_eq!(s.chance_outcomes().len(), 6);
}

#[test]
fn every_player_harvests_the_season_and_the_roller_gets_one_more() {
    let g = game(&Variant::default());
    let s0 = State::new(&g, 0, 3).unwrap();
    // Rice season (face 2): everyone +1 rice (one paddy each), roller +1 more.
    let s = play(&s0, &[roll(), face(2)]);
    assert_eq!(
        (0..3).map(|p| var(&s, "rice", p)).collect::<Vec<_>>(),
        [3, 2, 2]
    );
    assert_eq!(var(&s, "wood", 1), 1);
    // Wood season (face 4) and fish season (face 5).
    let s = play(&s0, &[roll(), face(4)]);
    assert_eq!(var(&s, "wood", 0), 3);
    assert_eq!(var(&s, "wood", 2), 2);
    let s = play(&s0, &[roll(), face(5)]);
    assert_eq!(var(&s, "fish", 0), 3);
    assert_eq!(var(&s, "fish", 1), 2);
}

#[test]
fn production_scales_with_producers() {
    let g = game(&Variant::default());
    let mut s = position(&g, 2, 0, &[("paddy", &[3, 2])]);
    s = play(&s, &[end()]); // seat 1 to roll
    s = play(&s, &[roll(), face(1)]);
    assert_eq!(var(&s, "rice", 0), 1 + 3);
    assert_eq!(var(&s, "rice", 1), 1 + 2 + 1);
}

#[test]
fn storm_takes_rice_and_wood_but_never_below_zero() {
    let g = game(&Variant::default());
    let s = position(&g, 2, 1, &[("rice", &[0, 4]), ("wood", &[2, 0])]);
    let s = play(&s, &[end(), roll(), face(6)]);
    assert_eq!(var(&s, "rice", 0), 0);
    assert_eq!(var(&s, "wood", 0), 1);
    assert_eq!(var(&s, "rice", 1), 3);
    assert_eq!(var(&s, "wood", 1), 0);
    // The roller (seat 0) gets one fish.
    assert_eq!(var(&s, "fish", 0), 2);
    assert_eq!(var(&s, "fish", 1), 1);
}

#[test]
fn building_costs_and_points() {
    let g = game(&Variant::default());
    let s = position(
        &g,
        2,
        0,
        &[("rice", &[2, 0]), ("wood", &[2, 0]), ("fish", &[2, 0])],
    );
    let legal = s.legal_moves();
    for k in 0..4 {
        assert!(legal.contains(&build(k)), "build {k}");
    }
    // House: 2 of each, +2 points.
    let h = play(&s, &[build(3)]);
    assert_eq!(var(&h, "points", 0), 5);
    assert_eq!(var(&h, "house", 0), 1);
    assert_eq!(["rice", "wood", "fish"].map(|r| var(&h, r, 0)), [0, 0, 0]);
    // Paddy: 1 wood + 1 fish, +1 point.
    let p = play(&s, &[build(0)]);
    assert_eq!(var(&p, "paddy", 0), 2);
    assert_eq!(var(&p, "points", 0), 4);
    assert_eq!(["rice", "wood", "fish"].map(|r| var(&p, r, 0)), [2, 1, 1]);
    // Not enough for a house any more after a pond (rice + wood).
    let q = play(&s, &[build(2)]);
    assert!(!q.legal_moves().contains(&build(3)));
    assert!(q.apply(&build(3)).is_err());
}

#[test]
fn producer_cap() {
    let g = game(&Variant::default());
    let s = position(
        &g,
        2,
        0,
        &[("paddy", &[4, 1]), ("wood", &[5, 1]), ("fish", &[5, 1])],
    );
    assert!(!s.legal_moves().contains(&build(0)));
    let s = game(&Variant::default().with_param("max_producers", 5));
    let s = position(
        &s,
        2,
        0,
        &[("paddy", &[4, 1]), ("wood", &[5, 1]), ("fish", &[5, 1])],
    );
    assert!(s.legal_moves().contains(&build(0)));
}

#[test]
fn trade_three_for_one() {
    let g = game(&Variant::default());
    let s = position(&g, 2, 0, &[("fish", &[3, 0])]);
    let legal = s.legal_moves();
    assert!(legal.contains(&trade(2, 0)) && legal.contains(&trade(2, 1)));
    assert!(!legal.contains(&trade(2, 2)));
    assert!(!legal.contains(&trade(0, 1)), "only 1 rice");
    let t = play(&s, &[trade(2, 1)]);
    assert_eq!(var(&t, "fish", 0), 0);
    assert_eq!(var(&t, "wood", 0), 2);
    // `nhanh` preset trades 2 for 1.
    let g2 = game(&Variant::preset("nhanh"));
    let s2 = position(&g2, 2, 0, &[("rice", &[2, 0])]);
    assert!(s2.legal_moves().contains(&trade(0, 2)));
}

#[test]
fn at_most_three_actions_per_turn() {
    let g = game(&Variant::default());
    let s = position(
        &g,
        2,
        0,
        &[("rice", &[9, 0]), ("wood", &[9, 0]), ("fish", &[9, 0])],
    );
    let s = play(&s, &[build(0), trade(0, 1), build(1)]);
    assert_eq!(s.legal_moves(), vec![end()]);
    // The counter resets on the next roll.
    let s = play(&s, &[end(), roll(), face(1)]);
    assert_eq!(s.snapshot().vars.global["actions"], 0);
}

#[test]
fn reaching_the_target_wins_at_once() {
    let g = game(&Variant::default());
    let s = position(
        &g,
        3,
        1,
        &[
            ("points", &[3, 8, 9]),
            ("rice", &[0, 2, 0]),
            ("wood", &[0, 2, 0]),
            ("fish", &[0, 2, 0]),
        ],
    );
    let s = play(&s, &[build(3)]);
    assert!(s.is_terminal());
    assert_eq!(s.outcome(), Some(Outcome::Winner(1)));
    assert_eq!(s.returns(), vec![0, 1, 0]);
}

#[test]
fn round_limit_is_a_draw() {
    let g = game(&Variant::default().with_param("max_rounds", 5));
    let mut s = State::new(&g, 0, 2).unwrap();
    for _ in 0..(5 * 2) {
        assert!(!s.is_terminal());
        // Storms only: nobody can afford anything; just end the turn.
        s = play(&s, &[roll(), face(6), end()]);
    }
    assert!(s.is_terminal());
    assert_eq!(s.outcome(), Some(Outcome::Draw));
    assert_eq!(s.returns(), vec![0, 0]);
}

#[test]
fn presets_load() {
    for p in ["chuan", "nhanh", "dai"] {
        let g = game(&Variant::preset(p));
        let mut s = State::new(&g, 1, 4).unwrap();
        while !s.is_terminal() {
            let m = s.sample_chance().unwrap_or_else(|| s.legal_moves()[0]);
            s = s.apply(&m).unwrap();
        }
    }
}

#[test]
fn each_is_only_valid_inside_for_each_player() {
    let mut v: serde_json::Value = serde_json::from_str(HARVEST).unwrap();
    // `each` in an action effect outside a loop.
    v["actions"][3]["effects"].as_array_mut().unwrap().insert(
        0,
        serde_json::json!({"add_var": {"var": "rice", "player": "each", "value": 1}}),
    );
    let e = Game::from_json(&v.to_string(), &Variant::default()).unwrap_err();
    assert!(e.message.contains("only valid inside"), "{e}");
    // Nested loops.
    let mut v: serde_json::Value = serde_json::from_str(HARVEST).unwrap();
    v["actions"][3]["effects"].as_array_mut().unwrap().insert(
        0,
        serde_json::json!({"for_each_player": [{"for_each_player": []}]}),
    );
    let e = Game::from_json(&v.to_string(), &Variant::default()).unwrap_err();
    assert!(e.message.contains("do not nest"), "{e}");
}
