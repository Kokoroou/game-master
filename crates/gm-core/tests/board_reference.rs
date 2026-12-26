//! Cờ Mill, Reversi and draughts (`games/{nine-mens-morris,reversi,draughts}`): the reference
//! suites, Reversi perft, hand-built positions for rules a short opening cannot reach,
//! invariants over random playouts, and the board primitives of ADR 0009.

use gm_core::notation::{EncodeOptions, decode, encode};
use gm_core::playout::{bot_rng, random_playout, uniform_index};
use gm_core::reftest::RefSuite;
use gm_core::{Game, GameRecord, Move, Outcome, RuleSpec, State, Variant, replay};
use proptest::prelude::*;
use serde_json::json;

const MORRIS: &str = include_str!("../../../games/nine-mens-morris/spec.json");
const REVERSI: &str = include_str!("../../../games/reversi/spec.json");
const DRAUGHTS: &str = include_str!("../../../games/draughts/spec.json");

fn repo_root() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn game(spec: &str, v: &Variant) -> Game {
    Game::from_json(spec, v).unwrap()
}

fn mv(action: &str, args: &[(&str, i64)]) -> Move {
    Move::new(action, args).unwrap()
}

fn count(s: &State, owner: u8, piece: &str) -> usize {
    (0..s.game().cell_count())
        .filter(|&c| s.cell_owner(c) == Some(owner) && s.cell_piece(c) == Some(piece))
        .count()
}

/// A position of `g`: the given placed pieces `(cell, piece, owner)`, seat `current` to move,
/// global variables overridden, no position history beyond the current one.
fn position(g: &Game, current: u8, pieces: &[(u32, &str, u8)], globals: &[(&str, i64)]) -> State {
    let mut snap = State::new(g, 0, 2).unwrap().snapshot();
    snap.current_player = Some(current);
    snap.board.cells.iter_mut().for_each(|c| *c = None);
    for &(cell, piece, owner) in pieces {
        snap.board.cells[cell as usize] = Some(gm_core::state::CellView {
            piece: piece.to_string(),
            owner,
        });
    }
    for (k, v) in globals {
        assert!(snap.vars.global.contains_key(*k), "{k}");
        snap.vars.global.insert(k.to_string(), *v);
    }
    snap.history.clear();
    State::restore(g, &snap).unwrap()
}

// ---------------------------------------------------------------------------------------------
// Reference suites and perft
// ---------------------------------------------------------------------------------------------

/// Every `games/<id>/<id>.ref.json` (suite of a base game) passes on `games/<id>/spec.json`.
#[test]
fn base_game_reference_suites_pass() {
    for id in ["nine-mens-morris", "reversi", "draughts"] {
        let dir = repo_root().join("games").join(id);
        let suite = RefSuite::from_json(
            &std::fs::read_to_string(dir.join(format!("{id}.ref.json"))).unwrap(),
        )
        .unwrap();
        assert_eq!((suite.variant.as_str(), suite.base.as_str()), (id, id));
        assert!(
            suite.cases.len() >= 8,
            "{id}: write the key rule situations"
        );
        let spec: RuleSpec =
            serde_json::from_str(&std::fs::read_to_string(dir.join("spec.json")).unwrap()).unwrap();
        let r = suite.run(&spec);
        assert!(r.ok(), "{id}: {:?}", r.failed);
    }
}

fn perft(s: &State, depth: u32) -> u64 {
    if depth == 0 {
        return 1;
    }
    s.legal_moves()
        .iter()
        .map(|m| perft(&s.apply(m).unwrap(), depth - 1))
        .sum()
}

/// Number of move sequences from the standard 8×8 start, as published for Reversi.
#[test]
fn reversi_perft_matches_published_counts() {
    let g = game(REVERSI, &Variant::default());
    let s = State::new(&g, 0, 2).unwrap();
    let counts: Vec<u64> = (1..=5).map(|d| perft(&s, d)).collect();
    assert_eq!(counts, [4, 12, 56, 244, 1396]);
}

// ---------------------------------------------------------------------------------------------
// Hand-built positions
// ---------------------------------------------------------------------------------------------

#[test]
fn draughts_quiet_moves_draw_at_the_limit() {
    let g = game(DRAUGHTS, &Variant::default().with_param("quiet_limit", 10));
    let mut s = position(&g, 0, &[(1, "king", 0), (62, "king", 1)], &[]);
    // Kings zigzag along their own edge: ten different positions, no capture, no man move.
    let path = [
        (1, 0),
        (62, 2),
        (10, 3),
        (53, 1),
        (3, 0),
        (60, 2),
        (12, 3),
        (51, 1),
        (5, 0),
        (58, 2),
    ];
    for (i, (from, dir)) in path.into_iter().enumerate() {
        assert!(!s.is_terminal(), "ended early at {i}");
        s = s
            .apply(&mv("step", &[("from", from), ("dir", dir)]))
            .unwrap();
        assert_eq!(s.snapshot().vars.global["quiet"], i as i64 + 1);
    }
    assert_eq!(s.outcome(), Some(Outcome::Draw));
}

#[test]
fn draughts_third_repetition_draws_and_a_man_move_clears_the_history() {
    let g = game(DRAUGHTS, &Variant::default());
    let start = position(
        &g,
        0,
        &[(1, "king", 0), (62, "king", 1), (8, "man", 0)],
        &[],
    );
    let cycle = [(1, 0), (62, 2), (10, 2), (53, 0)];
    let mut s = start.clone();
    for round in 0..2 {
        for (i, &(from, dir)) in cycle.iter().enumerate() {
            assert!(!s.is_terminal(), "round {round} move {i}");
            s = s
                .apply(&mv("step", &[("from", from), ("dir", dir)]))
                .unwrap();
        }
    }
    assert_eq!(
        s.outcome(),
        Some(Outcome::Draw),
        "start position seen 3 times"
    );
    assert_eq!(s.snapshot().history.len(), 9);

    // A man move in between is irreversible: the count starts again.
    let mut s = start;
    for &(from, dir) in &cycle {
        s = s
            .apply(&mv("step", &[("from", from), ("dir", dir)]))
            .unwrap();
    }
    s = s.apply(&mv("step", &[("from", 8), ("dir", 0)])).unwrap();
    assert_eq!(s.snapshot().history.len(), 1);
}

#[test]
fn draughts_blocked_player_loses_with_pieces_left() {
    let g = game(DRAUGHTS, &Variant::default());
    // Black's only man (40) faces a white man (49) backed by another (58): no step, no jump.
    let s = position(
        &g,
        1,
        &[
            (40, "man", 0),
            (49, "man", 1),
            (58, "man", 1),
            (7, "king", 1),
        ],
        &[],
    );
    let s = s.apply(&mv("step", &[("from", 7), ("dir", 1)])).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(1)));
    assert_eq!(count(&s, 0, "man"), 1);
}

#[test]
fn draughts_king_captures_backwards_and_chains() {
    let g = game(DRAUGHTS, &Variant::default());
    // A white king on 35 jumps down (backwards for white) over 44 to 53, then must go on up-right
    // over 46 to 39 with the same piece.
    let s = position(
        &g,
        1,
        &[
            (35, "king", 1),
            (44, "man", 0),
            (46, "man", 0),
            (1, "man", 0),
        ],
        &[],
    );
    let legal = s.legal_moves();
    assert_eq!(legal, [mv("jump", &[("from", 35), ("dir", 0)])]);
    let s = s.apply(&legal[0]).unwrap();
    let snap = s.snapshot();
    assert_eq!(
        (snap.current_player, snap.phase.as_str()),
        (Some(1), "chain")
    );
    assert_eq!(snap.vars.global["chain"], 53);
    assert_eq!(s.legal_moves(), [mv("jump", &[("from", 53), ("dir", 3)])]);
    let s = s.apply(&mv("jump", &[("from", 53), ("dir", 3)])).unwrap();
    let snap = s.snapshot();
    assert_eq!(
        (snap.current_player, snap.phase.as_str()),
        (Some(0), "main")
    );
    assert_eq!(snap.vars.global["chain"], -1);
    assert_eq!(
        (s.cell_piece(39), s.cell_owner(39)),
        (Some("king"), Some(1))
    );
    assert_eq!(count(&s, 0, "man"), 1);
}

#[test]
fn morris_mill_without_opponent_pieces_on_the_board_passes_the_turn() {
    let g = game(MORRIS, &Variant::default());
    let mut snap = position(&g, 0, &[(0, "man", 0), (1, "man", 0)], &[]).snapshot();
    snap.vars.per_player.insert("hand".into(), vec![7, 8]);
    let s = State::restore(&g, &snap).unwrap();
    let s = s.apply(&mv("place", &[("cell", 2)])).unwrap();
    let snap = s.snapshot();
    assert_eq!(
        (snap.current_player, snap.phase.as_str()),
        (Some(1), "main")
    );
}

#[test]
fn reversi_flips_along_every_direction_at_once() {
    let g = game(REVERSI, &Variant::default());
    // Black plays 27 (row 3, col 3), next to one white disc in each of the eight directions,
    // each backed by a black disc.
    let mut pieces = vec![(25u32, "disc", 0u8), (26, "disc", 1)];
    for (w, b) in [
        (28, 29),
        (19, 11),
        (35, 43),
        (18, 9),
        (20, 13),
        (34, 41),
        (36, 45),
    ] {
        pieces.push((w, "disc", 1));
        pieces.push((b, "disc", 0));
    }
    let s = position(&g, 0, &pieces, &[]);
    let s = s.apply(&mv("place", &[("cell", 27)])).unwrap();
    assert_eq!(count(&s, 0, "disc"), 17);
    assert_eq!(count(&s, 1, "disc"), 0);
    assert_eq!(
        s.outcome(),
        Some(Outcome::Winner(0)),
        "white has no disc left"
    );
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
    #![proptest_config(ProptestConfig::with_cases(32))]

    #[test]
    fn morris_terminates_and_keeps_piece_counts(pieces in 3i64..=9, flying in 0i64..=1, seed in any::<u64>()) {
        let g = game(MORRIS, &Variant::default().with_param("pieces", pieces).with_param("flying", flying));
        let (end, moves) = playout(&g, seed, 5_000, |s| {
            let snap = s.snapshot();
            for p in 0..2u8 {
                let on_board = count(s, p, "man") as i64;
                let hand = snap.vars.per_player["hand"][p as usize];
                assert!(hand >= 0 && on_board + hand <= pieces);
            }
        });
        if let Some(Outcome::Winner(w)) = end.outcome() {
            // The loser has fewer than three pieces or cannot move.
            let l = 1 - w;
            let hand = end.snapshot().vars.per_player["hand"][l as usize];
            let mut probe = end.snapshot();
            probe.terminal = false;
            probe.winner = None;
            probe.returns = None;
            probe.current_player = Some(l);
            let stuck = State::restore(&g, &probe).unwrap().legal_moves().is_empty();
            prop_assert!(count(&end, l, "man") as i64 + hand < 3 || stuck);
        }
        round_trips(MORRIS, &g, &end, moves);
    }

    #[test]
    fn reversi_terminates_with_the_disc_majority_winning(half in 2i64..=4, seed in any::<u64>()) {
        let g = game(REVERSI, &Variant::default().with_param("half", half));
        let (end, moves) = playout(&g, seed, 1_000, |s| {
            let discs = count(s, 0, "disc") + count(s, 1, "disc");
            assert!(discs <= (4 * half * half) as usize);
        });
        let (b, w) = (count(&end, 0, "disc"), count(&end, 1, "disc"));
        let want = match b.cmp(&w) {
            std::cmp::Ordering::Greater => Outcome::Winner(0),
            std::cmp::Ordering::Less => Outcome::Winner(1),
            std::cmp::Ordering::Equal => Outcome::Draw,
        };
        prop_assert_eq!(end.outcome(), Some(want));
        // Every disc placed stays on the board: 4 to start, one per non-pass move.
        let placed = moves.iter().filter(|m| m.action.as_str() == "place").count();
        prop_assert_eq!(b + w, 4 + placed);
        round_trips(REVERSI, &g, &end, moves);
    }

    #[test]
    fn draughts_terminates_and_capture_is_compulsory(seed in any::<u64>()) {
        let g = game(DRAUGHTS, &Variant::default());
        let (end, moves) = playout(&g, seed, 3_000, |s| {
            let legal = s.legal_moves();
            let jumps = legal.iter().filter(|m| m.action.as_str() == "jump").count();
            assert!(jumps == 0 || jumps == legal.len(), "a step is offered next to a jump");
            assert!(count(s, 0, "man") + count(s, 0, "king") <= 12);
            assert!(count(s, 1, "man") + count(s, 1, "king") <= 12);
            // Men never stand on their own king row (they are crowned there).
            assert!((56..64).all(|c| !(s.cell_owner(c) == Some(0) && s.cell_piece(c) == Some("man"))));
            assert!((0..8).all(|c| !(s.cell_owner(c) == Some(1) && s.cell_piece(c) == Some("man"))));
        });
        round_trips(DRAUGHTS, &g, &end, moves);
    }
}

#[test]
fn random_playouts_are_deterministic() {
    for spec in [MORRIS, REVERSI, DRAUGHTS] {
        let g = game(spec, &Variant::default());
        for seed in 0..3 {
            let a = random_playout(&g, seed, 2).unwrap();
            let b = random_playout(&g, seed, 2).unwrap();
            assert_eq!(a, b);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Primitives (ADR 0009)
// ---------------------------------------------------------------------------------------------

/// A one-player game on a 3×4 grid (directions `e` (0,1) and `s` (1,0)) with two discs of
/// seat 0 set up on cells 0 and 5; action `go` (no precondition) runs `effects`.
fn grid(effects: serde_json::Value, extra: serde_json::Value) -> Result<Game, String> {
    let mut spec = json!({
        "spec_version": "0", "id": "t", "name": "t",
        "players": {"min": 1, "max": 1},
        "components": {
            "board": {"grid": {"rows": 3, "cols": 4, "directions": [
                {"name": "e", "dr": 0, "dc": 1}, {"name": "s", "dr": 1, "dc": 0}
            ]}},
            "pieces": [{"id": "disc"}, {"id": "king"}],
            "setup": [{"piece": "disc", "owner": 0, "cells": [0, 5]}]
        },
        "state": {"fields": [
            {"name": "x", "scope": "global", "init": 0},
            {"name": "y", "scope": "global", "init": 0}
        ]},
        "turn": {"order": "round_robin", "phases": [{"id": "m", "actions": ["go"]}]},
        "actions": [{"id": "go", "effects": effects}],
        "termination": {"rules": []},
        "scoring": {"win": 1, "loss": 0, "draw": 0}
    });
    if let serde_json::Value::Object(m) = extra {
        for (k, v) in m {
            spec[k] = v;
        }
    }
    Game::from_json(&spec.to_string(), &Variant::default()).map_err(|e| e.to_string())
}

fn go(g: &Game) -> Result<State, String> {
    State::new(g, 0, 1)
        .unwrap()
        .apply(&mv("go", &[]))
        .map_err(|e| e.to_string())
}

fn x_after(value: serde_json::Value) -> i64 {
    let g = grid(
        json!([{"set_var": {"var": "x", "value": value}}]),
        json!({}),
    )
    .unwrap();
    go(&g).unwrap().snapshot().vars.global["x"]
}

#[test]
fn setup_neighbor_ray_and_counts() {
    // Setup pieces are on the board from the start; the hash covers them.
    let g = grid(json!([]), json!({})).unwrap();
    let s = State::new(&g, 0, 1).unwrap();
    assert_eq!((s.cell_piece(0), s.cell_owner(5)), (Some("disc"), Some(0)));
    // Direction numbers: 0 = e, 1 = s, 2 = west, 3 = north.
    assert_eq!(x_after(json!({"neighbor": {"cell": 5, "dir": 0}})), 6);
    assert_eq!(x_after(json!({"neighbor": {"cell": 5, "dir": 3}})), 1);
    assert_eq!(
        x_after(json!({"neighbor": {"cell": 5, "dir": 1, "steps": 2}})),
        -1
    );
    assert_eq!(
        x_after(json!({"neighbor": {"cell": 5, "dir": 0, "steps": -1}})),
        4
    );
    assert_eq!(x_after(json!({"neighbor": {"cell": -1, "dir": 0}})), -1);
    assert_eq!(
        x_after(json!({"neighbor": {"cell": 0, "dir": 0, "steps": 0}})),
        0
    );
    // Empty cells east of 0: 1, 2, 3 then the edge.
    let empty_run = |from: i64, dir: i64| {
        x_after(
            json!({"ray": {"from": from, "dir": dir, "bind": "c", "while": {"cell_empty": {"arg": "c"}}}}),
        )
    };
    assert_eq!(empty_run(0, 0), 3);
    assert_eq!(empty_run(4, 0), 0, "5 holds a disc");
    assert_eq!(empty_run(2, 1), 2);
    assert_eq!(empty_run(11, 2), 3);
    assert_eq!(
        x_after(json!({"count_cells": {"owner": "current", "piece": "disc"}})),
        2
    );
    assert_eq!(x_after(json!({"count_cells": {"piece": "king"}})), 0);
    // Even cells among 0..=11 that are empty: 6 even cells minus cell 0.
    assert_eq!(
        x_after(
            json!({"count": {"bind": "v", "from": 0, "to": 11, "where": {"all": [
                {"compare": {"left": {"mod": [{"arg": "v"}, 2]}, "op": "eq", "right": 0}},
                {"cell_empty": {"arg": "v"}}
            ]}}})
        ),
        5
    );
    // Nested binds: cells followed eastwards by at least two empty cells.
    assert_eq!(
        x_after(json!({"count": {"bind": "v", "from": 0, "to": 11, "where":
            {"compare": {"left": {"ray": {"from": {"arg": "v"}, "dir": 0, "bind": "w",
                "while": {"cell_empty": {"arg": "w"}}}}, "op": "ge", "right": 2}}}})),
        5,
        "cells 0, 1, 5, 8, 9 (the scan starts next to the cell)"
    );
}

#[test]
fn move_cell_set_owner_and_cell_piece() {
    let g = grid(
        json!([
            {"move_cell": {"from": 5, "to": 6}},
            {"set_owner": {"cell": 0, "player": {"seat": 0}}},
            {"if": {"cond": {"all": [
                {"cell_piece": {"cell": 6, "piece": "disc", "player": "current"}},
                {"not": {"cell_piece": {"cell": 6, "piece": "king"}}},
                {"adjacent": {"a": 6, "b": 2}},
                {"adjacent": {"a": 6, "b": 5}},
                {"not": {"adjacent": {"a": 6, "b": 1}}}
            ]}, "then": [{"set_var": {"var": "x", "value": 1}}]}}
        ]),
        json!({}),
    )
    .unwrap();
    let s = go(&g).unwrap();
    assert_eq!(s.snapshot().vars.global["x"], 1);
    assert_eq!((s.cell_piece(5), s.cell_piece(6)), (None, Some("disc")));
    assert_eq!(s.last_cell(), Some(6));

    let fails = |effects: serde_json::Value| go(&grid(effects, json!({})).unwrap()).unwrap_err();
    assert!(fails(json!([{"move_cell": {"from": 1, "to": 2}}])).contains("no placed piece"));
    assert!(fails(json!([{"move_cell": {"from": 0, "to": 5}}])).contains("not an empty cell"));
    assert!(
        fails(json!([{"set_owner": {"cell": 1, "player": "current"}}])).contains("no placed piece")
    );
    assert!(
        fails(json!([{"set_var": {"var": "x", "value": {"neighbor": {"cell": 0, "dir": 4}}}}]))
            .contains("direction number")
    );
}

#[test]
fn graph_directions_give_lines_and_adjacency() {
    let spec = json!({
        "spec_version": "0", "id": "t", "name": "t",
        "players": {"min": 2, "max": 2},
        "components": {
            "board": {"graph": {"cells": 5, "directions": [{"name": "r", "links": [[0, 1], [1, 2]]}]}},
            "pieces": [{"id": "p"}]
        },
        "turn": {"order": "round_robin", "phases": [{"id": "m", "actions": ["put"]}], "no_moves": "lose"},
        "actions": [{"id": "put", "args": [{"name": "c", "domain": "cell"}],
            "precondition": [{"cell_empty": {"arg": "c"}}],
            "effects": [{"place": {"cell": {"arg": "c"}, "piece": "p", "owner": "current"}}]}],
        "termination": {"rules": [{"when": {"line": {"cell": "last_cell", "length": 3, "owner": "last_mover"}}, "outcome": {"winner": "last_mover"}}]},
        "scoring": {"win": 1, "loss": -1, "draw": 0}
    });
    let g = Game::from_json(&spec.to_string(), &Variant::default()).unwrap();
    let mut s = State::new(&g, 0, 2).unwrap();
    for c in [0, 4, 1, 3] {
        s = s.apply(&mv("put", &[("c", c)])).unwrap();
        assert!(!s.is_terminal());
    }
    s = s.apply(&mv("put", &[("c", 2)])).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)), "0-1-2 along `r`");

    // Without a line, the player left with no empty cell loses (`no_moves: lose`).
    let mut s = State::new(&g, 0, 2).unwrap();
    for c in [0, 1, 3, 4] {
        s = s.apply(&mv("put", &[("c", c)])).unwrap();
    }
    assert!(!s.is_terminal());
    s = s.apply(&mv("put", &[("c", 2)])).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)), "seat 1 cannot move");
}

#[test]
fn bad_board_specs_are_rejected_at_load() {
    let err =
        |effects: serde_json::Value, extra: serde_json::Value| grid(effects, extra).unwrap_err();
    let comp = |setup: serde_json::Value| {
        json!({"components": {
            "board": {"grid": {"rows": 3, "cols": 4, "directions": []}},
            "pieces": [{"id": "disc"}],
            "setup": setup
        }})
    };
    assert!(
        err(
            json!([]),
            comp(json!([{"piece": "disc", "owner": 1, "cells": [0]}]))
        )
        .contains("players.min")
    );
    assert!(
        err(
            json!([]),
            comp(json!([{"piece": "disc", "owner": 0, "cells": [0, 0]}]))
        )
        .contains("twice")
    );
    assert!(
        err(
            json!([]),
            comp(json!([{"piece": "disc", "owner": 0, "cells": [12]}]))
        )
        .contains("out of range")
    );
    assert!(
        err(
            json!([]),
            comp(json!([{"piece": "nope", "owner": 0, "cells": [1]}]))
        )
        .contains("unknown piece")
    );
    let graph = |dirs: serde_json::Value| json!({"components": {"board": {"graph": {"cells": 4, "directions": dirs}}, "pieces": [{"id": "disc"}, {"id": "king"}]}});
    assert!(
        err(
            json!([]),
            graph(json!([{"name": "r", "links": [[0, 1], [0, 2]]}]))
        )
        .contains("two neighbours")
    );
    assert!(err(json!([]), graph(json!([{"name": "r", "links": [[0, 4]]}]))).contains("bad link"));
    assert!(
        err(
            json!([]),
            graph(json!([{"name": "r", "links": []}, {"name": "r", "links": []}]))
        )
        .contains("duplicate direction")
    );
    // Bound names must not shadow arguments.
    assert!(
        err(json!([{"set_var": {"var": "x", "value": {"count": {"bind": "v", "from": 0, "to": 1,
            "where": {"compare": {"left": {"count": {"bind": "v", "from": 0, "to": 1, "where": {"all": []}}}, "op": "eq", "right": 0}}}}}}]), json!({}))
            .contains("already an argument")
    );
    assert!(
        err(
            json!([{"set_var": {"var": "x", "value": {"count_cells": {"piece": "nope"}}}}]),
            json!({})
        )
        .contains("unknown piece")
    );
    assert!(err(json!([]), json!({"turn": {"order": "round_robin", "phases": [{"id": "m", "actions": ["go"]}], "no_moves": "lose"}})).contains("two-player"));
}

#[test]
fn has_moves_rules() {
    let actions = |a_pre: serde_json::Value, b_pre: serde_json::Value| {
        json!({"actions": [
            {"id": "go", "precondition": a_pre, "effects": ["end_turn"]},
            {"id": "other", "precondition": b_pre, "effects": ["end_turn"]}
        ], "turn": {"order": "round_robin", "phases": [{"id": "m", "actions": ["go", "other"]}]}})
    };
    // `go` only when `other` is not available; `other` only while x == 0.
    let g = grid(
        json!([]),
        actions(
            json!([{"not": {"has_moves": {"action": "other"}}}]),
            json!([{"compare": {"left": {"var": "x"}, "op": "eq", "right": 0}}]),
        ),
    )
    .unwrap();
    let s = State::new(&g, 0, 1).unwrap();
    assert_eq!(s.legal_moves(), [mv("other", &[])]);
    // A cycle never ends; nor does a bare `has_moves` inside a precondition.
    let cyc = grid(
        json!([]),
        actions(
            json!([{"has_moves": {"action": "other"}}]),
            json!([{"has_moves": {"action": "go"}}]),
        ),
    )
    .unwrap_err();
    assert!(cyc.contains("cycle"), "{cyc}");
    let own = grid(
        json!([]),
        actions(json!([{"has_moves": {"action": "go"}}]), json!([])),
    )
    .unwrap_err();
    assert!(own.contains("cycle"), "{own}");
    let bare = grid(json!([]), actions(json!([{"has_moves": {}}]), json!([]))).unwrap_err();
    assert!(bare.contains("must name an `action`"), "{bare}");
    let unknown = grid(
        json!([]),
        actions(json!([{"has_moves": {"action": "zz"}}]), json!([])),
    )
    .unwrap_err();
    assert!(unknown.contains("unknown action"), "{unknown}");
}

#[test]
fn position_history_only_for_games_that_use_repetition() {
    // Older games and Reversi keep no history: their state JSON is unchanged.
    for (id, spec) in gm_core::builtin::BUILTIN {
        let g = game(spec, &Variant::default());
        let (lo, _) = g.player_range();
        let json = State::new(&g, 0, lo).unwrap().to_json();
        let uses = matches!(
            *id,
            "nine-mens-morris"
                | "draughts"
                | "co-ganh"
                | "alquerque"
                | "fanorona"
                | "fox-and-geese"
                | "bagh-chal"
                | "tafl"
                | "chess"
                | "xiangqi"
                | "shatranj"
                | "makruk"
        );
        assert_eq!(json.contains("\"history\""), uses, "{id}");
    }
    // Restore checks the history entries.
    let g = game(REVERSI, &Variant::default());
    let mut snap = State::new(&g, 0, 2).unwrap().snapshot();
    snap.history = vec!["0123456789abcdef".into()];
    assert!(State::restore(&g, &snap).is_err());
    let g = game(DRAUGHTS, &Variant::default());
    let mut snap = State::new(&g, 0, 2).unwrap().snapshot();
    assert_eq!(snap.history.len(), 1);
    snap.history = vec!["xyz".into()];
    assert!(State::restore(&g, &snap).is_err());
    snap.history.clear();
    let s = State::restore(&g, &snap).unwrap();
    assert_eq!(
        s,
        State::new(&g, 0, 2).unwrap(),
        "an empty history means the current position"
    );
}

/// Spec hashes of the games that existed before ADR 0009 or 0011 (defaults): the new optional fields
/// are omitted when unused, so the canonical JSON and the hash stay the same.
#[test]
fn hashes_of_earlier_games_are_unchanged() {
    let want = [
        (
            "mnk",
            "51ff0cfebd10dacb56b3166e5d37b0ba922ad64db2bd4c66bc4dc542749e80f9",
        ),
        (
            "ludo",
            "a8742cce3abf88256f2f62c5fa639ac0c1585b02facba1a2710cd5578613de70",
        ),
        (
            "harvest",
            "caebdd7d0ab3ddf6d1363c7ad5dd966e5c8ab582b3a807965c5191d743972d76",
        ),
        (
            "kalah",
            "f3687d06f4e132b129554402df8ca2c1d99184e9501d1aa2750decbacb17a9ce",
        ),
        (
            "o-an-quan",
            "628d16a64f98faf6c887e95b3ed080dcfb6a092a5d786a5db7ac86797c452fdb",
        ),
        (
            "dots-and-boxes",
            "b2445fc630c494a39ecd2cefa947bb8b9b7104d238e34c019a1cfc0cc8a2941b",
        ),
        (
            "nine-mens-morris",
            "8abd37eecef5e0904c24eece80b85c08f9ad406918bce45bae9b85c2f5eaf46c",
        ),
        (
            "reversi",
            "350dfe800edba3855b7b8a92e90e652661e4557ba58013ef193dcdc471557672",
        ),
        (
            "draughts",
            "adf17075f4826b7ed80d9406e05568571083e963a1a4f7aa15646772a7f2f662",
        ),
    ];
    for (id, hash) in want {
        let spec = gm_core::builtin::builtin_spec(id).unwrap();
        assert_eq!(game(spec, &Variant::default()).spec_hash(), hash, "{id}");
    }
}
