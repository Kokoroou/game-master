//! Structural variants: diffs on a Rule Spec.
//!
//! A [`SpecDiff`] names a base spec and lists operations on its JSON, in the spirit of RFC 6902
//! (JSON Patch) but with *id selectors*: inside an array, the path segment `@place` selects the
//! element whose `id` is `"place"` (or, for elements without `id`, whose `name` is `"place"`),
//! so a diff keeps working when actions, phases, fields or rules are reordered or added in the
//! base. Applying a diff yields a full spec that is checked like any other (serde schema with
//! `deny_unknown_fields`, compilation with the default variant and every preset), and its content
//! hash is computed from the resolved result as usual. See `docs/adr/0006-structural-variants.md`.

use std::collections::BTreeSet;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::SpecError;
use crate::game::Game;
use crate::spec::{Lineage, RuleSpec};
use crate::variant::{Variant, spec_hash};

/// The only diff format version understood by this engine.
pub const DIFF_VERSION: &str = "0";

/// Top-level spec keys carried by the diff header instead of operations.
const HEADER_KEYS: [&str; 4] = ["id", "name", "description", "lineage"];

/// A structural variant: a base spec id plus operations on the base spec's JSON.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SpecDiff {
    /// Diff format version; must be `"0"`.
    pub diff_version: String,
    /// Id of the resulting spec (e.g. `"mnk-exact"`).
    pub id: String,
    /// Human-readable name of the resulting spec.
    pub name: String,
    /// Description of the resulting spec; empty keeps the base description.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// Id of the base spec.
    pub base: String,
    /// Optional pin: content hash ([`spec_hash`]) of the base spec as written (unresolved). When
    /// set, applying to a different base is an error.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_hash: Option<String>,
    /// Short note on how the variant differs; becomes `lineage.relation_note`.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub relation_note: String,
    /// Operations, applied in order.
    pub ops: Vec<DiffOp>,
}

/// One operation. `path` is a JSON pointer (`/actions/@place/precondition/0`); in arrays a
/// segment is an index, `-` (end of array, `add` only) or `@key` (id selector).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum DiffOp {
    /// Insert into an array (at an index, before the element an `@key` selects, or at `-`) or add
    /// a new object key (error if it exists).
    Add { path: String, value: Value },
    /// Remove an existing array element or object key.
    Remove { path: String },
    /// Replace an existing value.
    Replace { path: String, value: Value },
    /// Fail unless the value at `path` equals `value` (guards against base drift).
    Test { path: String, value: Value },
}

impl DiffOp {
    pub fn path(&self) -> &str {
        match self {
            DiffOp::Add { path, .. }
            | DiffOp::Remove { path }
            | DiffOp::Replace { path, .. }
            | DiffOp::Test { path, .. } => path,
        }
    }
}

impl SpecDiff {
    /// Parses a diff from JSON.
    pub fn from_json(json: &str) -> Result<SpecDiff, SpecError> {
        serde_json::from_str(json).map_err(|e| SpecError::new(format!("diff parse error: {e}")))
    }

    /// True if `json` looks like a diff (an object with `diff_version`) rather than a spec.
    pub fn is_diff_json(json: &str) -> bool {
        serde_json::from_str::<Value>(json)
            .ok()
            .and_then(|v| v.get("diff_version").cloned())
            .is_some()
    }
}

/// Applies `diff` to `base` and validates the result (schema, compilation with the default
/// variant and with every preset). The result has the diff's `id`, `name`, `description` (or
/// the base's when empty) and `lineage = {variant_of: base.id, relation_note}`.
pub fn apply_diff(base: &RuleSpec, diff: &SpecDiff) -> Result<RuleSpec, SpecError> {
    if diff.diff_version != DIFF_VERSION {
        return Err(SpecError::new(format!(
            "unsupported diff_version `{}` (expected `{DIFF_VERSION}`)",
            diff.diff_version
        )));
    }
    if diff.base != base.id {
        return Err(SpecError::new(format!(
            "diff `{}` is for base `{}`, not `{}`",
            diff.id, diff.base, base.id
        )));
    }
    if let Some(h) = &diff.base_hash {
        let actual = spec_hash(base);
        if *h != actual {
            return Err(SpecError::new(format!(
                "diff `{}`: base hash mismatch (pinned {h}, base is {actual})",
                diff.id
            )));
        }
    }
    let mut value = serde_json::to_value(base).expect("spec serialization cannot fail");
    for (i, op) in diff.ops.iter().enumerate() {
        apply_op(&mut value, op).map_err(|e| e.context(&format!("op {i} `{}`", op.path())))?;
    }
    let mut spec: RuleSpec = serde_json::from_value(value)
        .map_err(|e| SpecError::new(format!("diff `{}`: result is invalid: {e}", diff.id)))?;
    spec.id = diff.id.clone();
    spec.name = diff.name.clone();
    if !diff.description.is_empty() {
        spec.description = diff.description.clone();
    }
    spec.lineage = Some(Lineage {
        variant_of: Some(base.id.clone()),
        combines: Vec::new(),
        relation_note: diff.relation_note.clone(),
    });
    validate(&spec).map_err(|e| e.context(&format!("diff `{}`", diff.id)))?;
    Ok(spec)
}

/// Compiles `spec` with the default variant and with every preset.
pub fn validate(spec: &RuleSpec) -> Result<(), SpecError> {
    Game::new(spec, &Variant::default())?;
    for p in spec.presets.keys() {
        Game::new(spec, &Variant::preset(p)).map_err(|e| e.context(&format!("preset `{p}`")))?;
    }
    Ok(())
}

/// Builds the diff that turns `from` into `to` (header from `to`). Applying it to `from` gives
/// `to` up to `lineage`.
pub fn make_diff(from: &RuleSpec, to: &RuleSpec) -> SpecDiff {
    SpecDiff {
        diff_version: DIFF_VERSION.to_string(),
        id: to.id.clone(),
        name: to.name.clone(),
        description: to.description.clone(),
        base: from.id.clone(),
        base_hash: Some(spec_hash(from)),
        relation_note: to
            .lineage
            .as_ref()
            .map(|l| l.relation_note.clone())
            .unwrap_or_default(),
        ops: diff_specs(from, to),
    }
}

/// Operations turning `from` into `to`, ignoring the header keys (`id`, `name`,
/// `description`, `lineage`). Arrays whose elements all carry a unique `id` (or `name`) are
/// compared by key and addressed with `@key` selectors.
pub fn diff_specs(from: &RuleSpec, to: &RuleSpec) -> Vec<DiffOp> {
    let mut a = serde_json::to_value(from).expect("spec serialization cannot fail");
    let mut b = serde_json::to_value(to).expect("spec serialization cannot fail");
    for v in [&mut a, &mut b] {
        if let Value::Object(m) = v {
            for k in HEADER_KEYS {
                m.remove(k);
            }
        }
    }
    let mut ops = Vec::new();
    diff_value(&a, &b, "", &mut ops);
    ops
}

// ---------------------------------------------------------------------------------------------
// Diff computation
// ---------------------------------------------------------------------------------------------

fn escape(seg: &str) -> String {
    seg.replace('~', "~0").replace('/', "~1")
}

fn diff_value(a: &Value, b: &Value, path: &str, ops: &mut Vec<DiffOp>) {
    if a == b {
        return;
    }
    match (a, b) {
        (Value::Object(ma), Value::Object(mb)) => {
            for k in ma.keys() {
                if !mb.contains_key(k) {
                    ops.push(DiffOp::Remove {
                        path: format!("{path}/{}", escape(k)),
                    });
                }
            }
            for (k, vb) in mb {
                let p = format!("{path}/{}", escape(k));
                match ma.get(k) {
                    Some(va) => diff_value(va, vb, &p, ops),
                    None => ops.push(DiffOp::Add {
                        path: p,
                        value: vb.clone(),
                    }),
                }
            }
        }
        (Value::Array(xa), Value::Array(xb)) => diff_array(xa, xb, path, ops),
        _ => ops.push(DiffOp::Replace {
            path: path.to_string(),
            value: b.clone(),
        }),
    }
}

/// The key field (`id` or `name`) shared by every element, if all keys are distinct strings.
fn array_key(xs: &[Value]) -> Option<(&'static str, Vec<&str>)> {
    for field in ["id", "name"] {
        let keys: Option<Vec<&str>> = xs.iter().map(|x| x.get(field)?.as_str()).collect();
        if let Some(keys) = keys {
            let distinct: BTreeSet<&str> = keys.iter().copied().collect();
            if distinct.len() == keys.len() {
                return Some((field, keys));
            }
        }
    }
    None
}

fn diff_array(xa: &[Value], xb: &[Value], path: &str, ops: &mut Vec<DiffOp>) {
    let replace = |ops: &mut Vec<DiffOp>| {
        ops.push(DiffOp::Replace {
            path: path.to_string(),
            value: Value::Array(xb.to_vec()),
        })
    };
    let keyed = match (array_key(xa), array_key(xb)) {
        (Some((fa, ka)), Some((fb, kb))) if fa == fb && (fa == "id" || !has_any_id(xa, xb)) => {
            Some((ka, kb))
        }
        _ => None,
    };
    let Some((ka, kb)) = keyed else {
        if xa.len() == xb.len() {
            for (i, (va, vb)) in xa.iter().zip(xb).enumerate() {
                diff_value(va, vb, &format!("{path}/{i}"), ops);
            }
            return;
        }
        // Pure insertion or removal of a run (common prefix and suffix kept).
        let short = xa.len().min(xb.len());
        let pre = (0..short).take_while(|&i| xa[i] == xb[i]).count();
        let suf = (0..short - pre)
            .take_while(|&i| xa[xa.len() - 1 - i] == xb[xb.len() - 1 - i])
            .count();
        if pre + suf == xa.len() {
            for (i, v) in xb.iter().enumerate().take(xb.len() - suf).skip(pre) {
                ops.push(DiffOp::Add {
                    path: format!("{path}/{i}"),
                    value: v.clone(),
                });
            }
        } else if pre + suf == xb.len() {
            for i in (pre..xa.len() - suf).rev() {
                ops.push(DiffOp::Remove {
                    path: format!("{path}/{i}"),
                });
            }
        } else {
            replace(ops);
        }
        return;
    };
    // Common keys must keep their relative order; otherwise replace the whole array.
    let common_a: Vec<&str> = ka.iter().copied().filter(|k| kb.contains(k)).collect();
    let common_b: Vec<&str> = kb.iter().copied().filter(|k| ka.contains(k)).collect();
    if common_a != common_b {
        replace(ops);
        return;
    }
    for k in &ka {
        if !kb.contains(k) {
            ops.push(DiffOp::Remove {
                path: format!("{path}/@{}", escape(k)),
            });
        }
    }
    for (i, k) in kb.iter().enumerate() {
        if let Some(j) = ka.iter().position(|x| x == k) {
            diff_value(&xa[j], &xb[i], &format!("{path}/@{}", escape(k)), ops);
        }
    }
    // After removals the array holds the common elements in order; inserting the new ones at
    // their final indices, ascending, yields `xb`.
    for (i, k) in kb.iter().enumerate() {
        if !ka.contains(k) {
            ops.push(DiffOp::Add {
                path: format!("{path}/{i}"),
                value: xb[i].clone(),
            });
        }
    }
}

/// True if some element of either array has an `id` (then `name` keys are not unambiguous
/// selectors, see [`select`]).
fn has_any_id(xa: &[Value], xb: &[Value]) -> bool {
    xa.iter().chain(xb).any(|x| x.get("id").is_some())
}

// ---------------------------------------------------------------------------------------------
// Diff application
// ---------------------------------------------------------------------------------------------

fn parse_path(path: &str) -> Result<Vec<String>, SpecError> {
    if path.is_empty() {
        return Ok(Vec::new());
    }
    let rest = path
        .strip_prefix('/')
        .ok_or_else(|| SpecError::new("path must start with `/`"))?;
    Ok(rest
        .split('/')
        .map(|s| s.replace("~1", "/").replace("~0", "~"))
        .collect())
}

/// Index of the array element selected by `seg` (an index or `@key`).
fn select(xs: &[Value], seg: &str) -> Result<usize, SpecError> {
    if let Some(key) = seg.strip_prefix('@') {
        let matches = |x: &Value| match x.get("id") {
            Some(id) => id.as_str() == Some(key),
            None => x.get("name").and_then(Value::as_str) == Some(key),
        };
        let found: Vec<usize> = (0..xs.len()).filter(|&i| matches(&xs[i])).collect();
        return match found.as_slice() {
            [i] => Ok(*i),
            [] => Err(SpecError::new(format!("no element with id `{key}`"))),
            _ => Err(SpecError::new(format!("several elements with id `{key}`"))),
        };
    }
    let i: usize = seg
        .parse()
        .map_err(|_| SpecError::new(format!("`{seg}` is not an array index or `@id`")))?;
    if i >= xs.len() {
        return Err(SpecError::new(format!("index {i} out of range")));
    }
    Ok(i)
}

fn walk<'a>(mut v: &'a mut Value, segs: &[String]) -> Result<&'a mut Value, SpecError> {
    for seg in segs {
        v = match v {
            Value::Object(m) => m
                .get_mut(seg)
                .ok_or_else(|| SpecError::new(format!("no key `{seg}`")))?,
            Value::Array(xs) => {
                let i = select(xs, seg)?;
                &mut xs[i]
            }
            _ => {
                return Err(SpecError::new(format!(
                    "cannot index a scalar with `{seg}`"
                )));
            }
        };
    }
    Ok(v)
}

fn apply_op(root: &mut Value, op: &DiffOp) -> Result<(), SpecError> {
    let segs = parse_path(op.path())?;
    if let DiffOp::Test { value, .. } = op {
        let actual = walk(root, &segs)?;
        if actual != value {
            return Err(SpecError::new(format!("test failed: found {actual}")));
        }
        return Ok(());
    }
    let Some((last, parent_segs)) = segs.split_last() else {
        return match op {
            DiffOp::Replace { value, .. } => {
                *root = value.clone();
                Ok(())
            }
            _ => Err(SpecError::new(
                "only `replace` and `test` may target the root",
            )),
        };
    };
    let parent = walk(root, parent_segs)?;
    match (parent, op) {
        (Value::Object(m), DiffOp::Add { value, .. }) => {
            if m.contains_key(last) {
                return Err(SpecError::new(format!("key `{last}` already exists")));
            }
            m.insert(last.clone(), value.clone());
        }
        (Value::Object(m), DiffOp::Remove { .. }) => {
            m.remove(last)
                .ok_or_else(|| SpecError::new(format!("no key `{last}`")))?;
        }
        (Value::Object(m), DiffOp::Replace { value, .. }) => {
            let slot = m
                .get_mut(last)
                .ok_or_else(|| SpecError::new(format!("no key `{last}`")))?;
            *slot = value.clone();
        }
        (Value::Array(xs), DiffOp::Add { value, .. }) => {
            let i = if last == "-" {
                xs.len()
            } else if last.starts_with('@') {
                select(xs, last)?
            } else {
                let i: usize = last
                    .parse()
                    .map_err(|_| SpecError::new(format!("`{last}` is not an array index")))?;
                if i > xs.len() {
                    return Err(SpecError::new(format!("index {i} out of range")));
                }
                i
            };
            xs.insert(i, value.clone());
        }
        (Value::Array(xs), DiffOp::Remove { .. }) => {
            let i = select(xs, last)?;
            xs.remove(i);
        }
        (Value::Array(xs), DiffOp::Replace { value, .. }) => {
            let i = select(xs, last)?;
            xs[i] = value.clone();
        }
        _ => return Err(SpecError::new("parent is not an object or array")),
    }
    Ok(())
}
