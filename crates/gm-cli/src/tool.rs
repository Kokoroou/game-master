//! `gm tool <name> [json]`: the MCP tools on the command line.
//!
//! The server keeps games and variants in memory; here each call is its own process, so
//! `--session FILE` keeps the calls that created them. The engine is deterministic, so replaying
//! those calls restores the same games.

use std::io::Read;
use std::path::{Path, PathBuf};

use clap::Args;
use clap::builder::PossibleValuesParser;
use gm_mcp::engine::{Engine, TOOL_NAMES};
use serde_json::{Value, json};

use crate::AnyErr;

/// Tools whose effect has to be remembered for later calls.
const STATEFUL: [&str; 3] = ["load_variant", "new_game", "play"];
/// Tools that only make sense with games remembered from earlier calls.
const NEEDS_SESSION: [&str; 6] = [
    "new_game",
    "legal_moves",
    "play",
    "suggest_move",
    "get_state",
    "get_record",
];

#[derive(Args)]
pub struct ToolOpts {
    /// Tool name, as in the MCP server.
    #[arg(value_parser = PossibleValuesParser::new(TOOL_NAMES))]
    name: String,
    /// JSON arguments of the tool; `-` reads them from standard input.
    #[arg(default_value = "{}")]
    args: String,
    /// File that keeps loaded variants and games between calls (created when missing).
    #[arg(long)]
    session: Option<PathBuf>,
}

/// Calls that rebuild the session, oldest first.
fn read_log(path: &Path) -> Result<Vec<Value>, AnyErr> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let v: Value = serde_json::from_str(&std::fs::read_to_string(path)?)?;
    match (v["version"].as_u64(), v["calls"].as_array()) {
        (Some(1), Some(calls)) => Ok(calls.clone()),
        _ => Err(format!("{}: not a session file", path.display()).into()),
    }
}

fn write_log(path: &Path, calls: Vec<Value>) -> Result<(), AnyErr> {
    let text = serde_json::to_string_pretty(&json!({"version": 1, "calls": calls}))? + "\n";
    // Written aside then renamed, so an interrupted call keeps the previous session.
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

pub fn run(o: ToolOpts) -> Result<(), AnyErr> {
    let name = o.name.as_str();
    if o.session.is_none() && NEEDS_SESSION.contains(&name) {
        return Err(format!("`{name}` needs --session <file> to keep games between calls").into());
    }
    let text = if o.args == "-" {
        let mut s = String::new();
        std::io::stdin().read_to_string(&mut s)?;
        s
    } else {
        o.args
    };
    let args: Value = serde_json::from_str(&text).map_err(|e| format!("invalid JSON: {e}"))?;
    let mut engine = Engine::new();
    let mut log = match &o.session {
        Some(p) => read_log(p)?,
        None => Vec::new(),
    };
    for (i, call) in log.iter().enumerate() {
        let tool = call["tool"].as_str().unwrap_or_default();
        engine
            .call(tool, call["args"].clone())
            .map_err(|e| format!("cannot restore the session, call {}: {e}", i + 1))?;
    }
    let out = engine.call(name, args.clone())?;
    if let Some(path) = &o.session
        && STATEFUL.contains(&name)
    {
        log.push(json!({"tool": name, "args": args}));
        write_log(path, log)?;
    }
    println!("{}", serde_json::to_string_pretty(&out)?);
    Ok(())
}
