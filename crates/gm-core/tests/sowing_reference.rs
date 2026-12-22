//! Kalah, Ô ăn quan and Dots and Boxes (`games/{kalah,o-an-quan,dots-and-boxes}`): the base
//! games' reference suites, hand-built positions for the rules a short opening cannot reach,
//! invariants over random playouts, and the loop / array primitives of ADR 0008.

use gm_core::notation::{EncodeOptions, decode, encode};
use gm_core::playout::{bot_rng, random_playout, uniform_index};
use gm_core::reftest::RefSuite;
use gm_core::{Game, GameRecord, Move, Outcome, RuleSpec, State, Variant, replay};
use proptest::prelude::*;

const KALAH: &str = include_str!("../../../games/kalah/spec.json");
const OAQ: &str = include_str!("../../../games/o-an-quan/spec.json");
const DAB: &str = include_str!("../../../games/dots-and-boxes/spec.json");

fn repo_root() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn game(spec: &str, v: &Variant) -> Game {
    Game::from_json(spec, v).unwrap()
}

fn arr(s: &State, name: &str) -> Vec<i64> {
    s.snapshot().vars.arrays[name].clone()
}

fn per(s: &State, name: &str) -> Vec<i64> {
    s.snapshot().vars.per_player[name].clone()
}

fn oaq(cell: i64, dir: i64) -> Move {
    Move::new("sow", &[("cell", cell), ("dir", dir)]).unwrap()
}

/// A position of `g` with seat `current` to move and the given arrays / per-player variables.
fn position(g: &Game, current: u8, arrays: &[(&str, &[i64])], per: &[(&str, &[i64])]) -> State {
    let mut snap = State::new(g, 0, 2).unwrap().snapshot();
    snap.current_player = Some(current);
    for (k, v) in arrays {
        assert!(snap.vars.arrays.contains_key(*k), "{k}");
        snap.vars.arrays.insert(k.to_string(), v.to_vec());
    }
    for (k, v) in per {
        assert!(snap.vars.per_player.contains_key(*k), "{k}");
        snap.vars.per_player.insert(k.to_string(), v.to_vec());
    }
    State::restore(g, &snap).unwrap()
}

const QUANS: [i64; 12] = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0];

// ---------------------------------------------------------------------------------------------
// Reference suites
// ---------------------------------------------------------------------------------------------

/// Every `games/<id>/<id>.ref.json` (suite of a base game) passes on `games/<id>/spec.json`.
#[test]
fn base_game_reference_suites_pass() {
    let mut ran = Vec::new();
    for id in ["kalah", "o-an-quan", "dots-and-boxes"] {
        let dir = repo_root().join("games").join(id);
        let suite = RefSuite::from_json(
            &std::fs::read_to_string(dir.join(format!("{id}.ref.json"))).unwrap(),
        )
        .unwrap();
        assert_eq!((suite.variant.as_str(), suite.base.as_str()), (id, id));
        assert!(
            suite.cases.len() >= 5,
            "{id}: write the key rule situations"
        );
        let spec: RuleSpec =
            serde_json::from_str(&std::fs::read_to_string(dir.join("spec.json")).unwrap()).unwrap();
        let r = suite.run(&spec);
        assert!(r.ok(), "{id}: {:?}", r.failed);
        ran.push(id);
    }
    assert_eq!(ran.len(), 3);
}

// ---------------------------------------------------------------------------------------------
// Ô ăn quan: hand-built positions
// ---------------------------------------------------------------------------------------------

#[test]
fn oaq_chain_capture_takes_a_field_cell_then_a_quan_cell() {
    let g = game(OAQ, &Variant::default());
    // Seat 0 sows the single stone of cell 1 rightwards into cell 2. Then: 3 empty, 4 has 3
    // (captured), 5 empty, the right quan cell has its quan and 6 stones (not young: captured),
    // 7 has stones, so the chain stops.
    let s = position(
        &g,
        0,
        &[
            ("cells", &[5, 1, 0, 0, 3, 0, 6, 2, 4, 4, 4, 4]),
            ("quan", &QUANS),
        ],
        &[("dan", &[10, 7])],
    );
    let s = s.apply(&oaq(0, 1)).unwrap();
    assert_eq!(arr(&s, "cells"), [5, 0, 1, 0, 0, 0, 0, 2, 4, 4, 4, 4]);
    assert_eq!(arr(&s, "quan"), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert_eq!(per(&s, "dan"), [19, 7]);
    assert_eq!(per(&s, "quan_won"), [1, 0]);
    assert_eq!(s.current_player(), Some(1));
}

#[test]
fn oaq_young_quan_stops_the_chain() {
    let g = game(OAQ, &Variant::default());
    // Same, but the quan cell holds only 4 stones: the field cell is captured, the quan is not.
    let s = position(
        &g,
        0,
        &[
            ("cells", &[5, 1, 0, 0, 3, 0, 4, 2, 4, 4, 4, 4]),
            ("quan", &QUANS),
        ],
        &[],
    );
    let s = s.apply(&oaq(0, 1)).unwrap();
    assert_eq!(arr(&s, "cells"), [5, 0, 1, 0, 0, 0, 4, 2, 4, 4, 4, 4]);
    assert_eq!(arr(&s, "quan"), QUANS);
    assert_eq!(per(&s, "dan"), [3, 0]);
    // Without the young-quan rule the quan cell goes too.
    let g = game(OAQ, &Variant::preset("khong-quan-non"));
    let s = position(
        &g,
        0,
        &[
            ("cells", &[5, 1, 0, 0, 3, 0, 4, 2, 4, 4, 4, 4]),
            ("quan", &QUANS),
        ],
        &[],
    );
    let s = s.apply(&oaq(0, 1)).unwrap();
    assert_eq!(per(&s, "dan"), [7, 0]);
    assert_eq!(per(&s, "quan_won"), [1, 0]);
}

#[test]
fn oaq_empty_side_is_refilled_from_own_captures_then_by_borrowing() {
    let g = game(OAQ, &Variant::default());
    let cells: [i64; 12] = [10, 0, 0, 0, 2, 1, 10, 0, 0, 0, 0, 0];
    // Seat 0 sows cell 5 leftwards into cell 4; 3 and 2 are empty, so the turn ends. Seat 1's
    // side is empty: it puts one of its captured stones on each of its five cells.
    let s = position(
        &g,
        0,
        &[("cells", &cells), ("quan", &QUANS)],
        &[("dan", &[10, 8])],
    );
    let s = s.apply(&oaq(4, -1)).unwrap();
    assert_eq!(s.current_player(), Some(1));
    assert_eq!(arr(&s, "cells"), [10, 0, 0, 0, 3, 0, 10, 1, 1, 1, 1, 1]);
    assert_eq!(per(&s, "dan"), [10, 3]);
    assert_eq!(per(&s, "debt"), [0, 0]);
    assert_eq!(s.legal_moves().len(), 10);
    // With only 2 captured stones, seat 1 borrows 3 from seat 0.
    let s = position(
        &g,
        0,
        &[("cells", &cells), ("quan", &QUANS)],
        &[("dan", &[10, 2])],
    );
    let s = s.apply(&oaq(4, -1)).unwrap();
    assert_eq!(arr(&s, "cells")[7..], [1, 1, 1, 1, 1]);
    assert_eq!(per(&s, "dan"), [7, 0]);
    assert_eq!(per(&s, "debt"), [0, 3]);
}

#[test]
fn oaq_game_ends_when_both_quan_cells_are_empty_and_debts_are_repaid() {
    let g = game(OAQ, &Variant::default());
    // The left quan cell is already taken. Seat 0 sows cell 3 into cell 4; 5 is empty and the
    // right quan cell (quan + 5 stones) is captured: both quan cells are empty, the game ends.
    let s = position(
        &g,
        0,
        &[
            ("cells", &[0, 0, 0, 1, 0, 0, 5, 2, 0, 0, 0, 0]),
            ("quan", &[0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]),
        ],
        &[("dan", &[28, 14]), ("quan_won", &[1, 0]), ("debt", &[0, 3])],
    );
    let s = s.apply(&oaq(2, 1)).unwrap();
    assert!(s.is_terminal());
    // Captures 33 + own side 1 + repaid 3 = 37; seat 1: 14 + own side 2 - 3 = 13.
    assert_eq!(per(&s, "dan"), [37, 13]);
    assert_eq!(per(&s, "debt"), [0, 0]);
    assert_eq!(per(&s, "score"), [57, 13]);
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    assert_eq!(arr(&s, "cells"), [0; 12]);
}

#[test]
fn oaq_game_ends_when_nobody_can_refill() {
    let g = game(OAQ, &Variant::default());
    let s = position(
        &g,
        0,
        &[
            ("cells", &[5, 0, 0, 0, 0, 1, 5, 0, 0, 0, 0, 0]),
            ("quan", &QUANS),
        ],
        &[],
    );
    let s = s.apply(&oaq(4, -1)).unwrap();
    assert!(s.is_terminal());
    assert_eq!(per(&s, "score"), [1, 0]);
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn oaq_turn_limit_ends_the_game() {
    let g = game(OAQ, &Variant::default().with_param("max_turns", 10));
    let mut snap = State::new(&g, 0, 2).unwrap().snapshot();
    snap.vars.global.insert("turns".into(), 9);
    let s = State::restore(&g, &snap).unwrap();
    let s = s.apply(&oaq(0, 1)).unwrap();
    assert!(s.is_terminal());
    // Seat 0 captured 6 and keeps the 18 on its side; seat 1 keeps its 24; the stones left in
    // the quan cells are not counted.
    assert_eq!(per(&s, "score"), [6 + 18, 24]);
    assert_eq!(s.outcome(), Some(Outcome::Draw));
}

// ---------------------------------------------------------------------------------------------
// Invariants over random playouts
// ---------------------------------------------------------------------------------------------

/// Plays a random game, checking `inv` and the JSON round trip on every state.
fn playout(g: &Game, seed: u64, max: usize, inv: impl Fn(&State)) -> (State, Vec<Move>) {
    let mut s = State::new(g, seed, 2).unwrap();
    let mut rng = bot_rng(seed);
    let mut moves = Vec::new();
    loop {
        inv(&s);
        assert_eq!(State::from_json(g, &s.to_json()).unwrap(), s);
        let legal = s.legal_moves();
        if s.is_terminal() {
            assert!(legal.is_empty());
            return (s, moves);
        }
        assert!(!legal.is_empty(), "non-terminal state without moves");
        let mv = legal[uniform_index(&mut rng, legal.len())];
        s = s
            .apply(&mv)
            .unwrap_or_else(|e| panic!("legal move {mv} rejected: {e}"));
        moves.push(mv);
        assert!(moves.len() < max, "game does not terminate");
    }
}

fn round_trips(spec_json: &str, g: &Game, end: &State, moves: Vec<Move>) {
    let record = GameRecord::new(end, moves).unwrap();
    assert_eq!(&replay(g, &record).unwrap(), end);
    let spec: RuleSpec = serde_json::from_str(spec_json).unwrap();
    let text = encode(&spec, &record, &EncodeOptions::default()).unwrap();
    let back = decode(&spec, &text).unwrap().record().unwrap();
    assert_eq!(back, record, "{text}");
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(48))]

    #[test]
    fn kalah_conserves_seeds_and_terminates(pits in 1i64..=8, seeds in 1i64..=8, seed in any::<u64>()) {
        let g = game(KALAH, &Variant::default().with_param("pits", pits).with_param("seeds", seeds));
        let total = 2 * pits * seeds;
        let (end, moves) = playout(&g, seed, 10_000, |s| {
            let b = arr(s, "board");
            assert_eq!(b.len() as i64, 2 * pits + 2);
            assert!(b.iter().all(|&x| x >= 0));
            assert_eq!(b.iter().sum::<i64>(), total);
        });
        let b = arr(&end, "board");
        let (s0, s1) = (b[pits as usize], b[2 * pits as usize + 1]);
        prop_assert_eq!(s0 + s1, total, "every seed ends in a store");
        let want = match s0.cmp(&s1) {
            std::cmp::Ordering::Greater => Some(Outcome::Winner(0)),
            std::cmp::Ordering::Less => Some(Outcome::Winner(1)),
            std::cmp::Ordering::Equal => Some(Outcome::Draw),
        };
        prop_assert_eq!(end.outcome(), want);
        round_trips(KALAH, &g, &end, moves);
    }

    #[test]
    fn oaq_conserves_stones_and_terminates(quan_non in 0i64..=6, dan in 1i64..=6, seed in any::<u64>()) {
        let g = game(OAQ, &Variant::default().with_param("quan_non", quan_non).with_param("dan_per_cell", dan));
        let total = 10 * dan;
        let (end, moves) = playout(&g, seed, 2_000, |s| {
            let cells = arr(s, "cells");
            let quan = arr(s, "quan");
            assert!(cells.iter().all(|&x| x >= 0));
            let captured: i64 = per(s, "dan").iter().sum();
            assert_eq!(cells.iter().sum::<i64>() + captured, total);
            assert_eq!(quan.iter().sum::<i64>() + per(s, "quan_won").iter().sum::<i64>(), 2);
            assert!(quan.iter().enumerate().all(|(i, &q)| q == 0 || i % 6 == 0));
            if !s.is_terminal() {
                // The player to move always has a stone on their side.
                let first = 1 + 6 * s.current_player().unwrap() as usize;
                assert!(cells[first..first + 5].iter().sum::<i64>() > 0);
            }
        });
        let score = per(&end, "score");
        let want = match score[0].cmp(&score[1]) {
            std::cmp::Ordering::Greater => Some(Outcome::Winner(0)),
            std::cmp::Ordering::Less => Some(Outcome::Winner(1)),
            std::cmp::Ordering::Equal => Some(Outcome::Draw),
        };
        prop_assert_eq!(end.outcome(), want);
        round_trips(OAQ, &g, &end, moves);
    }

    #[test]
    fn dots_and_boxes_scores_every_box(rows in 1i64..=5, cols in 1i64..=5, seed in any::<u64>()) {
        let g = game(DAB, &Variant::default().with_param("rows", rows).with_param("cols", cols));
        let edges = (rows + 1) * cols + rows * (cols + 1);
        let (end, moves) = playout(&g, seed, 1_000, |s| {
            let drawn = s.snapshot().vars.global["drawn"];
            assert_eq!(arr(s, "edges").iter().filter(|&&e| e > 0).count() as i64, drawn);
            let claimed = arr(s, "boxes").iter().filter(|&&b| b > 0).count() as i64;
            assert_eq!(per(s, "score").iter().sum::<i64>(), claimed);
            assert_eq!(s.legal_moves().len() as i64, if s.is_terminal() { 0 } else { edges - drawn });
        });
        prop_assert_eq!(moves.len() as i64, edges);
        prop_assert_eq!(per(&end, "score").iter().sum::<i64>(), rows * cols);
        round_trips(DAB, &g, &end, moves);
    }
}

#[test]
fn random_playouts_are_deterministic() {
    for spec in [KALAH, OAQ, DAB] {
        let g = game(spec, &Variant::default());
        for seed in 0..20 {
            let a = random_playout(&g, seed, 2).unwrap();
            let b = random_playout(&g, seed, 2).unwrap();
            assert_eq!(a, b);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Primitives (ADR 0008)
// ---------------------------------------------------------------------------------------------

/// A one-action game whose `go` action runs `effects`, with array `a` (size 5, `init` 1,
/// `a[4] = 9`) and scalars `x`, `i`.
fn tiny(effects: serde_json::Value, extra_state: serde_json::Value) -> Result<Game, String> {
    let mut fields = serde_json::json!([
        {"name": "a", "scope": "global", "init": 1, "size": 5, "init_at": [{"index": 4, "value": 9}]},
        {"name": "x", "scope": "global", "init": 0},
        {"name": "i", "scope": "global", "init": 0}
    ]);
    if let serde_json::Value::Array(more) = extra_state {
        fields.as_array_mut().unwrap().extend(more);
    }
    let spec = serde_json::json!({
        "spec_version": "0", "id": "t", "name": "t",
        "players": {"min": 1, "max": 1},
        "components": {"board": {"graph": {"cells": 1}}},
        "state": {"fields": fields},
        "turn": {"order": "round_robin", "phases": [{"id": "m", "actions": ["go"]}]},
        "actions": [{"id": "go", "precondition": [{"compare": {"left": {"var": "x"}, "op": "eq", "right": 0}}], "effects": effects}],
        "termination": {"rules": []},
        "scoring": {"win": 1, "loss": 0, "draw": 0}
    });
    Game::from_json(&spec.to_string(), &Variant::default()).map_err(|e| e.to_string())
}

fn go(g: &Game) -> Result<State, String> {
    State::new(g, 0, 1)
        .unwrap()
        .apply(&Move::new("go", &[]).unwrap())
        .map_err(|e| e.to_string())
}

#[test]
fn arrays_loops_and_arithmetic() {
    use serde_json::json;
    let g = tiny(
        json!([
            // a = [1,1,1,1,9] -> for i in 0..3: a[i] += i  -> [1,2,3,4,9]
            {"for_range": {"var": "i", "from": 0, "to": 3, "do": [
                {"add_var": {"var": "a", "index": {"var": "i"}, "value": {"var": "i"}}}
            ]}},
            // x = sum(a[1..3]) = 9, then repeat 3 times: x = (x - 4) mod 7 -> 5, 1, 4
            {"set_var": {"var": "x", "value": {"sum": {"var": "a", "from": 1, "to": 3}}}},
            {"repeat": {"times": 3, "do": [
                {"set_var": {"var": "x", "value": {"mod": [{"sub": [{"var": "x"}, 4]}, 7]}}}
            ]}},
            // while a[0] < 100 (at most 5 rounds): a[0] *= 3 -> 3, 9, 27, 81, 243 (5 rounds)
            {"while": {"cond": {"compare": {"left": {"var": "a", "index": 0}, "op": "lt", "right": 100}}, "max": 5, "do": [
                {"set_var": {"var": "a", "index": 0, "value": {"mul": [{"var": "a", "index": 0}, 3]}}}
            ]}},
            // The bound stops a loop whose condition never fails: 2 rounds only.
            {"while": {"cond": {"all": []}, "max": 2, "do": [
                {"add_var": {"var": "a", "index": 4, "value": {"div": [-7, 2]}}}
            ]}}
        ]),
        json!([]),
    )
    .unwrap();
    let s = go(&g).unwrap();
    assert_eq!(arr(&s, "a"), [243, 2, 3, 4, 9 - 4 - 4]);
    assert_eq!(s.snapshot().vars.global["x"], 4);
    assert_eq!(s.snapshot().vars.global["i"], 3);
    // Empty ranges.
    let g = tiny(
        json!([
            {"for_range": {"var": "i", "from": 3, "to": 2, "do": [{"set_var": {"var": "x", "value": 1}}]}},
            {"repeat": {"times": -2, "do": [{"set_var": {"var": "x", "value": 1}}]}},
            {"set_var": {"var": "i", "value": {"sum": {"var": "a", "from": 4, "to": 0}}}}
        ]),
        json!([]),
    )
    .unwrap();
    let s = go(&g).unwrap();
    assert_eq!(s.snapshot().vars.global["x"], 0);
    assert_eq!(s.snapshot().vars.global["i"], 0);
}

#[test]
fn bad_array_and_loop_specs_are_rejected_at_load() {
    use serde_json::json;
    let set = |v: serde_json::Value| json!([{"set_var": v}]);
    for (effects, extra, want) in [
        (
            set(json!({"var": "a", "value": 1})),
            json!([]),
            "needs an `index`",
        ),
        (
            set(json!({"var": "x", "index": 0, "value": 1})),
            json!([]),
            "not an array",
        ),
        (
            json!([{"set_var": {"var": "x", "value": {"sum": {"var": "x", "from": 0, "to": 1}}}}]),
            json!([]),
            "not an array",
        ),
        (
            json!([{"for_range": {"var": "a", "from": 0, "to": 1, "do": []}}]),
            json!([]),
            "global scalar",
        ),
        (
            json!([{"while": {"cond": {"all": []}, "max": 0, "do": []}}]),
            json!([]),
            "max",
        ),
        (
            json!([]),
            json!([{"name": "p", "scope": "per_player", "init": 0, "size": 3}]),
            "must be global",
        ),
        (
            json!([]),
            json!([{"name": "z", "scope": "global", "init": 0, "size": 0}]),
            "size",
        ),
        (
            json!([]),
            json!([{"name": "z", "scope": "global", "init": 0, "size": 2, "init_at": [{"index": 2, "value": 1}]}]),
            "out of range",
        ),
        (
            json!([]),
            json!([{"name": "z", "scope": "global", "init": 0, "init_at": [{"index": 0, "value": 1}]}]),
            "needs `size`",
        ),
    ] {
        let e = tiny(effects, extra).unwrap_err();
        assert!(e.contains(want), "{want}: {e}");
    }
}

#[test]
fn runtime_errors_of_arrays_and_loops() {
    use serde_json::json;
    for (effects, want) in [
        (
            json!([{"set_var": {"var": "a", "index": 5, "value": 1}}]),
            "index out of range",
        ),
        (
            json!([{"set_var": {"var": "x", "value": {"mod": [3, 0]}}}]),
            "mod",
        ),
        (
            json!([{"set_var": {"var": "x", "value": {"div": [3, -1]}}}]),
            "div",
        ),
        (
            json!([{"set_var": {"var": "x", "value": {"sum": {"var": "a", "from": 0, "to": 5}}}}]),
            "index out of range",
        ),
        (
            json!([{"repeat": {"times": 1_000_000, "do": []}}]),
            "too many",
        ),
        (
            json!([{"for_range": {"var": "i", "from": 0, "to": 1_000_000, "do": []}}]),
            "too many",
        ),
    ] {
        let g = tiny(effects, json!([])).unwrap();
        let e = go(&g).unwrap_err();
        assert!(e.contains(want), "{want}: {e}");
    }
}

#[test]
fn restore_checks_arrays() {
    let g = game(KALAH, &Variant::default());
    let snap = State::new(&g, 0, 2).unwrap().snapshot();
    let mut short = snap.clone();
    short.vars.arrays.insert("board".into(), vec![0; 3]);
    assert!(State::restore(&g, &short).is_err());
    let mut extra = snap.clone();
    extra.vars.arrays.insert("nope".into(), vec![0]);
    assert!(State::restore(&g, &extra).is_err());
    let mut missing = snap;
    missing.vars.arrays.clear();
    assert!(State::restore(&g, &missing).is_err());
    // A game without arrays serializes no `arrays` key (JSON of older games is unchanged).
    let mnk = Game::from_json(
        include_str!("../../../games/mnk/spec.json"),
        &Variant::preset("tictactoe"),
    )
    .unwrap();
    assert!(!State::new(&mnk, 0, 2).unwrap().to_json().contains("arrays"));
    assert!(
        State::new(&g, 0, 2)
            .unwrap()
            .to_json()
            .contains("\"arrays\":{\"board\":[")
    );
}
