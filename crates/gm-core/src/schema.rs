//! JSON Schema of the Rule Spec.

use crate::spec::RuleSpec;

/// Path of the committed schema, relative to the repository root.
pub const SCHEMA_PATH: &str = "games/schema/rule-spec.v0.json";

/// The Rule Spec v0 JSON Schema, pretty-printed with a trailing newline.
pub fn rule_spec_schema_json() -> String {
    let schema = schemars::schema_for!(RuleSpec);
    let mut s = serde_json::to_string_pretty(&schema).expect("schema serialization cannot fail");
    s.push('\n');
    s
}
