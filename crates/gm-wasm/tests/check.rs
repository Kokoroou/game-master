//! Kiểm `check_spec` trên mọi spec của repo (phải nhận) và trên vài spec xấu (phải từ chối).
#![cfg(not(target_arch = "wasm32"))]

use gm_wasm::check::check_spec;
use serde_json::{Value, json};

fn check(spec: &str) -> Value {
    serde_json::from_str(&check_spec(spec, 0)).unwrap()
}

fn mnk() -> Value {
    serde_json::from_str(include_str!("../../../games/mnk/spec.json")).unwrap()
}

#[test]
fn accepts_every_game_of_the_repo() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../games");
    let mut seen = 0;
    for entry in std::fs::read_dir(root).unwrap() {
        let path = entry.unwrap().path().join("spec.json");
        let Ok(text) = std::fs::read_to_string(&path) else {
            continue;
        };
        let start = std::time::Instant::now();
        // Game gốc của repo được nhận với trần nới theo chính nó (cờ vua, Fanorona vượt trần chung).
        let out: Value = serde_json::from_str(&check_spec(&text, u64::MAX)).unwrap();
        println!("{} {:?} {}", path.display(), start.elapsed(), out["info"]);
        assert_eq!(out["ok"], true, "{}: {out}", path.display());
        let dir = path.parent().unwrap();
        if !dir.ends_with("chess") && !dir.ends_with("fanorona") {
            assert_eq!(check(&text)["ok"], true, "{}", path.display());
        }
        seen += 1;
    }
    assert!(seen >= 15);
}

#[test]
fn rejects_bad_specs_with_a_message() {
    let code = |v: &Value| check(&v.to_string())["errors"][0]["code"].clone();
    assert_eq!(check("not json")["errors"][0]["code"], "schema");
    assert_eq!(check(&" ".repeat(70_000))["errors"][0]["code"], "too_large");

    let mut big = mnk();
    big["parameters"][0]["default"] = json!(64);
    big["parameters"][1]["default"] = json!(64);
    assert_eq!(code(&big), "board");

    let mut solo = mnk();
    solo["players"] = json!({"min": 1, "max": 2});
    assert_eq!(code(&solo), "players");

    // Vòng đếm lồng nhau trên cả bàn: từ chối trước khi chạy.
    let mut slow = mnk();
    let count = |bind: &str, inner: Value| json!({"compare": {"left": {"count": {"bind": bind, "from": 0, "to": {"sub": ["cell_count", 1]}, "where": inner}}, "op": "ge", "right": 0}});
    slow["actions"][0]["precondition"] = json!([count(
        "a",
        count("b", count("c", json!({"cell_empty": {"arg": "c"}})))
    )]);
    assert_eq!(code(&slow), "complexity");

    // Không bao giờ kết thúc: đặt quân lại được mãi.
    let mut endless = mnk();
    endless["actions"][0]["precondition"] = json!([]);
    endless["actions"][0]["effects"] = json!(["end_turn"]);
    endless["termination"]["rules"] = json!([{"when": "board_full", "outcome": "draw"}]);
    endless["parameters"][0]["default"] = json!(3);
    endless["parameters"][1]["default"] = json!(3);
    assert_eq!(code(&endless), "no_end");
}
