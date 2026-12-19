//! Kiểm thử lõi `api` trên máy native (chạy trong `cargo test --workspace`).

use gm_wasm::api::{GameHandle, replay};

const SPEC: &str = include_str!("../../../games/mnk/spec.json");
const TTT: &str = r#"{"preset":"tictactoe"}"#;

fn play_out(h: &GameHandle) -> (Vec<serde_json::Value>, String) {
    let mut state = h.new_game(7, 2).unwrap();
    let mut moves = vec![];
    while !h.is_terminal(&state).unwrap() {
        let legal: Vec<serde_json::Value> =
            serde_json::from_str(&h.legal_moves(&state).unwrap()).unwrap();
        let mv = legal[0].clone();
        state = h.apply(&state, &mv.to_string()).unwrap();
        moves.push(mv);
    }
    (moves, state)
}

#[test]
fn full_game_and_replay() {
    let h = GameHandle::from_spec(SPEC, TTT).unwrap();
    let (moves, state) = play_out(&h);
    let returns: Vec<i64> = serde_json::from_str(&h.returns(&state).unwrap()).unwrap();
    assert_eq!(returns, vec![1, -1]);
    let record = serde_json::json!({
        "spec_hash": h.spec_hash(), "seed": 7, "players": 2, "moves": moves,
        "result": {"winner": 0, "returns": [1, -1]},
    });
    let out: serde_json::Value =
        serde_json::from_str(&replay(SPEC, TTT, &record.to_string()).unwrap()).unwrap();
    assert_eq!(out["ok"], true);
    assert_eq!(out["spec_hash"], h.spec_hash());
    assert_eq!(out["result"]["returns"], serde_json::json!([1, -1]));
}

#[test]
fn replay_failures_have_codes() {
    let h = GameHandle::from_spec(SPEC, TTT).unwrap();
    let rec = |extra: serde_json::Value| {
        let mut r = serde_json::json!({
            "spec_hash": h.spec_hash(), "seed": 1, "players": 2,
            "moves": [], "result": {"winner": null, "returns": [0, 0]},
        });
        r.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        r.to_string()
    };
    let code = |s: String| {
        let v: serde_json::Value = serde_json::from_str(&replay(SPEC, TTT, &s).unwrap()).unwrap();
        v["code"].as_str().unwrap_or("").to_string()
    };
    assert_eq!(
        code(rec(serde_json::json!({"spec_hash": "x"}))),
        "spec_hash_mismatch"
    );
    assert_eq!(code(rec(serde_json::json!({}))), "not_terminal");
    assert_eq!(
        code(rec(
            serde_json::json!({"moves": [{"action":"place","args":{"cell":99}}]})
        )),
        "illegal_move"
    );
    assert_eq!(code("{".into()), "bad_record");
}

#[test]
fn bad_inputs_are_errors() {
    assert!(GameHandle::from_spec("{", TTT).is_err());
    let h = GameHandle::from_spec(SPEC, TTT).unwrap();
    let s = h.new_game(1, 2).unwrap();
    assert!(
        h.apply(&s, r#"{"action":"place","args":{"cell":99}}"#)
            .is_err()
    );
    assert!(h.apply("{}", "{}").is_err());
    assert_eq!(h.sample_chance(&s).unwrap(), None);
    assert!(!h.is_chance_node(&s).unwrap());
}
