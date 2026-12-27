//! Parameter variants and spec content hashing.
//!
//! A variant is a preset name and/or explicit parameter overrides. Resolving a variant checks
//! every value against the parameter's declared type and range, substitutes all
//! `{"param": name}` expressions with integer literals and returns the *resolved* spec, whose
//! content hash identifies the exact rules a game was played with.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::error::SpecError;
use crate::spec::{IntExpr, RuleSpec, SPEC_VERSION};

/// A choice of preset and parameter overrides (applied after the preset).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Variant {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, i64>,
}

impl Variant {
    pub fn preset(name: &str) -> Variant {
        Variant {
            preset: Some(name.to_string()),
            params: BTreeMap::new(),
        }
    }

    pub fn with_param(mut self, name: &str, value: i64) -> Variant {
        self.params.insert(name.to_string(), value);
        self
    }
}

/// Canonical JSON: object keys sorted, no insignificant whitespace.
///
/// Rule specs contain only strings, integers, booleans, arrays and objects, so this matches
/// RFC 8785 (JCS) output for them.
pub fn canonical_json(value: &Value) -> String {
    // serde_json's `Map` is a `BTreeMap` (the `preserve_order` feature is not enabled), so
    // keys are already sorted; `to_string` emits no whitespace.
    serde_json::to_string(&sort_keys(value)).expect("serializing a Value cannot fail")
}

fn sort_keys(v: &Value) -> Value {
    match v {
        Value::Object(m) => {
            let sorted: BTreeMap<&String, Value> =
                m.iter().map(|(k, v)| (k, sort_keys(v))).collect();
            Value::Object(sorted.into_iter().map(|(k, v)| (k.clone(), v)).collect())
        }
        Value::Array(a) => Value::Array(a.iter().map(sort_keys).collect()),
        other => other.clone(),
    }
}

/// SHA-256 of the canonical form of `value`, lowercase hex.
pub fn json_hash(value: &Value) -> String {
    let digest = Sha256::digest(canonical_json(value).as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// SHA-256 of the canonical JSON of `spec` without its `lineage` metadata, lowercase hex.
pub fn spec_hash(spec: &RuleSpec) -> String {
    let mut value = serde_json::to_value(spec).expect("spec serialization cannot fail");
    if let Value::Object(map) = &mut value {
        map.remove("lineage");
    }
    json_hash(&value)
}

/// Validates parameters and applies `variant`, returning the resolved spec and the bound
/// parameter values. The resolved spec has no `{"param": ..}` references and no presets, and
/// each parameter's `default` is the bound value.
pub fn resolve(
    spec: &RuleSpec,
    variant: &Variant,
) -> Result<(RuleSpec, BTreeMap<String, i64>), SpecError> {
    if spec.spec_version != SPEC_VERSION {
        return Err(SpecError::new(format!(
            "unsupported spec_version `{}` (expected `{SPEC_VERSION}`)",
            spec.spec_version
        )));
    }
    let mut bound: BTreeMap<String, i64> = BTreeMap::new();
    for p in &spec.parameters {
        if p.min > p.max {
            return Err(SpecError::new(format!("parameter `{}`: min > max", p.name)));
        }
        if bound.insert(p.name.clone(), p.default).is_some() {
            return Err(SpecError::new(format!("duplicate parameter `{}`", p.name)));
        }
        check_range(spec, &p.name, p.default)?;
    }
    for (name, preset) in &spec.presets {
        for (k, v) in &preset.params {
            check_range(spec, k, *v).map_err(|e| e.context(&format!("preset `{name}`")))?;
        }
    }
    if let Some(name) = &variant.preset {
        let preset = spec
            .presets
            .get(name)
            .ok_or_else(|| SpecError::new(format!("unknown preset `{name}`")))?;
        for (k, v) in &preset.params {
            bound.insert(k.clone(), *v);
        }
    }
    for (k, v) in &variant.params {
        check_range(spec, k, *v)?;
        bound.insert(k.clone(), *v);
    }

    let mut value = serde_json::to_value(spec).expect("spec serialization cannot fail");
    if let Value::Object(map) = &mut value {
        map.remove("presets");
        map.remove("parameters");
    }
    substitute(&mut value, &bound)?;
    let mut resolved: RuleSpec = serde_json::from_value(value)
        .map_err(|e| SpecError::new(format!("resolved spec is invalid: {e}")))?;
    resolved.parameters = spec
        .parameters
        .iter()
        .map(|p| {
            let mut p = p.clone();
            p.default = bound[&p.name];
            p
        })
        .collect();
    Ok((resolved, bound))
}

fn check_range(spec: &RuleSpec, name: &str, value: i64) -> Result<(), SpecError> {
    let p = spec
        .parameters
        .iter()
        .find(|p| p.name == name)
        .ok_or_else(|| SpecError::new(format!("unknown parameter `{name}`")))?;
    if value < p.min || value > p.max {
        return Err(SpecError::new(format!(
            "parameter `{name}` = {value} is outside {}..={}",
            p.min, p.max
        )));
    }
    Ok(())
}

/// `e` with every `{"param": name}` replaced by its bound value.
pub(crate) fn bind_params(
    e: &IntExpr,
    bound: &BTreeMap<String, i64>,
) -> Result<IntExpr, SpecError> {
    let mut value = serde_json::to_value(e).expect("expression serialization cannot fail");
    substitute(&mut value, bound)?;
    serde_json::from_value(value).map_err(|e| SpecError::new(format!("bad expression: {e}")))
}

/// Replaces every `{"param": name}` object with the bound integer.
fn substitute(v: &mut Value, bound: &BTreeMap<String, i64>) -> Result<(), SpecError> {
    match v {
        Value::Object(map) => {
            if map.len() == 1
                && let Some(Value::String(name)) = map.get("param")
            {
                let value = *bound
                    .get(name)
                    .ok_or_else(|| SpecError::new(format!("unknown parameter `{name}`")))?;
                *v = Value::from(value);
                return Ok(());
            }
            for child in map.values_mut() {
                substitute(child, bound)?;
            }
        }
        Value::Array(a) => {
            for child in a {
                substitute(child, bound)?;
            }
        }
        _ => {}
    }
    Ok(())
}
