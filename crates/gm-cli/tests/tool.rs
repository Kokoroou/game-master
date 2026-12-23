//! `gm tool`: the MCP commands on the command line, with a session file.

use std::path::PathBuf;
use std::process::Command;

use serde_json::{Value, json};

fn gm(args: &[&str]) -> Result<Value, String> {
    let out = Command::new(env!("CARGO_BIN_EXE_gm"))
        .arg("tool")
        .args(args)
        .output()
        .unwrap();
    if out.status.success() {
        Ok(serde_json::from_slice(&out.stdout).unwrap())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).into_owned())
    }
}

fn temp(name: &str) -> PathBuf {
    let p = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(name);
    let _ = std::fs::remove_file(&p);
    p
}

#[test]
fn a_game_continues_across_calls() {
    let file = temp("session.json");
    let s = file.to_str().unwrap();
    let diff = include_str!("../../../games/mnk/variants/mnk-misere.json");
    let load = format!(r#"{{"diff":{diff},"preset":"tictactoe"}}"#);
    let v = gm(&["load_variant", &load, "--session", s]).unwrap();
    let new = json!({"variant_id": v["variant_id"], "seed": 4}).to_string();
    let mut view = gm(&["new_game", &new, "--session", s]).unwrap();
    let id = view["game_id"].clone();
    for _ in 0..9 {
        if view["terminal"] == json!(true) {
            break;
        }
        let play = json!({"game_id": id, "move": view["legal_moves"][0]}).to_string();
        view = gm(&["play", &play, "--session", s]).unwrap();
    }
    assert_eq!(view["terminal"], json!(true));
    let game = json!({"game_id": id}).to_string();
    let record = gm(&["get_record", &game, "--session", s]).unwrap();
    assert_eq!(record["record"]["seed"], 4);

    // A rejected call leaves the session as it was.
    let before = std::fs::read_to_string(&file).unwrap();
    let bad = json!({"game_id": id, "move": {"action": "roll"}}).to_string();
    let err = gm(&["play", &bad, "--session", s]).unwrap_err();
    assert!(err.contains("game is over"), "{err}");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), before);
}

#[test]
fn stateless_tools_need_no_session() {
    let games = gm(&["list_games"]).unwrap();
    assert!(!games["games"].as_array().unwrap().is_empty());
    let args = r#"{"game":"mnk","preset":"tictactoe","games":20,"skill_games":2}"#;
    let a = gm(&["analyze_variant", args]).unwrap();
    assert_eq!(a["valid"], json!(true));
    assert_eq!(gm(&["analyze_variant", args]).unwrap(), a);
    let err = gm(&["new_game", r#"{"game":"mnk"}"#]).unwrap_err();
    assert!(err.contains("--session"), "{err}");
}
