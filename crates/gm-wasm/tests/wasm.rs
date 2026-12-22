//! Chạy bằng `wasm-bindgen-test` trong Node (xem build.sh test). Trên native tệp này rỗng.
#![cfg(target_arch = "wasm32")]

use gm_wasm::{
    WasmGame, apply_diff, bot_seed, notation_decode, notation_encode_moves, replay, spec_hash,
};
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

const LUDO: &str = include_str!("../../../games/ludo/spec.json");
const DAN_GIAN: &str = r#"{"preset":"dan-gian"}"#;

fn seat_of(state: &str) -> u8 {
    let v: serde_json::Value = serde_json::from_str(state).unwrap();
    v["current_player"].as_u64().unwrap() as u8
}

#[wasm_bindgen_test]
fn ludo_chance_node_and_sample() {
    let g = WasmGame::from_spec(LUDO, DAN_GIAN).unwrap();
    let s = g.new_game(JsValue::from(5u32), 4).unwrap();
    assert!(!g.is_chance_node(&s).unwrap());
    assert!(g.sample_chance(&s).unwrap().is_none());
    let s = g.apply(&s, r#"{"action":"roll","args":{}}"#).unwrap();
    assert!(g.is_chance_node(&s).unwrap());
    let legal: Vec<serde_json::Value> = serde_json::from_str(&g.legal_moves(&s).unwrap()).unwrap();
    assert_eq!(legal.len(), 6);
    let outcome = g.sample_chance(&s).unwrap().unwrap();
    assert_eq!(g.sample_chance(&s).unwrap().unwrap(), outcome);
    assert_eq!(
        g.bot_move(&s, "hard", JsValue::from(1u32)).unwrap(),
        outcome
    );
}

#[wasm_bindgen_test]
fn ludo_full_game_with_bots_and_replay() {
    let g = WasmGame::from_spec(LUDO, DAN_GIAN).unwrap();
    let bots = ["random", "mcts:8", "random", "mcts:4"];
    let mut state = g.new_game(JsValue::from(21u32), 4).unwrap();
    let mut moves: Vec<serde_json::Value> = vec![];
    while !g.is_terminal(&state).unwrap() {
        let mv = if g.is_chance_node(&state).unwrap() {
            g.sample_chance(&state).unwrap().unwrap()
        } else {
            let seat = seat_of(&state);
            let seed = bot_seed(JsValue::from(21u32), seat).unwrap();
            g.bot_move(&state, bots[seat as usize], JsValue::from_str(&seed))
                .unwrap()
        };
        state = g.apply(&state, &mv).unwrap();
        moves.push(serde_json::from_str(&mv).unwrap());
    }
    let snap: serde_json::Value = serde_json::from_str(&state).unwrap();
    let returns: serde_json::Value = serde_json::from_str(&g.returns(&state).unwrap()).unwrap();
    let record = serde_json::json!({
        "spec_hash": g.spec_hash(), "seed": 21, "players": 4, "moves": moves,
        "result": {"winner": snap["winner"], "returns": returns},
    });
    let out: serde_json::Value =
        serde_json::from_str(&replay(LUDO, DAN_GIAN, &record.to_string()).unwrap()).unwrap();
    assert_eq!(out["ok"], true);
    assert_eq!(out["result"]["winner"], snap["winner"]);
}

#[wasm_bindgen_test]
fn bot_search_reports_stats() {
    let g = WasmGame::from_spec(SPEC, TTT).unwrap();
    let s = g.new_game(JsValue::from(1u32), 2).unwrap();
    let out: serde_json::Value =
        serde_json::from_str(&g.bot_search(&s, "easy", JsValue::from(3u32)).unwrap()).unwrap();
    assert_eq!(out["iterations"], 100);
    assert_eq!(
        out["move"].to_string(),
        g.bot_move(&s, "easy", JsValue::from(3u32)).unwrap()
    );
    assert!(g.bot_move(&s, "nope", JsValue::from(3u32)).is_err());
}

#[wasm_bindgen_test]
fn apply_diff_builds_loadable_spec() {
    let diff = include_str!("../../../games/mnk/variants/mnk-gravity.json");
    let spec = apply_diff(SPEC, diff).unwrap();
    let g = WasmGame::from_spec(&spec, r#"{"preset":"connect-4"}"#).unwrap();
    let s = g.new_game(JsValue::from(1u32), 2).unwrap();
    let legal: Vec<serde_json::Value> = serde_json::from_str(&g.legal_moves(&s).unwrap()).unwrap();
    assert_eq!(legal.len(), 7);
    assert_eq!(spec_hash(SPEC).unwrap().len(), 64);
}

#[wasm_bindgen_test]
fn unfinished_notation_and_move_codes() {
    let g = WasmGame::from_spec(SPEC, TTT).unwrap();
    let s = g.new_game(JsValue::from(0u32), 2).unwrap();
    let parse = |s: String| serde_json::from_str::<serde_json::Value>(&s).unwrap();
    let coded = parse(g.move_from_code(&s, "b2").unwrap())["coded"].clone();
    assert_eq!(coded, parse(g.coded_moves(&s).unwrap())[4]);
    let mv = coded["move"].to_string();
    assert_eq!(parse(g.move_code(&s, &mv).unwrap())["coded"], coded);
    let seed = JsValue::bigint_from_str("18446744073709551615");
    let out = parse(notation_encode_moves(SPEC, TTT, seed, 2, &format!("[{mv}]"), "").unwrap());
    let dec = parse(notation_decode(SPEC, out["text"].as_str().unwrap()).unwrap());
    assert_eq!(dec["finished"], false);
    assert_eq!(dec["moves"], serde_json::json!([coded["move"]]));
}
