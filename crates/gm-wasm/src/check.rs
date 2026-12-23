//! Kiểm một Rule Spec không tin cậy (người dùng hoặc AI viết) trước khi nhận: nạp được, đủ nhỏ, chơi được vài ván ngẫu
//! nhiên. Mọi bước đều có chặn, vì hàm này chạy trong Worker với ngân sách CPU nhỏ.

use gm_core::playout::{bot_rng, uniform_index};
use gm_core::{Game, RuleSpec, Variant};
use serde::Serialize;
use serde_json::{Value, json};

/// Spec dài hơn thế này bị từ chối trước khi đọc.
pub const MAX_SPEC_BYTES: usize = 64 * 1024;
pub const MAX_CELLS: u32 = 400;
pub const MAX_PLAYERS: u8 = 4;
const MAX_ACTIONS: usize = 12;
const MAX_ARGS_PER_ACTION: usize = 3;
const MAX_FIELDS: usize = 32;
/// Trần chi phí ước lượng của một lượt (sinh nước, áp nước, kiểm kết thúc).
pub const MAX_STEP_COST: u64 = 12_000_000;
/// Tổng chi phí ước lượng của mọi nước đi thử.
const PLAYOUT_BUDGET: u64 = 40_000_000;
const MAX_PLY_CHARGE: u64 = 250_000;
const PLAYOUT_GAMES: u64 = 8;
/// Trần số nước đi thử, cho game có lượt rất rẻ.
const MAX_PLIES: u64 = 4_000;

#[derive(Debug, Serialize)]
struct Issue {
    code: &'static str,
    message: String,
}

fn issue(code: &'static str, message: impl Into<String>) -> Issue {
    Issue {
        code,
        message: message.into(),
    }
}

/// `max_step_cost`: trần chi phí một lượt, `0` = [`MAX_STEP_COST`]. Biến thể của một game trong repo được nới theo chi phí
/// của game gốc (cờ vua ước lượng cao hơn trần chung).
///
/// Trả JSON `{"ok","errors":[{code,message}],"warnings":[..],"info":{..}|null}`. Không bao giờ lỗi vì nội dung spec.
pub fn check_spec(spec_json: &str, max_step_cost: u64) -> String {
    let cap = max_step_cost.max(MAX_STEP_COST);
    let (info, errors, warnings) = match run(spec_json, cap) {
        Ok((info, errors, warnings)) => (Some(info), errors, warnings),
        Err(e) => (None, vec![e], Vec::new()),
    };
    json!({"ok": errors.is_empty(), "errors": errors, "warnings": warnings, "info": info})
        .to_string()
}

type Report = (Value, Vec<Issue>, Vec<Issue>);

fn run(spec_json: &str, cap: u64) -> Result<Report, Issue> {
    if spec_json.len() > MAX_SPEC_BYTES {
        return Err(issue(
            "too_large",
            format!("spec is over {MAX_SPEC_BYTES} bytes"),
        ));
    }
    let spec: RuleSpec =
        serde_json::from_str(spec_json).map_err(|e| issue("schema", e.to_string()))?;
    let (min, max) = (spec.players.min, spec.players.max);
    if min < 2 || max > MAX_PLAYERS {
        return Err(issue(
            "players",
            format!("players must be within 2..={MAX_PLAYERS}"),
        ));
    }
    if spec.actions.len() > MAX_ACTIONS
        || spec
            .actions
            .iter()
            .any(|a| a.args.len() > MAX_ARGS_PER_ACTION)
        || spec.state.fields.len() > MAX_FIELDS
    {
        return Err(issue(
            "complexity",
            format!(
                "at most {MAX_ACTIONS} actions, {MAX_ARGS_PER_ACTION} arguments per action and {MAX_FIELDS} state fields"
            ),
        ));
    }
    let (resolved, _) = gm_core::variant::resolve(&spec, &Variant::default())
        .map_err(|e| issue("spec", e.to_string()))?;
    let value = serde_json::to_value(&resolved).map_err(|e| issue("spec", e.to_string()))?;
    let game = Game::new(&spec, &Variant::default()).map_err(|e| issue("spec", e.to_string()))?;
    let cells = game.cell_count();
    if cells > MAX_CELLS {
        return Err(issue(
            "board",
            format!("board has {cells} cells; at most {MAX_CELLS}"),
        ));
    }
    let cost = Cost::new(&value, u64::from(cells), u64::from(max)).step();
    if cost > cap {
        return Err(issue(
            "complexity",
            format!("rules too expensive to check (estimated {cost} units per turn)"),
        ));
    }
    let mut errors = Vec::new();
    let mut warnings = Vec::new();
    let (mut played, mut finished, mut plies, mut spent) = (0u64, 0u64, 0u64, 0u64);
    let mut longest_cut = 0u64;
    'games: for seed in 1..=PLAYOUT_GAMES {
        let mut state = match gm_core::new_game(&game, seed, min) {
            Ok(s) => s,
            Err(e) => {
                errors.push(issue("setup", e.to_string()));
                break;
            }
        };
        let mut rng = bot_rng(seed);
        let mut length = 0u64;
        played += 1;
        while !state.is_terminal() {
            if spent >= PLAYOUT_BUDGET || plies >= MAX_PLIES {
                longest_cut = longest_cut.max(length);
                played -= 1;
                break 'games;
            }
            let mv = if state.is_chance_node() {
                state.sample_chance()
            } else {
                let legal = state.legal_moves();
                (!legal.is_empty()).then(|| legal[uniform_index(&mut rng, legal.len())])
            };
            let Some(mv) = mv else {
                errors.push(issue(
                    "stuck",
                    format!("game {seed}: no legal move but not over"),
                ));
                break 'games;
            };
            if let Err(e) = state.apply_in_place(&mv) {
                errors.push(issue("rule", format!("game {seed}, move {length}: {e}")));
                break 'games;
            }
            length += 1;
            plies += 1;
            // Ước lượng thường cao hơn thực tế nhiều, nên mỗi nước chỉ tính tối đa `MAX_PLY_CHARGE`.
            spent = spent.saturating_add(cost.clamp(64, MAX_PLY_CHARGE));
        }
        finished += 1;
        if length == 0 {
            errors.push(issue("empty", "the game is over before the first move"));
            break;
        }
    }
    if errors.is_empty() && finished == 0 {
        // Ván dài hơn nhiều lần số ô mà chưa xong thì gần như chắc luật không kết thúc.
        if longest_cut >= u64::from(cells).saturating_mul(20).max(400) {
            errors.push(issue(
                "no_end",
                format!("random play did not finish after {longest_cut} moves"),
            ));
        } else {
            warnings.push(issue(
                "unfinished",
                format!("no random game finished within the check budget ({plies} moves tried)"),
            ));
        }
    }
    let info = json!({
        "id": game.id(),
        "name": spec.name,
        "spec_hash": game.spec_hash(),
        "cells": cells,
        "players": {"min": min, "max": max},
        "step_cost": cost,
        "playouts": {"games": played, "finished": finished, "moves": plies},
    });
    Ok((info, errors, warnings))
}

/// Ước lượng thô (thừa hơn thiếu) số phép tính của một lượt, đi trên JSON của spec đã giải tham số.
struct Cost<'a> {
    spec: &'a Value,
    cells: u64,
    players: u64,
}

impl<'a> Cost<'a> {
    fn new(spec: &'a Value, cells: u64, players: u64) -> Self {
        Cost {
            spec,
            cells,
            players,
        }
    }

    fn list(&self, key: &str) -> &'a [Value] {
        self.spec[key].as_array().map_or(&[], Vec::as_slice)
    }

    fn step(&self) -> u64 {
        let actions = self
            .list("actions")
            .iter()
            .map(|a| {
                self.action(a, 0)
                    .saturating_add(self.expr(&a["effects"], 0))
            })
            .fold(0, u64::saturating_add);
        actions
            .saturating_add(self.expr(&self.spec["termination"], 0))
            .saturating_add(self.expr(&self.spec["chance"], 0))
            .saturating_add(self.cells)
    }

    /// Chi phí liệt kê nước hợp lệ của một hành động.
    fn action(&self, a: &Value, depth: u8) -> u64 {
        let combos = a["args"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|arg| match &arg["domain"] {
                Value::Object(d) if d.contains_key("range") => {
                    self.span(&d["range"]["min"], &d["range"]["max"])
                }
                Value::Object(d) if d.contains_key("reach") => self.cells.min(32),
                _ => self.cells,
            })
            .fold(1, u64::saturating_mul);
        let mut body = self.expr(&a["precondition"], depth);
        if a["postcondition"].as_array().is_some_and(|p| !p.is_empty()) {
            body = body
                .saturating_add(self.expr(&a["postcondition"], depth))
                .saturating_add(self.expr(&a["effects"], depth));
        }
        combos.saturating_mul(body.max(1))
    }

    fn span(&self, from: &Value, to: &Value) -> u64 {
        match (from.as_i64(), to.as_i64()) {
            (Some(a), Some(b)) => u64::try_from(b.saturating_sub(a).saturating_add(1)).unwrap_or(0),
            _ => self.cells,
        }
        .max(1)
    }

    fn expr(&self, v: &Value, depth: u8) -> u64 {
        match v {
            Value::Array(a) => a
                .iter()
                .map(|x| self.expr(x, depth))
                .fold(0, u64::saturating_add),
            Value::Object(m) => m
                .iter()
                .map(|(k, x)| self.node(k, x, depth))
                .fold(0, u64::saturating_add),
            _ => 1,
        }
    }

    fn node(&self, key: &str, x: &Value, depth: u8) -> u64 {
        let body = |v: &Value| self.expr(v, depth).max(1);
        // Các trường con của một vòng lặp, cộng lại một lần (không coi `while` của `ray` là vòng lặp nữa).
        let fields = || match x {
            Value::Object(m) => m.values().map(body).fold(0, u64::saturating_add),
            other => body(other),
        };
        match key {
            "count" => self.span(&x["from"], &x["to"]).saturating_mul(fields()),
            "for_range" => self.span(&x["from"], &x["to"]).saturating_mul(fields()),
            "ray" => self.cells.saturating_mul(fields()),
            "repeat" => x["times"]
                .as_u64()
                .unwrap_or(self.cells)
                .max(1)
                .saturating_mul(fields()),
            "while" => x["max"]
                .as_u64()
                .unwrap_or(self.cells)
                .max(1)
                .saturating_mul(fields()),
            "for_each_player" => self.players.saturating_mul(body(x)),
            "sum" => self.cells.saturating_add(fields()),
            "count_cells" | "find_piece" | "attacked" | "repetition" => {
                self.cells.saturating_add(body(x))
            }
            // Liệt kê lại nước của hành động được hỏi (mọi hành động nếu không ghi). Lồng sâu hơn thì engine dừng ở
            // nước đầu tiên tìm thấy, chỉ tính một lượt quét bàn.
            "has_moves" if depth == 0 => self
                .list("actions")
                .iter()
                .filter(|a| x["action"].as_str().is_none_or(|id| a["id"] == id))
                .map(|a| self.action(a, 1))
                .fold(0, u64::saturating_add),
            "has_moves" => self.cells,
            _ => body(x).saturating_add(1),
        }
    }
}
