//! Game Master MCP server: play any built-in game through MCP tools.
//!
//! - [`analyze`]: bounded seeded balance analysis of a variant, for `analyze_variant`.
//! - [`engine`]: session table and tool logic (plain Rust, testable without MCP).
//! - [`describe`]: human/LLM readable state text.
//! - [`explain`]: rule clauses generated from a spec, for `explain_rules`.
//! - [`server`]: the `rmcp` tool wrapper served over stdio by the `gm-mcp` binary (feature
//!   `server`, on by default).

pub mod analyze;
pub mod describe;
pub mod engine;
pub mod explain;
#[cfg(feature = "server")]
pub mod server;
