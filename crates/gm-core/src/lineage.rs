//! Family tree of games: which game is a variant of which, which combines which.
//!
//! Sources, all data:
//! - `lineage` of every spec (`games/<id>/spec.json`), each preset of a spec (a variant of it),
//! - structural variants (`games/<id>/variants/*.json` except `*.ref.json` reference suites,
//!   a variant of their base),
//! - `games/families.json`: traditional games or families without a spec of their own, the
//!   non-hierarchical `relations` between nodes, and the `base_presets` (presets equal to the
//!   spec defaults, represented by the game node itself).
//!
//! The graph is written to `games/lineage.json` by `gm lineage --format json` (edges go from the
//! child or combined game to the parent or component; `related` edges have no direction) and can
//! be drawn with `--format mermaid`.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::diff::{SpecDiff, apply_diff};
use crate::error::SpecError;
use crate::spec::{Lineage, RuleSpec};

/// Path of the committed graph, relative to the repository root.
pub const LINEAGE_PATH: &str = "games/lineage.json";
/// Path of the families file, relative to the repository root.
pub const FAMILIES_PATH: &str = "games/families.json";

/// `games/families.json`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Families {
    pub families: Vec<Family>,
    /// Links between nodes that are not parent/child.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub relations: Vec<Relation>,
    /// `<spec id>/<preset>` of presets that equal the spec's parameter defaults (the base
    /// rules): no node or edge is emitted for them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub base_presets: Vec<String>,
}

/// A link between two related nodes (no hierarchy, `from`/`to` order carries no meaning).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Relation {
    pub from: String,
    pub to: String,
    /// What the two share and how they differ (shown to players).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
}

/// A game or game family without a spec in this repository.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Family {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lineage: Option<Lineage>,
}

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum NodeKind {
    /// A spec in `games/<id>/spec.json`.
    Game,
    /// A named preset (parameter variant) of a spec.
    Preset,
    /// A structural variant (diff on a spec).
    Variant,
    /// A traditional game or family without a spec here.
    Family,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct Node {
    pub id: String,
    pub name: String,
    pub kind: NodeKind,
    /// Repository path of the spec or diff file (forward slashes).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spec: Option<String>,
    /// Preset name within `spec` (preset nodes only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
}

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum EdgeKind {
    /// `from` is a variant of `to`.
    VariantOf,
    /// `from` combines `to` (one edge per component).
    Combines,
    /// `from` and `to` are related without hierarchy (not part of the cycle or parent checks).
    Related,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, JsonSchema)]
pub struct Edge {
    pub from: String,
    pub to: String,
    pub kind: EdgeKind,
    /// Only `related` edges carry a note.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
}

/// The family tree (a DAG): nodes sorted by id, edges by `(from, to, kind)`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct LineageGraph {
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
}

/// Everything the graph is built from.
#[derive(Debug, Clone, Default)]
pub struct LineageSource {
    pub families: Families,
    /// `(repo path, spec)`.
    pub specs: Vec<(String, RuleSpec)>,
    /// `(repo path, diff)`.
    pub variants: Vec<(String, SpecDiff)>,
}

impl LineageSource {
    /// Reads `games/families.json`, `games/*/spec.json` and `games/*/variants/*.json` under the
    /// repository root `root`. Directories are visited in name order.
    pub fn load(root: &Path) -> Result<LineageSource, SpecError> {
        let io = |p: &Path, e: std::io::Error| SpecError::new(format!("{}: {e}", p.display()));
        let games = root.join("games");
        let mut src = LineageSource::default();
        let fam = root.join(FAMILIES_PATH);
        if fam.exists() {
            let text = std::fs::read_to_string(&fam).map_err(|e| io(&fam, e))?;
            src.families = serde_json::from_str(&text)
                .map_err(|e| SpecError::new(format!("{FAMILIES_PATH}: {e}")))?;
        }
        for dir in sorted_dirs(&games).map_err(|e| io(&games, e))? {
            let name = dir
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            let spec_path = dir.join("spec.json");
            if spec_path.exists() {
                let text = std::fs::read_to_string(&spec_path).map_err(|e| io(&spec_path, e))?;
                let rel = format!("games/{name}/spec.json");
                let spec: RuleSpec = serde_json::from_str(&text)
                    .map_err(|e| SpecError::new(format!("{rel}: {e}")))?;
                src.specs.push((rel, spec));
            }
            let vdir = dir.join("variants");
            if vdir.is_dir() {
                let mut files: Vec<PathBuf> = std::fs::read_dir(&vdir)
                    .map_err(|e| io(&vdir, e))?
                    .filter_map(|e| e.ok().map(|e| e.path()))
                    .filter(|p| p.extension().is_some_and(|x| x == "json"))
                    .filter(|p| !p.to_string_lossy().ends_with(".ref.json"))
                    .collect();
                files.sort();
                for f in files {
                    let file = f.file_name().unwrap_or_default().to_string_lossy();
                    let rel = format!("games/{name}/variants/{file}");
                    let text = std::fs::read_to_string(&f).map_err(|e| io(&f, e))?;
                    let diff = SpecDiff::from_json(&text).map_err(|e| e.context(&rel))?;
                    src.variants.push((rel, diff));
                }
            }
        }
        Ok(src)
    }

    /// Resolves every structural variant against its base spec (validating it).
    pub fn variant_specs(&self) -> Result<Vec<(String, RuleSpec)>, SpecError> {
        self.variants
            .iter()
            .map(|(path, d)| {
                let base = self
                    .specs
                    .iter()
                    .find(|(_, s)| s.id == d.base)
                    .ok_or_else(|| SpecError::new(format!("{path}: unknown base `{}`", d.base)))?;
                Ok((
                    path.clone(),
                    apply_diff(&base.1, d).map_err(|e| e.context(path))?,
                ))
            })
            .collect()
    }
}

fn sorted_dirs(p: &Path) -> std::io::Result<Vec<PathBuf>> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(p)?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.is_dir())
        .collect();
    v.sort();
    Ok(v)
}

fn push_lineage(edges: &mut Vec<Edge>, from: &str, l: &Option<Lineage>) {
    let Some(l) = l else { return };
    if let Some(p) = &l.variant_of {
        edges.push(Edge {
            from: from.to_string(),
            to: p.clone(),
            kind: EdgeKind::VariantOf,
            note: String::new(),
        });
    }
    for c in &l.combines {
        edges.push(Edge {
            from: from.to_string(),
            to: c.clone(),
            kind: EdgeKind::Combines,
            note: String::new(),
        });
    }
}

fn note(l: &Option<Lineage>) -> String {
    l.as_ref()
        .map(|l| l.relation_note.clone())
        .unwrap_or_default()
}

/// Checks that every `base_presets` entry names a preset equal to the spec defaults.
fn check_base_presets(src: &LineageSource) -> Result<BTreeSet<&str>, SpecError> {
    let mut base = BTreeSet::new();
    for id in &src.families.base_presets {
        let (spec, preset) = id
            .split_once('/')
            .and_then(|(sid, pname)| {
                let (_, s) = src.specs.iter().find(|(_, s)| s.id == sid)?;
                Some((s, s.presets.get(pname)?))
            })
            .ok_or_else(|| {
                SpecError::new(format!("lineage: base preset `{id}` names unknown preset"))
            })?;
        for (k, v) in &preset.params {
            if !spec
                .parameters
                .iter()
                .any(|p| p.name == *k && p.default == *v)
            {
                return Err(SpecError::new(format!(
                    "lineage: base preset `{id}`: `{k}` = {v} is not the default"
                )));
            }
        }
        base.insert(id.as_str());
    }
    Ok(base)
}

/// Builds and validates the graph: unique ids, every edge between known nodes, no node that is
/// a variant of more than one parent, no cycle among `variant_of`/`combines` edges, no
/// repeated relation (in either direction).
pub fn build(src: &LineageSource) -> Result<LineageGraph, SpecError> {
    let base_presets = check_base_presets(src)?;
    let mut nodes = Vec::new();
    let mut edges = Vec::new();
    for f in &src.families.families {
        nodes.push(Node {
            id: f.id.clone(),
            name: f.name.clone(),
            kind: NodeKind::Family,
            spec: None,
            preset: None,
            note: if f.note.is_empty() {
                note(&f.lineage)
            } else {
                f.note.clone()
            },
        });
        push_lineage(&mut edges, &f.id, &f.lineage);
    }
    for (path, s) in &src.specs {
        nodes.push(Node {
            id: s.id.clone(),
            name: s.name.clone(),
            kind: NodeKind::Game,
            spec: Some(path.clone()),
            preset: None,
            note: note(&s.lineage),
        });
        push_lineage(&mut edges, &s.id, &s.lineage);
        for (pname, p) in &s.presets {
            let id = format!("{}/{pname}", s.id);
            if base_presets.contains(id.as_str()) {
                continue;
            }
            nodes.push(Node {
                id: id.clone(),
                name: if p.description.is_empty() {
                    pname.clone()
                } else {
                    p.description.clone()
                },
                kind: NodeKind::Preset,
                spec: Some(path.clone()),
                preset: Some(pname.clone()),
                note: String::new(),
            });
            edges.push(Edge {
                from: id,
                to: s.id.clone(),
                kind: EdgeKind::VariantOf,
                note: String::new(),
            });
        }
    }
    for (path, d) in &src.variants {
        nodes.push(Node {
            id: d.id.clone(),
            name: d.name.clone(),
            kind: NodeKind::Variant,
            spec: Some(path.clone()),
            preset: None,
            note: d.relation_note.clone(),
        });
        edges.push(Edge {
            from: d.id.clone(),
            to: d.base.clone(),
            kind: EdgeKind::VariantOf,
            note: String::new(),
        });
    }

    for r in &src.families.relations {
        edges.push(Edge {
            from: r.from.clone(),
            to: r.to.clone(),
            kind: EdgeKind::Related,
            note: r.note.clone(),
        });
    }

    let mut ids = BTreeSet::new();
    for n in &nodes {
        if !ids.insert(n.id.as_str()) {
            return Err(SpecError::new(format!(
                "lineage: duplicate node id `{}`",
                n.id
            )));
        }
    }
    let mut parents: BTreeMap<&str, usize> = BTreeMap::new();
    let mut related: BTreeSet<(&str, &str)> = BTreeSet::new();
    for e in &edges {
        for end in [&e.from, &e.to] {
            if !ids.contains(end.as_str()) {
                return Err(SpecError::new(format!(
                    "lineage: edge {} -> {} names unknown node `{end}`",
                    e.from, e.to
                )));
            }
        }
        if e.from == e.to {
            return Err(SpecError::new(format!(
                "lineage: `{}` relates to itself",
                e.from
            )));
        }
        if e.kind == EdgeKind::VariantOf {
            *parents.entry(e.from.as_str()).or_default() += 1;
        }
        if e.kind == EdgeKind::Related {
            let (a, b) = (e.from.as_str(), e.to.as_str());
            if !related.insert((a.min(b), a.max(b))) {
                return Err(SpecError::new(format!(
                    "lineage: duplicate relation {a} -- {b}"
                )));
            }
        }
    }
    if let Some((id, _)) = parents.iter().find(|(_, n)| **n > 1) {
        return Err(SpecError::new(format!(
            "lineage: `{id}` is a variant of more than one game (use `combines`)"
        )));
    }
    check_acyclic(&ids, &edges)?;

    nodes.sort_by(|a, b| a.id.cmp(&b.id));
    edges.sort();
    edges.dedup();
    Ok(LineageGraph { nodes, edges })
}

fn check_acyclic(ids: &BTreeSet<&str>, edges: &[Edge]) -> Result<(), SpecError> {
    // Kahn's algorithm over BTree collections (deterministic).
    let mut indeg: BTreeMap<&str, usize> = ids.iter().map(|i| (*i, 0)).collect();
    let edges: Vec<&Edge> = edges
        .iter()
        .filter(|e| e.kind != EdgeKind::Related)
        .collect();
    for e in &edges {
        *indeg.get_mut(e.to.as_str()).expect("checked") += 1;
    }
    let mut ready: Vec<&str> = indeg
        .iter()
        .filter(|(_, d)| **d == 0)
        .map(|(i, _)| *i)
        .collect();
    let mut seen = 0;
    while let Some(n) = ready.pop() {
        seen += 1;
        for e in edges.iter().filter(|e| e.from == n) {
            let d = indeg.get_mut(e.to.as_str()).expect("checked");
            *d -= 1;
            if *d == 0 {
                ready.push(e.to.as_str());
            }
        }
    }
    if seen != ids.len() {
        return Err(SpecError::new("lineage: the relations form a cycle"));
    }
    Ok(())
}

impl LineageGraph {
    /// Pretty JSON with a trailing newline (the format of `games/lineage.json`).
    pub fn to_json_pretty(&self) -> String {
        let mut s = serde_json::to_string_pretty(self).expect("graph serialization cannot fail");
        s.push('\n');
        s
    }

    /// Mermaid flowchart, parents above children: `parent --> child` for variants,
    /// `component -.->|kết hợp| game` for combinations, `a -.- b` for relations.
    pub fn to_mermaid(&self) -> String {
        let mid = |id: &str| -> String {
            id.chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                .collect()
        };
        let mut out = String::from("flowchart TD\n");
        for n in &self.nodes {
            let label = n.name.replace('"', "'");
            let (open, close) = match n.kind {
                NodeKind::Game => ("[", "]"),
                NodeKind::Preset => ("([", "])"),
                NodeKind::Variant => ("[/", "/]"),
                NodeKind::Family => ("((", "))"),
            };
            out.push_str(&format!("  {}{open}\"{label}\"{close}\n", mid(&n.id)));
        }
        for e in &self.edges {
            let line = match e.kind {
                EdgeKind::VariantOf => format!("  {} --> {}\n", mid(&e.to), mid(&e.from)),
                EdgeKind::Combines => format!("  {} -.->|kết hợp| {}\n", mid(&e.to), mid(&e.from)),
                EdgeKind::Related => format!("  {} -.- {}\n", mid(&e.from), mid(&e.to)),
            };
            out.push_str(&line);
        }
        out
    }
}
