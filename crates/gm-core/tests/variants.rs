//! Structural variants (diffs on a spec) and the hand-written reference suites.

use gm_core::diff::{DiffOp, SpecDiff, apply_diff, diff_specs, make_diff};
use gm_core::lineage::LineageSource;
use gm_core::reftest::RefSuite;
use gm_core::schema::{
    DIFF_SCHEMA_PATH, REF_SCHEMA_PATH, ref_suite_schema_json, spec_diff_schema_json,
};
use gm_core::{Game, RuleSpec, Variant, spec_hash};
use serde_json::json;

fn repo_root() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn source() -> LineageSource {
    LineageSource::load(&repo_root()).unwrap()
}

fn base(src: &LineageSource, id: &str) -> RuleSpec {
    src.specs
        .iter()
        .find(|(_, s)| s.id == id)
        .unwrap()
        .1
        .clone()
}

fn mnk() -> RuleSpec {
    serde_json::from_str(include_str!("../../../games/mnk/spec.json")).unwrap()
}

fn diff(ops: serde_json::Value) -> SpecDiff {
    serde_json::from_value(json!({
        "diff_version": "0", "id": "t", "name": "T", "base": "mnk", "ops": ops
    }))
    .unwrap()
}

#[test]
fn committed_diff_and_ref_schemas_are_up_to_date() {
    for (path, fresh) in [
        (DIFF_SCHEMA_PATH, spec_diff_schema_json()),
        (REF_SCHEMA_PATH, ref_suite_schema_json()),
    ] {
        let committed = std::fs::read_to_string(repo_root().join(path)).unwrap();
        assert!(
            committed == fresh,
            "{path} is stale; regenerate with `gm schema --kind ... --out {path}`"
        );
    }
}

#[test]
fn every_variant_applies_and_changes_the_rules() {
    let src = source();
    let resolved = src.variant_specs().unwrap();
    assert!(resolved.len() >= 10, "the GĐ2 bench has 10 variants");
    for ((path, d), (_, spec)) in src.variants.iter().zip(&resolved) {
        let b = base(&src, &d.base);
        assert_eq!(spec.id, d.id, "{path}");
        assert_eq!(
            spec.lineage.as_ref().unwrap().variant_of.as_deref(),
            Some(b.id.as_str())
        );
        let g = Game::new(spec, &Variant::default()).unwrap();
        let gb = Game::new(&b, &Variant::default()).unwrap();
        assert_ne!(g.spec_hash(), gb.spec_hash(), "{path}");
    }
}

#[test]
fn make_diff_round_trips_and_uses_id_selectors() {
    let src = source();
    for (path, v) in src.variant_specs().unwrap() {
        let b = base(
            &src,
            &v.lineage.as_ref().unwrap().variant_of.clone().unwrap(),
        );
        let d = make_diff(&b, &v);
        assert_eq!(apply_diff(&b, &d).unwrap(), v, "{path}");
        // A diff survives a JSON round trip.
        let again: SpecDiff = serde_json::from_str(&serde_json::to_string(&d).unwrap()).unwrap();
        assert_eq!(again, d);
    }
    // Any spec into any other, bases and variants alike (up to `lineage`).
    let mut all: Vec<RuleSpec> = src.specs.iter().map(|(_, s)| s.clone()).collect();
    all.extend(src.variant_specs().unwrap().into_iter().map(|(_, s)| s));
    for a in &all {
        for b in &all {
            let mut got = apply_diff(a, &make_diff(a, b)).unwrap();
            let mut want = b.clone();
            got.lineage = None;
            want.lineage = None;
            assert_eq!(got, want, "{} -> {}", a.id, b.id);
        }
    }
    let center: SpecDiff = SpecDiff::from_json(
        &std::fs::read_to_string(repo_root().join("games/mnk/variants/mnk-center-first.json"))
            .unwrap(),
    )
    .unwrap();
    let v = apply_diff(&mnk(), &center).unwrap();
    let ops = diff_specs(&mnk(), &v);
    assert_eq!(ops.len(), 1);
    assert!(
        matches!(&ops[0], DiffOp::Add { path, .. } if path == "/actions/@place/precondition/1")
    );
}

#[test]
fn diff_of_identical_specs_is_empty() {
    assert!(diff_specs(&mnk(), &mnk()).is_empty());
}

#[test]
fn keyed_arrays_add_remove_and_keep_order() {
    let with = |ids: &[&str]| {
        let mut s = mnk();
        let place = s.actions[0].clone();
        s.actions = ids
            .iter()
            .map(|id| {
                let mut a = place.clone();
                a.id = id.to_string();
                a
            })
            .collect();
        s.turn.phases[0].actions = ids.iter().map(|s| s.to_string()).collect();
        s
    };
    let from = with(&["place", "mark"]);
    let to = with(&["alpha", "place"]);
    let ops = diff_specs(&from, &to);
    assert!(
        ops.iter()
            .any(|o| matches!(o, DiffOp::Remove { path } if path == "/actions/@mark"))
    );
    assert!(
        ops.iter()
            .any(|o| matches!(o, DiffOp::Add { path, .. } if path == "/actions/0"))
    );
    assert_eq!(
        apply_diff(&from, &make_diff(&from, &to)).unwrap().actions,
        to.actions
    );
    // Reordering common elements falls back to replacing the array.
    let swapped = with(&["mark", "place"]);
    let ops = diff_specs(&from, &swapped);
    assert!(ops.iter().any(|o| o.path() == "/actions"));
    assert_eq!(
        apply_diff(&from, &make_diff(&from, &swapped))
            .unwrap()
            .actions,
        swapped.actions
    );
}

#[test]
fn id_selectors_survive_reordering_of_the_base() {
    let src = source();
    let mut ludo = base(&src, "ludo");
    let d = src
        .variants
        .iter()
        .find(|(_, d)| d.id == "ludo-retreat")
        .unwrap()
        .1
        .clone();
    let expected = apply_diff(&ludo, &d).unwrap();
    ludo.actions.reverse();
    let reordered = apply_diff(&ludo, &d).unwrap();
    assert!(reordered.actions.iter().any(|a| a.id == "retreat"));
    assert_eq!(reordered.actions.len(), expected.actions.len());
}

#[test]
fn apply_rejects_bad_diffs() {
    let m = mnk();
    let err = |ops: serde_json::Value| apply_diff(&m, &diff(ops)).unwrap_err().message;
    assert!(err(json!([{"op": "remove", "path": "/actions/@nope"}])).contains("no element"));
    assert!(err(json!([{"op": "replace", "path": "/nope", "value": 1}])).contains("no key"));
    assert!(err(json!([{"op": "add", "path": "/turn/order", "value": "x"}])).contains("already"));
    assert!(err(json!([{"op": "test", "path": "/scoring/win", "value": 5}])).contains("test"));
    // Schema: unknown field in the result.
    assert!(err(json!([{"op": "add", "path": "/turn/speed", "value": 1}])).contains("invalid"));
    // Compilation: unknown phase reference.
    assert!(
        err(json!([{"op": "replace", "path": "/turn/phases/@main/actions/0", "value": "jump"}]))
            .contains("jump")
    );
    let mut wrong_base = diff(json!([]));
    wrong_base.base = "ludo".into();
    assert!(apply_diff(&m, &wrong_base).is_err());
    let mut pinned = diff(json!([]));
    pinned.base_hash = Some("00".repeat(32));
    assert!(
        apply_diff(&m, &pinned)
            .unwrap_err()
            .message
            .contains("hash")
    );
    pinned.base_hash = Some(spec_hash(&m));
    let same = apply_diff(&m, &pinned).unwrap();
    assert_eq!(same.actions, m.actions);
    assert_eq!(same.id, "t");
}

#[test]
fn every_variant_has_a_reference_suite_that_passes_and_discriminates() {
    let src = source();
    let resolved = src.variant_specs().unwrap();
    for ((path, d), (_, spec)) in src.variants.iter().zip(&resolved) {
        let ref_path = repo_root().join(path.replace(".json", ".ref.json"));
        let text = std::fs::read_to_string(&ref_path)
            .unwrap_or_else(|_| panic!("{path}: missing reference suite"));
        let suite = RefSuite::from_json(&text).unwrap();
        assert_eq!(suite.variant, d.id);
        assert_eq!(suite.base, d.base);
        assert!(suite.cases.len() >= 2, "{path}: write at least 2 cases");
        assert!(!suite.rule_text.trim().is_empty());
        let r = suite.run(spec);
        assert!(r.ok(), "{path}: {:?}", r.failed);
        // The suite must tell the variant from its base game.
        let on_base = suite.run(&base(&src, &d.base));
        assert!(
            !on_base.ok(),
            "{path}: every case also passes on the base game"
        );
    }
}
