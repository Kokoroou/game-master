//! Spec loading, variants, hashing, schema freshness and the JSON contract.

mod common;

use common::*;
use gm_core::schema::{SCHEMA_PATH, rule_spec_schema_json};
use gm_core::{Game, Move, RuleSpec, State, Variant, canonical_json};
use serde_json::json;

fn repo_root() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

#[test]
fn committed_schema_is_up_to_date() {
    let committed = std::fs::read_to_string(repo_root().join(SCHEMA_PATH))
        .expect("schema file missing; run `cargo run -p gm-cli -- schema --out games/schema/rule-spec.v0.json`");
    assert!(
        committed == rule_spec_schema_json(),
        "{SCHEMA_PATH} is stale; regenerate with `cargo run -p gm-cli -- schema --out {SCHEMA_PATH}`"
    );
}

#[test]
fn all_committed_specs_load_with_all_presets() {
    for entry in std::fs::read_dir(repo_root().join("games")).unwrap() {
        let path = entry.unwrap().path().join("spec.json");
        if !path.exists() {
            continue;
        }
        let text = std::fs::read_to_string(&path).unwrap();
        let spec: RuleSpec = serde_json::from_str(&text).unwrap();
        Game::new(&spec, &Variant::default()).unwrap();
        for preset in spec.presets.keys() {
            Game::new(&spec, &Variant::preset(preset)).unwrap();
        }
    }
}

#[test]
fn mnk_defaults_are_15x15_k5() {
    let g = Game::from_json(MNK, &Variant::default()).unwrap();
    assert_eq!(g.grid_size(), (15, 15));
    assert_eq!(g.params()["k"], 5);
    let t = Game::from_json(MNK, &Variant::preset("tictactoe")).unwrap();
    assert_eq!(t.grid_size(), (3, 3));
}

#[test]
fn hash_identifies_resolved_rules() {
    let preset = Game::from_json(MNK, &Variant::preset("tictactoe")).unwrap();
    let explicit = mnk(3, 3, 3);
    assert_eq!(preset.spec_hash(), explicit.spec_hash());
    assert_eq!(preset.spec_hash().len(), 64);
    assert_ne!(mnk(3, 3, 3).spec_hash(), mnk(3, 3, 2).spec_hash());
    // Reformatting the source JSON does not change the hash.
    let v: serde_json::Value = serde_json::from_str(MNK).unwrap();
    let compact = serde_json::to_string(&v).unwrap();
    assert_eq!(
        Game::from_json(&compact, &Variant::default())
            .unwrap()
            .spec_hash(),
        Game::from_json(MNK, &Variant::default())
            .unwrap()
            .spec_hash()
    );
    // Overrides apply after the preset.
    let p = Game::from_json(MNK, &Variant::preset("tictactoe").with_param("k", 2)).unwrap();
    assert_eq!(p.spec_hash(), mnk(3, 3, 2).spec_hash());
}

#[test]
fn canonical_json_sorts_keys_without_whitespace() {
    let v = json!({"b": 1, "a": {"d": [1, 2], "c": "x"}});
    assert_eq!(canonical_json(&v), r#"{"a":{"c":"x","d":[1,2]},"b":1}"#);
}

#[test]
fn invalid_variants_are_rejected() {
    for v in [
        Variant::default().with_param("k", 0),
        Variant::default().with_param("m", 65),
        Variant::default().with_param("q", 3),
        Variant::preset("nope"),
    ] {
        assert!(Game::from_json(MNK, &v).is_err(), "{v:?} accepted");
    }
}

#[test]
fn invalid_specs_are_rejected() {
    let base: serde_json::Value = serde_json::from_str(MNK).unwrap();
    type Mutation = Box<dyn Fn(&mut serde_json::Value)>;
    let cases: Vec<(&str, Mutation)> = vec![
        ("unknown field", Box::new(|v| v["bogus"] = json!(1))),
        ("bad version", Box::new(|v| v["spec_version"] = json!("9"))),
        (
            "unknown action in phase",
            Box::new(|v| v["turn"]["phases"][0]["actions"] = json!(["jump"])),
        ),
        (
            "unknown arg",
            Box::new(|v| v["actions"][0]["precondition"] = json!([{"cell_empty": {"arg": "x"}}])),
        ),
        (
            "unknown piece",
            Box::new(|v| v["actions"][0]["effects"][0]["place"]["piece"] = json!("rook")),
        ),
        (
            "unknown param",
            Box::new(|v| v["components"]["board"]["grid"]["rows"] = json!({"param": "zz"})),
        ),
        (
            "reserved action id",
            Box::new(|v| v["actions"][0]["id"] = json!("chance")),
        ),
        (
            "default out of range",
            Box::new(|v| v["parameters"][0]["default"] = json!(100)),
        ),
        (
            "non-constant board size",
            Box::new(|v| v["components"]["board"]["grid"]["rows"] = json!("move_count")),
        ),
        (
            "bad player count",
            Box::new(|v| v["players"] = json!({"min": 3, "max": 2})),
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

#[test]
fn exact_line_rejects_overlines() {
    let mut v: serde_json::Value = serde_json::from_str(MNK).unwrap();
    v["termination"]["rules"][0]["when"]["line"]["exact"] = json!(true);
    let g = Game::from_json(
        &v.to_string(),
        &Variant::default()
            .with_param("m", 3)
            .with_param("n", 7)
            .with_param("k", 3),
    )
    .unwrap();
    // X: (0,0) (0,1) (0,3) (0,4) then (0,2) -> five in a row, not exactly three.
    let s = play_rc(
        &g,
        &[
            (0, 0),
            (2, 0),
            (0, 1),
            (2, 2),
            (0, 3),
            (2, 4),
            (0, 4),
            (2, 6),
            (0, 2),
        ],
    );
    assert!(!s.is_terminal());
}

#[test]
fn move_json_contract() {
    let m: Move = serde_json::from_str(r#"{"action":"place","args":{"cell":112}}"#).unwrap();
    assert_eq!(m, place(112));
    assert_eq!(m.to_json(), r#"{"action":"place","args":{"cell":112}}"#);
    // `args` may be omitted for argument-less actions.
    let m: Move = serde_json::from_str(r#"{"action":"roll"}"#).unwrap();
    assert_eq!(m.to_json(), r#"{"action":"roll","args":{}}"#);
    assert!(serde_json::from_str::<Move>(r#"{"action":"place","args":{"cell":"a"}}"#).is_err());
    assert!(serde_json::from_str::<Move>(r#"{"action":"place","args":{},"x":1}"#).is_err());
}

#[test]
fn state_json_contract() {
    let g = mnk(3, 3, 3);
    let s = State::new(&g, 9, 2).unwrap().apply(&place(4)).unwrap();
    let v: serde_json::Value = serde_json::from_str(&s.to_json()).unwrap();
    assert_eq!(v["current_player"], json!(1));
    assert_eq!(v["terminal"], json!(false));
    assert_eq!(v["returns"], json!(null));
    assert_eq!(v["board"]["rows"], json!(3));
    assert_eq!(v["board"]["cols"], json!(3));
    assert_eq!(
        v["board"]["cells"][4],
        json!({"piece": "stone", "owner": 0})
    );
    assert_eq!(v["board"]["cells"][0], json!(null));
    assert_eq!(v["spec_hash"], json!(g.spec_hash()));

    let end = play_rc(&g, &[(0, 0), (1, 0), (0, 1), (1, 1), (0, 2)]);
    let v: serde_json::Value = serde_json::from_str(&end.to_json()).unwrap();
    assert_eq!(v["current_player"], json!(null));
    assert_eq!(v["terminal"], json!(true));
    assert_eq!(v["winner"], json!(0));
    assert_eq!(v["returns"], json!([1, -1]));
    assert_eq!(State::from_json(&g, &end.to_json()).unwrap(), end);
    // A state of another variant is rejected.
    assert!(State::from_json(&mnk(3, 3, 2), &end.to_json()).is_err());
}
