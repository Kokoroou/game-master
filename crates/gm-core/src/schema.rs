//! JSON Schemas of the Rule Spec, structural variant diffs and reference suites.

use crate::diff::SpecDiff;
use crate::reftest::RefSuite;
use crate::spec::RuleSpec;

/// Path of the committed schema, relative to the repository root.
pub const SCHEMA_PATH: &str = "games/schema/rule-spec.v0.json";
/// Path of the committed structural variant (diff) schema.
pub const DIFF_SCHEMA_PATH: &str = "games/schema/spec-diff.v0.json";
/// Path of the committed reference suite schema.
pub const REF_SCHEMA_PATH: &str = "games/schema/ref-suite.v0.json";

fn pretty(schema: schemars::Schema) -> String {
    let mut s = serde_json::to_string_pretty(&schema).expect("schema serialization cannot fail");
    s.push('\n');
    s
}

/// The Rule Spec v0 JSON Schema, pretty-printed with a trailing newline.
pub fn rule_spec_schema_json() -> String {
    pretty(schemars::schema_for!(RuleSpec))
}

/// The structural variant (diff) v0 JSON Schema.
pub fn spec_diff_schema_json() -> String {
    pretty(schemars::schema_for!(SpecDiff))
}

/// The reference suite v0 JSON Schema.
pub fn ref_suite_schema_json() -> String {
    pretty(schemars::schema_for!(RefSuite))
}
