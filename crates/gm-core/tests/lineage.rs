//! Family tree: `games/lineage.json` matches the specs, presets, variants and families.

use gm_core::RuleSpec;
use gm_core::lineage::{
    EdgeKind, Families, Family, LINEAGE_PATH, LineageGraph, LineageSource, NodeKind, build,
};
use gm_core::spec::Lineage;

fn repo_root() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn repo_graph() -> LineageGraph {
    let src = LineageSource::load(&repo_root()).unwrap();
    src.variant_specs().unwrap();
    build(&src).unwrap()
}

#[test]
fn committed_lineage_is_up_to_date() {
    let committed = std::fs::read_to_string(repo_root().join(LINEAGE_PATH)).expect(
        "games/lineage.json missing; run `cargo run -p gm-cli -- lineage --out games/lineage.json`",
    );
    assert!(
        committed == repo_graph().to_json_pretty(),
        "{LINEAGE_PATH} is stale; regenerate with `cargo run -p gm-cli -- lineage --out {LINEAGE_PATH}`"
    );
}

#[test]
fn every_spec_and_preset_is_a_node_and_specs_have_lineage() {
    let g = repo_graph();
    let src = LineageSource::load(&repo_root()).unwrap();
    assert!(!src.specs.is_empty());
    for (path, spec) in &src.specs {
        let node = g.nodes.iter().find(|n| n.id == spec.id).unwrap();
        assert_eq!(node.kind, NodeKind::Game);
        assert_eq!(node.spec.as_deref(), Some(path.as_str()));
        assert!(
            spec.lineage.is_some(),
            "{path}: add a `lineage` (variant_of / combines / relation_note)"
        );
        for p in spec.presets.keys() {
            let id = format!("{}/{p}", spec.id);
            assert!(
                g.edges
                    .iter()
                    .any(|e| e.from == id && e.to == spec.id && e.kind == EdgeKind::VariantOf)
            );
        }
    }
    for (path, d) in &src.variants {
        let node = g.nodes.iter().find(|n| n.id == d.id).unwrap();
        assert_eq!(node.kind, NodeKind::Variant);
        assert_eq!(node.spec.as_deref(), Some(path.as_str()));
    }
}

#[test]
fn json_shape_is_nodes_and_edges() {
    let v: serde_json::Value = serde_json::from_str(&repo_graph().to_json_pretty()).unwrap();
    for n in v["nodes"].as_array().unwrap() {
        assert!(n["id"].is_string() && n["name"].is_string());
    }
    for e in v["edges"].as_array().unwrap() {
        assert!(e["from"].is_string() && e["to"].is_string());
        assert!(matches!(
            e["kind"].as_str(),
            Some("variant_of" | "combines")
        ));
    }
}

#[test]
fn lineage_does_not_change_the_hash() {
    let text = include_str!("../../../games/mnk/spec.json");
    let mut spec: RuleSpec = serde_json::from_str(text).unwrap();
    let with = gm_core::spec_hash(&spec);
    spec.lineage = None;
    assert_eq!(with, gm_core::spec_hash(&spec));
    // Pinned hash of tic-tac-toe (ADR 0002/0004): unchanged by adding `lineage`.
    let t = gm_core::Game::from_json(text, &gm_core::Variant::preset("tictactoe")).unwrap();
    assert_eq!(
        t.spec_hash(),
        "f6039692d93e9e6c06f5089ba58f6237f524a3941e5985279010d08debbe7a2a"
    );
}

fn family(id: &str, variant_of: Option<&str>, combines: &[&str]) -> Family {
    Family {
        id: id.into(),
        name: id.into(),
        note: String::new(),
        lineage: Some(Lineage {
            variant_of: variant_of.map(Into::into),
            combines: combines.iter().map(|s| s.to_string()).collect(),
            relation_note: String::new(),
        }),
    }
}

fn graph_of(fams: Vec<Family>) -> Result<LineageGraph, gm_core::SpecError> {
    build(&LineageSource {
        families: Families { families: fams },
        ..Default::default()
    })
}

#[test]
fn variants_and_combinations() {
    let g = graph_of(vec![
        family("c", None, &[]),
        family("a", Some("c"), &[]),
        family("b", Some("c"), &[]),
        family("e", None, &[]),
        family("f", None, &[]),
        family("d", None, &["e", "f"]),
    ])
    .unwrap();
    let ids: Vec<&str> = g.nodes.iter().map(|n| n.id.as_str()).collect();
    assert_eq!(ids, ["a", "b", "c", "d", "e", "f"]);
    let edges: Vec<(&str, &str, EdgeKind)> = g
        .edges
        .iter()
        .map(|e| (e.from.as_str(), e.to.as_str(), e.kind))
        .collect();
    assert_eq!(
        edges,
        [
            ("a", "c", EdgeKind::VariantOf),
            ("b", "c", EdgeKind::VariantOf),
            ("d", "e", EdgeKind::Combines),
            ("d", "f", EdgeKind::Combines),
        ]
    );
    let m = g.to_mermaid();
    assert!(m.starts_with("flowchart TD\n"));
    assert!(m.contains("c --> a\n") && m.contains("e -.->|kết hợp| d\n"));
}

#[test]
fn rejects_bad_graphs() {
    let cycle = graph_of(vec![
        family("a", Some("b"), &[]),
        family("b", Some("a"), &[]),
    ]);
    assert!(cycle.unwrap_err().message.contains("cycle"));
    let unknown = graph_of(vec![family("a", Some("zzz"), &[])]);
    assert!(unknown.unwrap_err().message.contains("unknown node `zzz`"));
    let dup = graph_of(vec![family("a", None, &[]), family("a", None, &[])]);
    assert!(dup.unwrap_err().message.contains("duplicate"));
    let own = graph_of(vec![family("a", Some("a"), &[])]);
    assert!(own.is_err());
}
