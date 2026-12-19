//! Chạy bằng `wasm-bindgen-test` trong Node (xem build.sh test). Trên native tệp này rỗng.
#![cfg(target_arch = "wasm32")]

use gm_wasm::{WasmGame, replay};
use wasm_bindgen::JsValue;
use wasm_bindgen_test::*;

const SPEC: &str = include_str!("../../../games/mnk/spec.json");
const TTT: &str = r#"{"preset":"tictactoe"}"#;
/// Giá trị `gm_core::spec_hash` native cho mnk + tictactoe (kiểm bằng test native bên dưới trong CI).
const TTT_HASH: &str = env!("GM_WASM_TTT_HASH");

#[wasm_bindgen_test]
fn spec_hash_matches_native() {
    let g = WasmGame::from_spec(SPEC, TTT).unwrap();
    assert_eq!(g.spec_hash(), TTT_HASH);
}

#[wasm_bindgen_test]
fn play_to_end_and_replay() {
    let g = WasmGame::from_spec(SPEC, TTT).unwrap();
    let mut state = g.new_game(JsValue::from(7u32), 2).unwrap();
    let mut moves = vec![];
    while !g.is_terminal(&state).unwrap() {
        let legal: Vec<serde_json::Value> =
            serde_json::from_str(&g.legal_moves(&state).unwrap()).unwrap();
        let mv = legal[0].clone();
        state = g.apply(&state, &mv.to_string()).unwrap();
        moves.push(mv);
    }
    assert_eq!(g.returns(&state).unwrap(), "[1,-1]");
    let record = serde_json::json!({
        "spec_hash": g.spec_hash(), "seed": 7, "players": 2, "moves": moves,
        "result": {"winner": 0, "returns": [1, -1]},
    });
    let out: serde_json::Value =
        serde_json::from_str(&replay(SPEC, TTT, &record.to_string()).unwrap()).unwrap();
    assert_eq!(out["ok"], true);
}

#[wasm_bindgen_test]
fn illegal_move_throws() {
    let g = WasmGame::from_spec(SPEC, TTT).unwrap();
    let s = g.new_game(JsValue::from(1u32), 2).unwrap();
    assert!(
        g.apply(&s, r#"{"action":"place","args":{"cell":99}}"#)
            .is_err()
    );
}

#[wasm_bindgen_test]
fn seed_forms() {
    let g = WasmGame::from_spec(SPEC, TTT).unwrap();
    let big = JsValue::bigint_from_str("18446744073709551615");
    assert!(g.new_game(big, 2).is_ok());
    assert!(g.new_game(JsValue::from_str("42"), 2).is_ok());
    assert!(g.new_game(JsValue::from_f64(1.5), 2).is_err());
    assert!(g.new_game(JsValue::from_f64(-1.0), 2).is_err());
}
