//! Rule clauses generated from a resolved Rule Spec (Vietnamese text) and keyword matching.
//!
//! Everything here is derived from the spec, in spec order: no game-specific text, no model
//! calls, no network. Parameters are already bound in a resolved spec, so comparisons between
//! two constants are folded away and each clause states the rule as it applies to the variant.

use std::collections::BTreeSet;

use gm_core::diff::{DiffOp, SpecDiff};
use gm_core::spec::*;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::describe::move_example;

/// The aspect of the rules a clause belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Topic {
    /// Name, description, players and parameters.
    Overview,
    /// Board, pieces, dice and initial variables.
    Setup,
    /// Turn order, phases and what happens without a legal move.
    Turn,
    /// Actions: arguments, preconditions and effects.
    Actions,
    /// Chance events (dice, random events).
    Chance,
    /// Termination and scoring.
    End,
    /// Differences from the base game (structural variants only).
    Changes,
}

impl Topic {
    /// Extra words a `query` may use to reach every clause of the topic.
    fn keywords(self) -> &'static str {
        match self {
            Topic::Overview => "tổng quan overview",
            Topic::Setup => "chuẩn bị ban đầu setup",
            Topic::Turn => "lượt pha turn phase",
            Topic::Actions => "hành động nước đi action move",
            Topic::Chance => "may rủi ngẫu nhiên chance random",
            Topic::End => "kết thúc thắng thua hoà hòa end win lose draw",
            Topic::Changes => "khác biến thể thay đổi changes variant",
        }
    }
}

/// One rule statement.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct Clause {
    /// Stable identifier within the variant, e.g. `"action.place.precondition.1"`.
    pub id: String,
    pub topic: Topic,
    /// Action id for clauses about one action.
    pub action: Option<String>,
    /// The rule, in Vietnamese.
    pub text: String,
}

fn clause(id: impl Into<String>, topic: Topic, text: impl Into<String>) -> Clause {
    Clause {
        id: id.into(),
        topic,
        action: None,
        text: text.into(),
    }
}

/// All clauses of a resolved spec, in a fixed order.
pub fn clauses(spec: &RuleSpec) -> Vec<Clause> {
    let mut out = Vec::new();
    overview(spec, &mut out);
    setup(spec, &mut out);
    turn(spec, &mut out);
    actions(spec, &mut out);
    chance(spec, &mut out);
    end(spec, &mut out);
    out
}

/// Clauses of the `changes` topic: one per operation of a structural diff.
pub fn change_clauses(diff: &SpecDiff) -> Vec<Clause> {
    let mut out = Vec::new();
    if !diff.relation_note.is_empty() {
        out.push(clause("changes.note", Topic::Changes, &diff.relation_note));
    }
    for (i, text) in change_lines(diff).into_iter().enumerate() {
        out.push(clause(format!("changes.{i}"), Topic::Changes, text));
    }
    out
}

/// One line per diff operation that changes the spec (`test` guards are skipped).
pub fn change_lines(diff: &SpecDiff) -> Vec<String> {
    diff.ops
        .iter()
        .filter_map(|op| match op {
            DiffOp::Add { path, value } => Some(format!("Thêm `{path}`: {value}")),
            DiffOp::Remove { path } => Some(format!("Bỏ `{path}`")),
            DiffOp::Replace { path, value } => Some(format!("Thay `{path}` bằng {value}")),
            DiffOp::Test { .. } => None,
        })
        .collect()
}

/// Words of a question that carry no information about which rule is meant.
const STOPWORDS: [&str; 22] = [
    "bao", "các", "cho", "có", "của", "gì", "khi", "là", "làm", "một", "nào", "nhiêu", "như",
    "sao", "thì", "thế", "về", "và", "the", "how", "what", "when",
];

fn words(text: &str) -> BTreeSet<String> {
    text.to_lowercase()
        .split(|c: char| !(c.is_alphanumeric() || c == '_'))
        .filter(|w| !w.is_empty())
        .map(String::from)
        .collect()
}

/// The clauses sharing the most words with `query` (whole words, case-insensitive), in their
/// original order. Empty when no word of the query occurs anywhere.
pub fn search(clauses: Vec<Clause>, query: &str) -> Vec<Clause> {
    let mut terms = words(query);
    if terms.iter().any(|t| !STOPWORDS.contains(&t.as_str())) {
        terms.retain(|t| !STOPWORDS.contains(&t.as_str()));
    }
    let scored: Vec<(usize, Clause)> = clauses
        .into_iter()
        .map(|c| {
            let hay = words(&format!(
                "{} {} {}",
                c.text,
                c.action.as_deref().unwrap_or(""),
                c.topic.keywords()
            ));
            (terms.iter().filter(|t| hay.contains(*t)).count(), c)
        })
        .collect();
    let best = scored.iter().map(|(n, _)| *n).max().unwrap_or(0);
    scored
        .into_iter()
        .filter(|(n, _)| best > 0 && *n == best)
        .map(|(_, c)| c)
        .collect()
}

// ---------------------------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------------------------

fn overview(spec: &RuleSpec, out: &mut Vec<Clause>) {
    let t = Topic::Overview;
    let players = if spec.players.min == spec.players.max {
        format!("{} người chơi", spec.players.min)
    } else {
        format!("{} đến {} người chơi", spec.players.min, spec.players.max)
    };
    out.push(clause(
        "overview.players",
        t,
        format!("{}: {players}.", spec.name),
    ));
    if !spec.description.is_empty() {
        out.push(clause("overview.description", t, &spec.description));
    }
    for p in &spec.parameters {
        out.push(clause(
            format!("overview.parameter.{}", p.name),
            t,
            format!("Tham số `{}` = {} ({}).", p.name, p.default, p.description),
        ));
    }
}

fn setup(spec: &RuleSpec, out: &mut Vec<Clause>) {
    let t = Topic::Setup;
    match &spec.components.board {
        Board::Grid(g) => {
            let dirs: Vec<&str> = g.directions.iter().map(|d| d.name.as_str()).collect();
            out.push(clause(
                "setup.board",
                t,
                format!(
                    "Bàn lưới {} hàng × {} cột; chỉ số ô = hàng × số cột + cột (từ 0). Hướng nối ô: {}.",
                    int(&g.rows),
                    int(&g.cols),
                    dirs.join(", ")
                ),
            ));
            tag_clauses(&g.tags, out);
        }
        Board::Graph(g) => {
            out.push(clause(
                "setup.board",
                t,
                format!("Bàn gồm {} ô.", int(&g.cells)),
            ));
            tag_clauses(&g.tags, out);
            for d in &g.directions {
                let links: Vec<String> = d
                    .links
                    .iter()
                    .map(|(a, b)| format!("{}–{}", int(a), int(b)))
                    .collect();
                out.push(clause(
                    format!("setup.direction.{}", d.name),
                    t,
                    format!("Hướng `{}` nối các ô kề: {}.", d.name, links.join(", ")),
                ));
            }
            for track in &g.tracks {
                for (seat, path) in track.per_seat.iter().enumerate() {
                    let runs: Vec<String> = path
                        .iter()
                        .map(|s| format!("{} ô từ ô {}", int(&s.count), int(&s.from)))
                        .collect();
                    out.push(clause(
                        format!("setup.track.{}.{seat}", track.id),
                        t,
                        format!(
                            "Đường `{}` của ghế {seat}: {}.",
                            track.id,
                            runs.join(", rồi ")
                        ),
                    ));
                }
            }
        }
    }
    let dir_names: Vec<&str> = match &spec.components.board {
        Board::Grid(g) => g.directions.iter().map(|d| d.name.as_str()).collect(),
        Board::Graph(g) => g.directions.iter().map(|d| d.name.as_str()).collect(),
    };
    if !dir_names.is_empty() {
        let n = dir_names.len();
        let fwd: Vec<String> = dir_names
            .iter()
            .enumerate()
            .map(|(i, d)| format!("{i} = `{d}` xuôi, {} = `{d}` ngược", i + n))
            .collect();
        out.push(clause(
            "setup.direction_numbers",
            t,
            format!("Số hướng: {}.", fwd.join("; ")),
        ));
    }
    for p in &spec.components.pieces {
        let mut text = format!("Quân `{}`", p.id);
        if !p.description.is_empty() {
            text.push_str(&format!(": {}", p.description));
        }
        if let Some(n) = &p.per_player {
            text.push_str(&format!(
                ". Mỗi người có {} quân, bắt đầu ở ngoài bàn (chuồng)",
                int(n)
            ));
        }
        text.push('.');
        out.push(clause(format!("setup.piece.{}", p.id), t, text));
        for (i, m) in p.moves.iter().enumerate() {
            out.push(clause(
                format!("setup.piece.{}.move.{i}", p.id),
                t,
                format!("Cách đi của quân `{}`: {}.", p.id, pattern(m)),
            ));
        }
    }
    for (i, st) in spec.components.setup.iter().enumerate() {
        let cells: Vec<String> = st.cells.iter().map(int).collect();
        out.push(clause(
            format!("setup.start.{i}"),
            t,
            format!(
                "Đầu ván, quân `{}` của ghế {} đứng ở các ô {}.",
                st.piece,
                st.owner,
                cells.join(", ")
            ),
        ));
    }
    for d in &spec.components.dice {
        let faces: Vec<String> = d.faces.iter().map(i64::to_string).collect();
        out.push(clause(
            format!("setup.die.{}", d.id),
            t,
            format!("Xúc xắc `{}` có các mặt {}.", d.id, faces.join(", ")),
        ));
    }
    for f in &spec.state.fields {
        let scope = match f.scope {
            Scope::Global => "chung",
            Scope::PerPlayer => "riêng mỗi người",
        };
        out.push(clause(
            format!("setup.var.{}", f.name),
            t,
            format!(
                "Biến `{}` ({scope}) bắt đầu bằng {}{}.",
                f.name,
                int(&f.init),
                if f.position {
                    "; tính là một phần của thế cờ khi xét lặp"
                } else {
                    ""
                }
            ),
        ));
    }
}

fn tag_clauses(tags: &std::collections::BTreeMap<String, Vec<IntExpr>>, out: &mut Vec<Clause>) {
    for (tag, cells) in tags {
        let cells: Vec<String> = cells.iter().map(int).collect();
        out.push(clause(
            format!("setup.tag.{tag}"),
            Topic::Setup,
            format!("Nhóm ô `{tag}`: {}.", cells.join(", ")),
        ));
    }
}

/// One movement pattern of a piece kind.
fn pattern(m: &MovePattern) -> String {
    let dirs = |v: &[u8], sep: &str| v.iter().map(u8::to_string).collect::<Vec<_>>().join(sep);
    let mut s = String::new();
    if let Some(seat) = m.seat {
        s.push_str(&format!("(ghế {seat}) "));
    }
    if let Some(tag) = &m.from_tag {
        s.push_str(&format!("từ nhóm ô `{tag}`, "));
    }
    if m.leap.is_empty() {
        s.push_str(&format!("đi thẳng theo hướng số {}", dirs(&m.slide, ", ")));
        s.push_str(&match m.max {
            Some(n) => format!(", tối đa {n} ô"),
            None => ", không giới hạn số ô".to_string(),
        });
        s.push_str(&match m.screens {
            Some(n) if n > 0 => format!(", phải nhảy qua đúng {n} quân bất kỳ"),
            _ => ", không nhảy qua quân khác".to_string(),
        });
    } else {
        let paths: Vec<String> = m.leap.iter().map(|p| dirs(p, "→")).collect();
        s.push_str(&format!("đi theo chuỗi hướng số {}", paths.join(", ")));
        s.push_str(if m.clear_path {
            ", các ô ở giữa phải trống"
        } else if m.leap.iter().any(|p| p.len() > 1) {
            ", quân ở các ô giữa không cản"
        } else {
            ""
        });
    }
    if let Some(tag) = &m.to_tag {
        s.push_str(&format!(", chỉ tới nhóm ô `{tag}`"));
    }
    s.push_str(&match (m.landing, &m.target) {
        (Landing::Any, _) => "; tới ô trống hoặc ăn quân đối phương".to_string(),
        (Landing::Empty, _) => "; chỉ tới ô trống".to_string(),
        (Landing::Capture, None) => "; chỉ khi ăn quân đối phương".to_string(),
        (Landing::Capture, Some(k)) => format!("; chỉ khi ăn quân `{k}` của đối phương"),
    });
    s
}

fn turn(spec: &RuleSpec, out: &mut Vec<Clause>) {
    let t = Topic::Turn;
    let order = match spec.turn.order {
        TurnOrder::RoundRobin => "Các ghế đi lần lượt 0, 1, ... rồi quay lại 0.",
    };
    out.push(clause("turn.order", t, order));
    for (i, p) in spec.turn.phases.iter().enumerate() {
        let first = if i == 0 { " (đầu lượt)" } else { "" };
        out.push(clause(
            format!("turn.phase.{}", p.id),
            t,
            format!(
                "Pha `{}`{first}: được chọn {}.",
                p.id,
                p.actions
                    .iter()
                    .map(|a| format!("`{a}`"))
                    .collect::<Vec<_>>()
                    .join(", ")
            ),
        ));
    }
    let none = match spec.turn.no_moves {
        NoMoves::Draw => "Người tới lượt không còn nước hợp lệ thì ván hoà.",
        NoMoves::Pass => {
            "Người tới lượt không còn nước hợp lệ thì bỏ lượt (`{\"action\":\"pass\"}`)."
        }
        NoMoves::Lose => "Người tới lượt không còn nước hợp lệ thì thua, đối thủ thắng.",
    };
    out.push(clause("turn.no_moves", t, none));
}

fn actions(spec: &RuleSpec, out: &mut Vec<Clause>) {
    for a in &spec.actions {
        let mut push = |id: String, text: String| {
            out.push(Clause {
                id,
                topic: Topic::Actions,
                action: Some(a.id.clone()),
                text,
            })
        };
        let mut summary = format!("Hành động `{}`", a.id);
        if !a.description.is_empty() {
            summary.push_str(&format!(": {}", a.description));
        }
        summary.push_str(&format!(". Cách ghi: {}", move_example(a)));
        for arg in &a.args {
            let domain = match &arg.domain {
                Domain::Cell => "chỉ số một ô trên bàn".to_string(),
                Domain::Range { min, max } => format!("từ {} đến {}", int(min), int(max)),
                Domain::Reach { from } => {
                    format!("một ô mà quân ở {} đi tới được", cell_at(from))
                }
            };
            summary.push_str(&format!("; `{}` là {domain}", arg.name));
        }
        summary.push('.');
        push(format!("action.{}", a.id), summary);
        for (i, c) in a.precondition.iter().enumerate() {
            let text = match cond(c) {
                Folded::Const(true) => continue,
                Folded::Const(false) => format!("`{}` không bao giờ hợp lệ.", a.id),
                Folded::Text(s) => format!("Điều kiện của `{}`: {s}.", a.id),
            };
            push(format!("action.{}.precondition.{i}", a.id), text);
        }
        for (i, e) in a.effects.iter().enumerate() {
            let parts = effect(e);
            if parts.is_empty() {
                continue;
            }
            push(
                format!("action.{}.effect.{i}", a.id),
                format!("Khi thực hiện `{}`: {}.", a.id, parts.join("; ")),
            );
        }
        for (i, c) in a.postcondition.iter().enumerate() {
            let text = match cond(c) {
                Folded::Const(true) => continue,
                Folded::Const(false) => format!("`{}` không bao giờ hợp lệ.", a.id),
                Folded::Text(s) => {
                    format!("Sau khi thực hiện `{}`, thế cờ phải thoả: {s}.", a.id)
                }
            };
            push(format!("action.{}.postcondition.{i}", a.id), text);
        }
    }
}

fn chance(spec: &RuleSpec, out: &mut Vec<Clause>) {
    let t = Topic::Chance;
    for ev in &spec.chance {
        let source = match &ev.source {
            ChanceSource::Die { die, into } => format!(
                "tung xúc xắc `{die}`, lưu mặt tung được vào {}",
                var(&into.var, into.player.as_ref())
            ),
            ChanceSource::Weighted(outcomes) => {
                let list: Vec<String> = outcomes
                    .iter()
                    .enumerate()
                    .map(|(i, o)| {
                        format!(
                            "kết quả {i} (trọng số {}): {}",
                            o.weight,
                            join_effects(&o.effects)
                        )
                    })
                    .collect();
                list.join("; ")
            }
        };
        out.push(clause(
            format!("chance.{}", ev.id),
            t,
            format!("Sự kiện may rủi `{}`: {source}.", ev.id),
        ));
        for (i, e) in ev.then.iter().enumerate() {
            let parts = effect(e);
            if parts.is_empty() {
                continue;
            }
            out.push(clause(
                format!("chance.{}.then.{i}", ev.id),
                t,
                format!("Sau `{}`: {}.", ev.id, parts.join("; ")),
            ));
        }
    }
}

fn end(spec: &RuleSpec, out: &mut Vec<Clause>) {
    let t = Topic::End;
    for (i, r) in spec.termination.rules.iter().enumerate() {
        let text = match cond(&r.when) {
            Folded::Const(false) => continue,
            Folded::Const(true) => format!("Sau mọi nước, {}.", outcome(&r.outcome)),
            Folded::Text(s) => format!("Nếu {s} thì {}.", outcome(&r.outcome)),
        };
        out.push(clause(format!("end.rule.{i}"), t, text));
    }
    let s = spec.scoring;
    out.push(clause(
        "end.scoring",
        t,
        format!(
            "Điểm cuối ván: thắng {}, thua {}, hoà {}.",
            s.win, s.loss, s.draw
        ),
    ));
}

// ---------------------------------------------------------------------------------------------
// Primitives to text
// ---------------------------------------------------------------------------------------------

/// A condition: decided by constants alone, or a phrase.
enum Folded {
    Const(bool),
    Text(String),
}

fn cond(c: &Cond) -> Folded {
    use Folded::{Const, Text};
    match c {
        Cond::All(xs) => combine(xs, true, " và "),
        Cond::Any(xs) => combine(xs, false, " hoặc "),
        Cond::Not(x) => match cond(x) {
            Const(b) => Const(!b),
            Text(s) => Text(format!("không phải ({s})")),
        },
        Cond::Compare(Compare { left, op, right }) => {
            if let (Some(a), Some(b)) = (constant(left), constant(right)) {
                return Const(match op {
                    CmpOp::Eq => a == b,
                    CmpOp::Ne => a != b,
                    CmpOp::Lt => a < b,
                    CmpOp::Le => a <= b,
                    CmpOp::Gt => a > b,
                    CmpOp::Ge => a >= b,
                });
            }
            let op = match op {
                CmpOp::Eq => "=",
                CmpOp::Ne => "≠",
                CmpOp::Lt => "<",
                CmpOp::Le => "≤",
                CmpOp::Gt => ">",
                CmpOp::Ge => "≥",
            };
            Text(format!("{} {op} {}", int(left), int(right)))
        }
        Cond::CellEmpty(x) => Text(format!("{} trống", cell_at(x))),
        Cond::CellOwner { cell, player: p } => {
            Text(format!("{} có quân của {}", cell_at(cell), player(p)))
        }
        Cond::CellOpponent { cell, player: p } => Text(format!(
            "{} có quân của đối phương {}",
            cell_at(cell),
            player(p)
        )),
        Cond::CellTagged { cell, tag } => Text(format!("ô [{}] thuộc nhóm ô `{tag}`", int(cell))),
        Cond::BoardFull => Text("bàn đã đầy".to_string()),
        Cond::Line(l) => Text(format!(
            "có chuỗi {} {} quân liền nhau của {} đi qua {}",
            if l.exact { "đúng" } else { "ít nhất" },
            int(&l.length),
            player(&l.owner),
            cell_at(&l.cell)
        )),
        Cond::InPhase(p) => Text(format!("đang ở pha `{p}`")),
        Cond::PathClear { piece: p, steps } => Text(format!(
            "không có quân nào chắn giữa đường đi {} bước của {}",
            int(steps),
            piece(p)
        )),
        Cond::Adjacent { a, b } => Text(format!("{} kề {}", cell_at(a), cell_at(b))),
        Cond::CellPiece {
            cell,
            piece: kind,
            player: p,
        } => Text(match p {
            Some(p) => format!("{} có quân `{kind}` của {}", cell_at(cell), player(p)),
            None => format!("{} có quân `{kind}`", cell_at(cell)),
        }),
        Cond::HasMoves(h) => {
            let who = h
                .player
                .as_ref()
                .map_or_else(|| "người đang đi".to_string(), player);
            Text(match &h.action {
                Some(a) => format!("{who} còn nước `{a}` hợp lệ"),
                None => format!("{who} còn nước đi hợp lệ (nếu tới lượt)"),
            })
        }
        Cond::Repetition(n) => Text(format!(
            "thế cờ hiện tại (bàn, người đi, pha) đã lặp lại ít nhất {} lần",
            int(n)
        )),
        Cond::Attacked { cell, by } => Text(format!(
            "{} bị quân của {} tấn công",
            cell_at(cell),
            player(by)
        )),
    }
}

/// `All` (`all = true`) or `Any` over `xs`.
fn combine(xs: &[Cond], all: bool, sep: &str) -> Folded {
    let mut parts = Vec::new();
    for x in xs {
        match cond(x) {
            Folded::Const(b) if b == all => {}
            Folded::Const(b) => return Folded::Const(b),
            Folded::Text(s) => parts.push(s),
        }
    }
    match parts.len() {
        0 => Folded::Const(all),
        1 => Folded::Text(parts.remove(0)),
        _ => Folded::Text(
            parts
                .iter()
                .map(|p| format!("({p})"))
                .collect::<Vec<_>>()
                .join(sep),
        ),
    }
}

fn join_effects(effects: &[Effect]) -> String {
    let parts: Vec<String> = effects.iter().flat_map(effect).collect();
    if parts.is_empty() {
        "không làm gì".to_string()
    } else {
        parts.join("; ")
    }
}

/// Phrases for one effect; empty when a constant condition switches it off.
fn effect(e: &Effect) -> Vec<String> {
    let one = match e {
        Effect::Place(p) => format!(
            "đặt quân `{}` của {} vào {}",
            p.piece,
            player(&p.owner),
            cell_at(&p.cell)
        ),
        Effect::ClearCell(x) => format!("bỏ quân ở {}", cell_at(x)),
        Effect::SetVar(a) => format!(
            "đặt {} = {}",
            var_at(&a.var, a.player.as_ref(), a.index.as_ref()),
            int(&a.value)
        ),
        Effect::AddVar(a) => format!(
            "cộng {} vào {}",
            int(&a.value),
            var_at(&a.var, a.player.as_ref(), a.index.as_ref())
        ),
        Effect::Chance(id) => format!("gieo sự kiện may rủi `{id}`"),
        Effect::SetPhase(p) => format!("chuyển sang pha `{p}`"),
        Effect::EndTurn => "kết thúc lượt".to_string(),
        Effect::EndGame(o) => outcome(o),
        Effect::MovePiece { piece: p, to } => match to {
            IntExpr::Lit(-1) => format!("đưa {} về chuồng", piece(p)),
            _ => format!("chuyển {} tới bước {}", piece(p), int(to)),
        },
        Effect::Capture { cell, player: p } => format!(
            "đá mọi quân đối phương của {} trên {} về chuồng",
            player(p),
            cell_at(cell)
        ),
        Effect::If(i) => match cond(&i.cond) {
            Folded::Const(true) => return i.then.iter().flat_map(effect).collect(),
            Folded::Const(false) => return i.otherwise.iter().flat_map(effect).collect(),
            Folded::Text(c) => {
                let mut s = format!("nếu {c} thì [{}]", join_effects(&i.then));
                if !i.otherwise.is_empty() {
                    s.push_str(&format!(", nếu không thì [{}]", join_effects(&i.otherwise)));
                }
                s
            }
        },
        Effect::ForEachPlayer(xs) => format!("với từng người chơi: [{}]", join_effects(xs)),
        Effect::Repeat(r) => format!("lặp {} lần: [{}]", int(&r.times), join_effects(&r.body)),
        Effect::ForRange(f) => format!(
            "với `{}` chạy từ {} tới {}: [{}]",
            f.var,
            int(&f.from),
            int(&f.to),
            join_effects(&f.body)
        ),
        Effect::While(w) => match cond(&w.cond) {
            Folded::Const(false) => return Vec::new(),
            Folded::Const(true) => format!("lặp tối đa {} lần: [{}]", w.max, join_effects(&w.body)),
            Folded::Text(c) => format!(
                "khi {c} thì lặp (tối đa {} lần): [{}]",
                w.max,
                join_effects(&w.body)
            ),
        },
        Effect::MoveCell { from, to } => {
            format!("chuyển quân ở {} sang {}", cell_at(from), cell_at(to))
        }
        Effect::SetOwner { cell, player: p } => {
            format!("đổi quân ở {} thành quân của {}", cell_at(cell), player(p))
        }
        Effect::ClearHistory => "xoá lịch sử thế cờ (không tính lặp với thế cũ)".to_string(),
    };
    vec![one]
}

fn outcome(o: &OutcomeSpec) -> String {
    match o {
        OutcomeSpec::Winner(p) => format!("{} thắng", player(p)),
        OutcomeSpec::Draw => "ván hoà".to_string(),
    }
}

fn player(p: &PlayerRef) -> String {
    match p {
        PlayerRef::Named(NamedPlayer::Current) => "người đang đi".to_string(),
        PlayerRef::Named(NamedPlayer::LastMover) => "người vừa đi".to_string(),
        PlayerRef::Named(NamedPlayer::Next) => "người kế tiếp".to_string(),
        PlayerRef::Named(NamedPlayer::Each) => "người đang xét".to_string(),
        PlayerRef::Seat(s) => format!("ghế {}", s.seat),
    }
}

fn var_at(name: &str, owner: Option<&PlayerRef>, index: Option<&IntExpr>) -> String {
    match index {
        Some(i) => format!("{}[{}]", var(name, owner), int(i)),
        None => var(name, owner),
    }
}

fn var(name: &str, owner: Option<&PlayerRef>) -> String {
    match owner {
        Some(p) => format!("`{name}` của {}", player(p)),
        None => format!("`{name}`"),
    }
}

fn piece(p: &PieceRef) -> String {
    format!(
        "`{}` số [{}] của {}",
        p.kind,
        int(&p.index),
        player(&p.owner)
    )
}

fn list(xs: &[IntExpr], sep: &str) -> String {
    xs.iter().map(operand).collect::<Vec<_>>().join(sep)
}

/// [`int`], in parentheses when it is itself a sum, difference or product.
fn operand(e: &IntExpr) -> String {
    match e {
        IntExpr::Add(_) | IntExpr::Sub(_) | IntExpr::Mul(_) if constant(e).is_none() => {
            format!("({})", int(e))
        }
        _ => int(e),
    }
}

/// The value of an expression made of constants only (parameters are already bound).
fn constant(e: &IntExpr) -> Option<i64> {
    match e {
        IntExpr::Lit(n) => Some(*n),
        IntExpr::Add(a) => a
            .add
            .iter()
            .try_fold(0i64, |acc, x| acc.checked_add(constant(x)?)),
        IntExpr::Sub(s) => constant(&s.sub.0)?.checked_sub(constant(&s.sub.1)?),
        IntExpr::Mul(m) => m
            .mul
            .iter()
            .try_fold(1i64, |acc, x| acc.checked_mul(constant(x)?)),
        _ => None,
    }
}

/// A phrase naming the cell an expression points to.
fn cell_at(e: &IntExpr) -> String {
    match e {
        IntExpr::TrackCell(_) | IntExpr::Special(Special::LastCell) => int(e),
        _ => format!("ô [{}]", int(e)),
    }
}

fn int(e: &IntExpr) -> String {
    if let Some(n) = constant(e) {
        return n.to_string();
    }
    match e {
        IntExpr::Lit(n) => n.to_string(),
        IntExpr::Special(s) => match s {
            Special::LastCell => "ô vừa đặt",
            Special::MoveCount => "số nước đã đi",
            Special::Players => "số người chơi",
            Special::CurrentPlayer => "ghế đang đi",
            Special::LastMover => "ghế vừa đi",
            Special::CellCount => "số ô của bàn",
        }
        .to_string(),
        IntExpr::Param(p) => format!("tham số `{}`", p.param),
        IntExpr::Arg(a) => format!("`{}`", a.arg),
        IntExpr::Var(v) => var_at(&v.var, v.player.as_ref(), v.index.as_deref()),
        IntExpr::Add(a) => list(&a.add, " + "),
        IntExpr::Sub(s) => format!("{} - {}", operand(&s.sub.0), operand(&s.sub.1)),
        IntExpr::Mul(m) => list(&m.mul, " × "),
        IntExpr::Min(m) => format!("min({})", list(&m.min, ", ")),
        IntExpr::Max(m) => format!("max({})", list(&m.max, ", ")),
        IntExpr::Div(d) => format!(
            "{} chia nguyên cho {}",
            operand(&d.div.0),
            operand(&d.div.1)
        ),
        IntExpr::Mod(m) => format!("{} mod {}", operand(&m.modulo.0), operand(&m.modulo.1)),
        IntExpr::Sum(x) => format!(
            "tổng `{}`[{}..{}]",
            x.sum.var,
            int(&x.sum.from),
            int(&x.sum.to)
        ),
        IntExpr::Progress(p) => format!("bước hiện tại của {}", piece(&p.progress)),
        IntExpr::TrackCell(t) => format!(
            "ô ở bước {} trên đường của {}",
            operand(&t.track_cell.progress),
            piece(&t.track_cell.piece)
        ),
        IntExpr::Neighbor(n) => {
            let n = &n.neighbor;
            match &n.steps {
                None => format!("ô kề {} theo hướng số {}", cell_at(&n.cell), int(&n.dir)),
                Some(k) => format!(
                    "ô cách {} {} bước theo hướng số {}",
                    cell_at(&n.cell),
                    int(k),
                    int(&n.dir)
                ),
            }
        }
        IntExpr::Ray(r) => {
            let r = &r.ray;
            let c = match cond(&r.cond) {
                Folded::Const(b) => b.to_string(),
                Folded::Text(t) => t,
            };
            format!(
                "số ô liên tiếp `{}` tính từ {} theo hướng số {} mà {c}",
                r.bind,
                cell_at(&r.from),
                int(&r.dir)
            )
        }
        IntExpr::CountCells(c) => {
            let c = &c.count_cells;
            let mut s = match &c.piece {
                Some(k) => format!("số quân `{k}` trên bàn"),
                None => "số quân trên bàn".to_string(),
            };
            if let Some(p) = &c.owner {
                s.push_str(&format!(" của {}", player(p)));
            }
            s
        }
        IntExpr::Count(c) => {
            let c = &c.count;
            let w = match cond(&c.cond) {
                Folded::Const(b) => b.to_string(),
                Folded::Text(t) => t,
            };
            format!(
                "số giá trị `{}` từ {} tới {} mà {w}",
                c.bind,
                int(&c.from),
                int(&c.to)
            )
        }
        IntExpr::FindPiece(f) => format!(
            "nơi đứng của quân `{}` của {}",
            f.find_piece.piece,
            player(&f.find_piece.owner)
        ),
        IntExpr::CountPieces(c) => {
            let c = &c.count_pieces;
            let mut s = format!("số `{}` của {}", c.kind, player(&c.owner));
            if let Some(min) = &c.min_progress {
                s.push_str(&format!(" có bước từ {}", int(min)));
            }
            if let Some(max) = &c.max_progress {
                s.push_str(&format!(" tới bước {}", int(max)));
            }
            s
        }
    }
}
