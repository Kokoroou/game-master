//! Kiểm thử lõi `api` trên máy native (chạy trong `cargo test --workspace`).

use gm_wasm::api::{GameHandle, apply_diff, bot_seed, replay, spec_hash};

const SPEC: &str = include_str!("../../../games/mnk/spec.json");
const GRAVITY: &str = include_str!("../../../games/mnk/variants/mnk-gravity.json");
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

const LUDO: &str = include_str!("../../../games/ludo/spec.json");

/// Chơi trọn một ván bằng bot qua lõi `api`; trả (danh sách nước, state cuối).
fn play_with_bots(
    h: &GameHandle,
    seed: u64,
    players: u8,
    bots: &[&str],
) -> (Vec<serde_json::Value>, String) {
    let mut state = h.new_game(seed, players).unwrap();
    let mut moves = vec![];
    while !h.is_terminal(&state).unwrap() {
        let snap: serde_json::Value = serde_json::from_str(&state).unwrap();
        let seat = snap["current_player"].as_u64().unwrap() as u8;
        let mv = if h.is_chance_node(&state).unwrap() {
            h.sample_chance(&state).unwrap().unwrap()
        } else {
            h.bot_move(&state, bots[seat as usize], bot_seed(seed, seat))
                .unwrap()
        };
        state = h.apply(&state, &mv).unwrap();
        moves.push(serde_json::from_str(&mv).unwrap());
        assert!(moves.len() < 20_000, "ván quá dài");
    }
    (moves, state)
}

#[test]
fn ludo_loads_and_bots_finish_and_replay() {
    // MCTS ít mô phỏng để test nhanh ở bản debug; mức thật được đo trong README.
    for (variant, bots) in [
        (
            r#"{"preset":"dan-gian"}"#,
            ["random", "mcts:4", "random", "mcts:2"],
        ),
        (r#"{"preset":"nhanh-2-ngua"}"#, ["random"; 4]),
        ("", ["random"; 4]),
    ] {
        let h = GameHandle::from_spec(LUDO, variant).unwrap();
        let (moves, state) = play_with_bots(&h, 11, 4, &bots);
        let snap: serde_json::Value = serde_json::from_str(&state).unwrap();
        let winner = snap["winner"].as_u64().unwrap();
        let returns: Vec<i64> = serde_json::from_str(&h.returns(&state).unwrap()).unwrap();
        assert_eq!(returns.iter().sum::<i64>(), 1);
        assert_eq!(returns[winner as usize], 1);
        let record = serde_json::json!({
            "spec_hash": h.spec_hash(), "seed": 11, "players": 4, "moves": moves,
            "result": {"winner": winner, "returns": returns},
        });
        let out: serde_json::Value =
            serde_json::from_str(&replay(LUDO, variant, &record.to_string()).unwrap()).unwrap();
        assert_eq!(out["ok"], true, "{out}");
    }
}

#[test]
fn ludo_chance_nodes() {
    let h = GameHandle::from_spec(LUDO, r#"{"preset":"dan-gian"}"#).unwrap();
    let s = h.new_game(3, 2).unwrap();
    assert!(!h.is_chance_node(&s).unwrap());
    let roll = h.bot_move(&s, "hard", 1).unwrap();
    assert_eq!(roll, r#"{"action":"roll","args":{}}"#);
    let s = h.apply(&s, &roll).unwrap();
    assert!(h.is_chance_node(&s).unwrap());
    let outcome = h.sample_chance(&s).unwrap().unwrap();
    // Bot ở nút may rủi trả đúng kết quả theo seed của ván, không tự gieo.
    assert_eq!(h.bot_move(&s, "medium", 99).unwrap(), outcome);
    let search: serde_json::Value =
        serde_json::from_str(&h.bot_search(&s, "hard", 5).unwrap()).unwrap();
    assert_eq!(search["iterations"], 0);
    assert_eq!(search["move"].to_string(), outcome);
}

#[test]
fn bot_is_deterministic_and_search_has_stats() {
    let h = GameHandle::from_spec(SPEC, r#"{"preset":"gomoku-freestyle"}"#).unwrap();
    let mut s = h.new_game(1, 2).unwrap();
    for cell in [112, 113] {
        s = h
            .apply(
                &s,
                &format!(r#"{{"action":"place","args":{{"cell":{cell}}}}}"#),
            )
            .unwrap();
    }
    let a = h.bot_move(&s, "easy", 42).unwrap();
    assert_eq!(a, h.bot_move(&s, "mcts:100", 42).unwrap());
    let search: serde_json::Value =
        serde_json::from_str(&h.bot_search(&s, "easy", 42).unwrap()).unwrap();
    assert_eq!(search["move"].to_string(), a);
    assert_eq!(search["iterations"], 100);
    assert_eq!(search["player"], 0);
    assert!(!search["moves"].as_array().unwrap().is_empty());
    let json_spec = r#"{"kind":"mcts","iterations":100,"exploration":1.0}"#;
    assert_eq!(h.bot_move(&s, json_spec, 42).unwrap(), a);
    assert!(h.bot_move(&s, "genius", 1).is_err());
    let ttt = GameHandle::from_spec(SPEC, TTT).unwrap();
    let (_, end) = play_out(&ttt);
    assert!(ttt.bot_move(&end, "random", 1).is_err());
}

#[test]
fn bot_seed_matches_gm_bot_sim() {
    assert_eq!(bot_seed(7, 0), gm_bot::rng::derive(7, 1000));
    assert_ne!(bot_seed(7, 0), bot_seed(7, 1));
}

#[test]
fn notation_encode_decode_round_trip() {
    use gm_wasm::api::{notation_decode, notation_encode, notation_header};
    let variant = r#"{"preset":"nhanh-2-ngua"}"#;
    let h = GameHandle::from_spec(LUDO, variant).unwrap();
    let (moves, state) = play_with_bots(&h, 5, 3, &["random"; 3]);
    let snap: serde_json::Value = serde_json::from_str(&state).unwrap();
    let returns: Vec<i64> = serde_json::from_str(&h.returns(&state).unwrap()).unwrap();
    let record = serde_json::json!({
        "spec_hash": h.spec_hash(), "seed": 5, "players": 3, "moves": moves,
        "result": {"winner": snap["winner"], "returns": returns},
    });
    for options in [
        "",
        r#"{"chance":"explicit","pretty":true,"names":{"0":"Lan Anh"}}"#,
    ] {
        let out: serde_json::Value = serde_json::from_str(
            &notation_encode(LUDO, variant, &record.to_string(), options).unwrap(),
        )
        .unwrap();
        assert_eq!(out["ok"], true, "{out}");
        let text = out["text"].as_str().unwrap();
        assert!(text.starts_with("GMN1 ludo @nhanh-2-ngua "), "{text}");
        let header: serde_json::Value = serde_json::from_str(&notation_header(text)).unwrap();
        assert_eq!(header["header"]["game"], "ludo");
        let dec: serde_json::Value =
            serde_json::from_str(&notation_decode(LUDO, text).unwrap()).unwrap();
        assert_eq!(dec["ok"], true, "{dec}");
        assert_eq!(dec["finished"], true);
        assert_eq!(dec["variant"]["preset"], "nhanh-2-ngua");
        assert_eq!(dec["record"]["moves"], record["moves"]);
        assert_eq!(dec["record"]["spec_hash"], record["spec_hash"]);
    }
    let bad: serde_json::Value =
        serde_json::from_str(&notation_decode(LUDO, "GMN1 ludo P2\nzz").unwrap()).unwrap();
    assert_eq!(bad["ok"], false);
    assert_eq!(bad["code"], "bad_token");
    let hdr: serde_json::Value = serde_json::from_str(&notation_header("hello")).unwrap();
    assert_eq!(hdr["code"], "bad_header");
}

#[test]
fn apply_diff_matches_core_and_loads() {
    let spec = apply_diff(SPEC, GRAVITY).unwrap();
    let variant = r#"{"preset":"connect-4"}"#;
    let h = GameHandle::from_spec(&spec, variant).unwrap();
    let base: gm_core::RuleSpec = serde_json::from_str(SPEC).unwrap();
    let diff = gm_core::diff::SpecDiff::from_json(GRAVITY).unwrap();
    let native = gm_core::diff::apply_diff(&base, &diff).unwrap();
    let game = gm_core::Game::new(&native, &gm_core::Variant::preset("connect-4")).unwrap();
    assert_eq!(h.spec_hash(), game.spec_hash());
    // Trọng lực: bàn 6×7 trống chỉ đặt được 7 ô hàng đáy.
    let state = h.new_game(1, 2).unwrap();
    let legal: Vec<serde_json::Value> =
        serde_json::from_str(&h.legal_moves(&state).unwrap()).unwrap();
    assert_eq!(legal.len(), 7);
    assert_eq!(spec_hash(SPEC).unwrap(), gm_core::variant::spec_hash(&base));
}

#[test]
fn apply_diff_rejects_bad_input() {
    assert!(apply_diff("{", GRAVITY).is_err());
    assert!(apply_diff(SPEC, "{}").is_err());
    let other = GRAVITY.replace(r#""base": "mnk""#, r#""base": "ludo""#);
    assert!(apply_diff(SPEC, &other).is_err());
    assert!(spec_hash("{}").is_err());
}

fn json(s: String) -> serde_json::Value {
    serde_json::from_str(&s).unwrap()
}

#[test]
fn notation_of_an_unfinished_game() {
    use gm_wasm::api::{notation_decode, notation_encode_moves};
    let moves = r#"[{"action":"place","args":{"cell":4}},{"action":"place","args":{"cell":0}}]"#;
    let enc = |moves: &str| notation_encode_moves(SPEC, TTT, u64::MAX, 2, moves, "");
    let out = json(enc(moves).unwrap());
    let text = out["text"].as_str().unwrap();
    assert!(
        text.ends_with(" S18446744073709551615 M2\nb2a3\n"),
        "{text}"
    );
    let dec = json(notation_decode(SPEC, text).unwrap());
    assert_eq!(dec["finished"], false);
    assert!(dec["record"].is_null());
    assert_eq!(dec["header"]["moves"], 2);
    assert_eq!(dec["moves"], json(moves.into()));
    let twice = r#"[{"action":"place","args":{"cell":4}},{"action":"place","args":{"cell":4}}]"#;
    assert_eq!(json(enc(twice).unwrap())["code"], "illegal_move");
    assert!(enc("{").is_err());
}

#[test]
fn move_codes() {
    let h = GameHandle::from_spec(SPEC, TTT).unwrap();
    let s = h.new_game(0, 2).unwrap();
    let coded = json(h.coded_moves(&s).unwrap());
    let legal = json(h.legal_moves(&s).unwrap());
    let plain: Vec<_> = coded
        .as_array()
        .unwrap()
        .iter()
        .map(|c| &c["move"])
        .collect();
    assert_eq!(plain, legal.as_array().unwrap().iter().collect::<Vec<_>>());
    let centre = &coded[4];
    assert_eq!(centre["code"], "b2");
    let to = json(h.move_code(&s, &centre["move"].to_string()).unwrap());
    assert_eq!(to, serde_json::json!({"ok": true, "coded": centre}));
    // Dạng dài được nhận, kết quả luôn là dạng ngắn.
    assert_eq!(json(h.move_from_code(&s, "[place]b2").unwrap()), to);
    assert_eq!(
        json(h.move_from_code(&s, "z9").unwrap())["code"],
        "bad_token"
    );
    let bad = r#"{"action":"place","args":{"cell":99}}"#;
    assert_eq!(json(h.move_code(&s, bad).unwrap())["code"], "illegal_move");
    assert!(h.move_code(&s, "{").is_err());
    assert!(h.move_from_code("{", "b2").is_err());
}
