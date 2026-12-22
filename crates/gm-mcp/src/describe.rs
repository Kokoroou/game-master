//! Plain-text rendering of a game state for people and LLMs.

use std::fmt::Write;

use gm_core::spec::{ActionSpec, ChanceSource};
use gm_core::{Game, State};

/// Letters used for seats on grid boards.
const SYMBOLS: [char; 4] = ['X', 'O', 'A', 'B'];

fn symbol(owner: u8) -> char {
    SYMBOLS.get(owner as usize).copied().unwrap_or('?')
}

/// Text description of `state`: whose turn, board (grid or piece list), variables and how to
/// write a move.
pub fn describe_state(state: &State) -> String {
    let snap = state.snapshot();
    let game = state.game();
    let mut out = String::new();
    let _ = writeln!(
        out,
        "{} - {} players, move {}.",
        game.spec().name,
        snap.players,
        snap.move_count
    );
    if snap.terminal {
        match snap.winner {
            Some(w) => {
                let _ = writeln!(
                    out,
                    "Game over: seat {w} wins (returns {:?}).",
                    snap.returns
                );
            }
            None => {
                let _ = writeln!(out, "Game over: draw (returns {:?}).", snap.returns);
            }
        }
    } else if let Some(p) = snap.current_player {
        let _ = writeln!(out, "Seat {p} to move (phase `{}`).", snap.phase);
    }

    if snap.pieces.is_empty() {
        let b = &snap.board;
        let _ = writeln!(
            out,
            "Board {} rows x {} cols; '.' empty; {}.",
            b.rows,
            b.cols,
            (0..snap.players)
                .map(|s| format!("{} = seat {s}", symbol(s)))
                .collect::<Vec<_>>()
                .join(", ")
        );
        let width = b.cols.to_string().len().max(2);
        let _ = write!(out, "{:w$} ", "", w = width);
        for c in 0..b.cols {
            let _ = write!(out, "{c:>w$} ", w = width);
        }
        out.push('\n');
        for r in 0..b.rows {
            let _ = write!(out, "{r:>w$} ", w = width);
            for c in 0..b.cols {
                let ch = match &b.cells[(r * b.cols + c) as usize] {
                    Some(cell) => symbol(cell.owner),
                    None => '.',
                };
                let _ = write!(out, "{ch:>w$} ", w = width);
            }
            out.push('\n');
        }
        out.push_str("Cell index = row * cols + col (0-based).\n");
    } else {
        for seat in 0..snap.players {
            let mut parts = Vec::new();
            for p in snap.pieces.iter().filter(|p| p.owner == seat) {
                let text = if p.progress < 0 {
                    "in stable".to_string()
                } else if p.finished {
                    "finished".to_string()
                } else {
                    format!(
                        "step {} (board cell {})",
                        p.progress,
                        p.cell.map_or("-".to_string(), |c| c.to_string())
                    )
                };
                parts.push(format!("{} {}: {}", p.kind, p.index, text));
            }
            let _ = writeln!(out, "Seat {seat}: {}", parts.join("; "));
        }
    }

    if !snap.vars.global.is_empty() {
        let v: Vec<String> = snap
            .vars
            .global
            .iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect();
        let _ = writeln!(out, "Variables: {}.", v.join(", "));
    }
    for (k, v) in &snap.vars.per_player {
        let _ = writeln!(out, "Per-seat `{k}`: {v:?}.");
    }
    for (k, v) in &snap.vars.arrays {
        let _ = writeln!(out, "Array `{k}` (index 0..{}): {v:?}.", v.len());
    }
    if !snap.terminal {
        out.push_str(&move_help(game, &snap.phase));
    }
    out
}

/// Which actions can be played in `phase`, with their arguments.
fn move_help(game: &Game, phase: &str) -> String {
    let spec = game.spec();
    let Some(ph) = spec.turn.phases.iter().find(|p| p.id == phase) else {
        return String::new();
    };
    let mut lines = Vec::new();
    for id in &ph.actions {
        if let Some(a) = spec.actions.iter().find(|a| &a.id == id) {
            lines.push(format!("  {}  - {}", move_example(a), a.description));
        }
    }
    format!(
        "Moves in this phase (use only moves from `legal_moves`):\n{}\n",
        lines.join("\n")
    )
}

/// JSON shape of a move of `action`, with every argument shown as `0`.
pub(crate) fn move_example(action: &ActionSpec) -> String {
    if action.args.is_empty() {
        return format!("{{\"action\":\"{}\"}}", action.id);
    }
    let kv: Vec<String> = action
        .args
        .iter()
        .map(|x| format!("\"{}\":0", x.name))
        .collect();
    format!(
        "{{\"action\":\"{}\",\"args\":{{{}}}}}",
        action.id,
        kv.join(",")
    )
}

/// Face value of chance outcome `outcome` of event `event` (die rolls), if known.
pub fn chance_value(game: &Game, event: &str, outcome: i64) -> Option<i64> {
    let spec = game.spec();
    let ev = spec.chance.iter().find(|c| c.id == event)?;
    match &ev.source {
        ChanceSource::Die { die, .. } => {
            let d = spec.components.dice.iter().find(|d| &d.id == die)?;
            d.faces.get(usize::try_from(outcome).ok()?).copied()
        }
        ChanceSource::Weighted(_) => None,
    }
}
