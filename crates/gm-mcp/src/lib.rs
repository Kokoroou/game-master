//! Game Master MCP server: play any built-in game through MCP tools.
//!
//! - [`engine`]: session table and tool logic (plain Rust, testable without MCP).
//! - [`describe`]: human/LLM readable state text.
//! - [`explain`]: rule clauses generated from a spec, for `explain_rules`.
//! - [`server`]: the `rmcp` tool wrapper served over stdio by the `gm-mcp` binary.

pub mod describe;
pub mod engine;
pub mod explain;
pub mod server;
