//! Game notation `GMN1`: a compact, human-readable text form of a [`GameRecord`] (ADR 0005).
//!
//! ```text
//! GMN1 mnk @gomoku-freestyle #ad3f19c2 P2 W0
//! h8i9h9i8h10i10h7i7h6
//! ```
//!
//! The first line is a header of space-separated fields; the rest is the *movetext*. Every token
//! of the movetext names one move, and the token alphabet is derived from the spec, never from
//! the game id:
//!
//! - a chance outcome is the die face (or the outcome index for weighted chance);
//! - a player move is written with its arguments only (`h8` for a grid cell, `a`..`z` for a small
//!   range such as a piece index, decimal otherwise), prefixed by the action's initial (`E`) or
//!   its full id in brackets (`[enter]`) only when needed to tell legal moves apart;
//! - moves that are the only legal move (forced) are never written; with the header flag
//!   `S<seed>~` chance outcomes are not written either: they are re-drawn from the seed.
//!
//! Tokens are concatenated; a space is written only when a token is a prefix of another legal
//! token (for example `h1` vs `h10`). Whitespace and `;` comments are ignored when reading.
//! Decoding replays every move through the engine, so a notation that decodes is legal.
//!
//! An unfinished game carries `M<n>`, the number of moves played (forced moves and chance outcomes
//! included). Without it a reader cannot tell whether trailing forced moves were already played.
//!
//! Single moves use the same tokens, called *move codes*: see [`coded_moves`], [`move_code`] and
//! [`move_from_code`].

use std::collections::BTreeMap;
use std::fmt::Write as _;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::error::{RuleError, SpecError};
use crate::game::{Game, IDomain, IExpr};
use crate::moves::Move;
use crate::record::{GameRecord, GameResult};
use crate::spec::{Board, ChanceSource, RuleSpec};
use crate::state::State;
use crate::variant::Variant;

/// First field of every header: format name and version.
pub const MAGIC: &str = "GMN1";
/// Hex digits of the spec hash written by the encoder.
pub const HASH_PREFIX_LEN: usize = 8;
/// Upper bound on moves produced while decoding (forced moves included).
pub const MAX_DECODED_MOVES: usize = 200_000;
/// Pretty movetext wraps lines after this many characters.
const PRETTY_WIDTH: usize = 72;

/// Why a notation could not be written or read.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum NotationError {
    #[error("bad header: {0}")]
    Header(String),
    #[error("notation is for game `{notation}`, spec is `{spec}`")]
    WrongGame { notation: String, spec: String },
    #[error(transparent)]
    Spec(#[from] SpecError),
    #[error("spec hash mismatch: notation has {notation}, game has {game}")]
    SpecHash { notation: String, game: String },
    #[error("setup failed: {0}")]
    Setup(RuleError),
    #[error("at character {pos}: {message}")]
    Token { pos: usize, message: String },
    #[error("move {index} rejected: {message}")]
    Move { index: usize, message: String },
    #[error("result mismatch: header says {header}, replay gives {replay}")]
    Result { header: String, replay: String },
    #[error("move count mismatch: header says {header}, notation has {replay}")]
    MoveCount { header: u32, replay: usize },
    #[error("too many moves (limit {MAX_DECODED_MOVES})")]
    TooLong,
}

impl NotationError {
    /// Stable machine code (used by the Worker API).
    pub fn code(&self) -> &'static str {
        match self {
            NotationError::Header(_) => "bad_header",
            NotationError::WrongGame { .. } => "wrong_game",
            NotationError::Spec(_) => "bad_variant",
            NotationError::SpecHash { .. } => "spec_hash_mismatch",
            NotationError::Setup(_) => "setup_failed",
            NotationError::Token { .. } => "bad_token",
            NotationError::Move { .. } => "illegal_move",
            NotationError::Result { .. } => "result_mismatch",
            NotationError::MoveCount { .. } => "move_count_mismatch",
            NotationError::TooLong => "too_long",
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------------------------

/// The header line. Field order when written: magic, game, `@preset`, params, `#hash`, `P`, `S`,
/// `W`, `M`, names `N<i>=`, other tags `KEY=value`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Header {
    /// Spec id (`games/<id>/spec.json`).
    pub game: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    /// Parameter overrides applied after the preset (`k=4`).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, i64>,
    /// Lowercase hex prefix of the resolved spec hash (`#ad3f19c2`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hash: Option<String>,
    /// `P2`.
    pub players: u8,
    /// `S42`; omitted when 0.
    #[serde(default)]
    pub seed: u64,
    /// `S42~`: chance outcomes are not written; they follow the seed.
    #[serde(default)]
    pub chance_from_seed: bool,
    /// `W0` (seat 0 won) or `W-` (draw); absent for an unfinished game.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<HeaderResult>,
    /// `M12`: number of moves played, forced moves and chance outcomes included. Written for
    /// unfinished games: reading stops exactly there. When absent, forced moves are played on
    /// until a choice or the end of the game.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moves: Option<u32>,
    /// `N0=Lan`: display name per seat (percent-encoded in the header).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub names: BTreeMap<u8, String>,
    /// Other fields `KEY=value` with an uppercase key, e.g. `D=2026-12-19`; kept but not checked.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub tags: BTreeMap<String, String>,
}

/// Result field of the header.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HeaderResult {
    Winner(u8),
    Draw,
}

impl HeaderResult {
    fn of(result: &GameResult) -> HeaderResult {
        match result.winner {
            Some(w) => HeaderResult::Winner(w),
            None => HeaderResult::Draw,
        }
    }
}

impl Header {
    /// The variant this header describes.
    pub fn variant(&self) -> Variant {
        Variant {
            preset: self.preset.clone(),
            params: self.params.clone(),
        }
    }

    /// Parses the first line of a notation (or the whole text: only the first line is read).
    pub fn parse(text: &str) -> Result<Header, NotationError> {
        let line = text.lines().next().unwrap_or("");
        let mut fields = line.split_whitespace();
        let bad = |m: String| NotationError::Header(m);
        match fields.next() {
            Some(MAGIC) => {}
            Some(other) => return Err(bad(format!("expected `{MAGIC}`, found `{other}`"))),
            None => return Err(bad("empty notation".into())),
        }
        let game = fields.next().ok_or_else(|| bad("missing game id".into()))?;
        if !is_ident(game, false) {
            return Err(bad(format!("bad game id `{game}`")));
        }
        let mut h = Header {
            game: game.to_string(),
            ..Header::default()
        };
        let mut players = None;
        for f in fields {
            if let Some(p) = f.strip_prefix('@') {
                if !is_ident(p, false) || h.preset.replace(p.to_string()).is_some() {
                    return Err(bad(format!("bad or repeated preset `{f}`")));
                }
            } else if let Some(x) = f.strip_prefix('#') {
                let ok = (4..=64).contains(&x.len())
                    && x.bytes()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
                if !ok || h.hash.replace(x.to_string()).is_some() {
                    return Err(bad(format!("bad or repeated hash `{f}`")));
                }
            } else if let Some(n) = digits_after(f, 'P') {
                let n: u8 = n.parse().map_err(|_| bad(format!("bad players `{f}`")))?;
                if players.replace(n).is_some() {
                    return Err(bad("repeated players field".into()));
                }
            } else if let Some(rest) = f.strip_prefix('S').filter(|r| is_seed(r)) {
                let (num, tilde) = match rest.strip_suffix('~') {
                    Some(n) => (n, true),
                    None => (rest, false),
                };
                h.seed = num
                    .parse()
                    .map_err(|_| bad(format!("seed out of range `{f}`")))?;
                h.chance_from_seed = tilde;
            } else if f == "W-" {
                h.result = Some(HeaderResult::Draw);
            } else if let Some(n) = digits_after(f, 'W') {
                let w = n.parse().map_err(|_| bad(format!("bad winner `{f}`")))?;
                h.result = Some(HeaderResult::Winner(w));
            } else if let Some(n) = digits_after(f, 'M') {
                let n = n
                    .parse()
                    .map_err(|_| bad(format!("bad move count `{f}`")))?;
                if h.moves.replace(n).is_some() {
                    return Err(bad("repeated move count field".into()));
                }
            } else if let Some((k, v)) = f.split_once('=') {
                if let Some(seat) = digits_after(k, 'N') {
                    let seat = seat.parse().map_err(|_| bad(format!("bad seat `{f}`")))?;
                    h.names.insert(seat, percent_decode(v).map_err(bad)?);
                } else if k.starts_with(|c: char| c.is_ascii_uppercase())
                    && k.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
                {
                    h.tags
                        .insert(k.to_string(), percent_decode(v).map_err(bad)?);
                } else if is_ident(k, true) {
                    let v: i64 = v.parse().map_err(|_| bad(format!("bad value `{f}`")))?;
                    if h.params.insert(k.to_string(), v).is_some() {
                        return Err(bad(format!("repeated parameter `{k}`")));
                    }
                } else {
                    return Err(bad(format!("unknown field `{f}`")));
                }
            } else {
                return Err(bad(format!("unknown field `{f}`")));
            }
        }
        h.players = players.ok_or_else(|| bad("missing players field `P<n>`".into()))?;
        Ok(h)
    }

    /// The header line (no trailing newline).
    pub fn to_line(&self) -> String {
        let mut s = format!("{MAGIC} {}", self.game);
        if let Some(p) = &self.preset {
            let _ = write!(s, " @{p}");
        }
        for (k, v) in &self.params {
            let _ = write!(s, " {k}={v}");
        }
        if let Some(h) = &self.hash {
            let _ = write!(s, " #{h}");
        }
        let _ = write!(s, " P{}", self.players);
        if self.seed != 0 || self.chance_from_seed {
            let _ = write!(
                s,
                " S{}{}",
                self.seed,
                if self.chance_from_seed { "~" } else { "" }
            );
        }
        match self.result {
            Some(HeaderResult::Winner(w)) => {
                let _ = write!(s, " W{w}");
            }
            Some(HeaderResult::Draw) => s.push_str(" W-"),
            None => {}
        }
        if let Some(n) = self.moves {
            let _ = write!(s, " M{n}");
        }
        for (seat, name) in &self.names {
            let _ = write!(s, " N{seat}={}", percent_encode(name));
        }
        for (k, v) in &self.tags {
            let _ = write!(s, " {k}={}", percent_encode(v));
        }
        s
    }
}

fn is_ident(s: &str, param: bool) -> bool {
    let mut b = s.bytes();
    let first_ok = match b.next() {
        Some(c) if param => c.is_ascii_lowercase() || c == b'_',
        Some(c) => c.is_ascii_lowercase() || c.is_ascii_digit(),
        None => false,
    };
    first_ok
        && s.len() <= 64
        && b.all(|c| {
            c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || (!param && c == b'-')
        })
}

fn digits_after(s: &str, prefix: char) -> Option<&str> {
    s.strip_prefix(prefix)
        .filter(|r| !r.is_empty() && r.len() <= 20 && r.bytes().all(|b| b.is_ascii_digit()))
}

fn is_seed(r: &str) -> bool {
    let n = r.strip_suffix('~').unwrap_or(r);
    !n.is_empty() && n.len() <= 20 && n.bytes().all(|b| b.is_ascii_digit())
}

/// Escapes whitespace, control characters, `%` and `=`; other characters (Vietnamese included)
/// stay readable.
fn percent_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if c.is_whitespace() || c.is_control() || c == '%' || c == '=' {
            let mut buf = [0u8; 4];
            for b in c.encode_utf8(&mut buf).bytes() {
                let _ = write!(out, "%{b:02X}");
            }
        } else {
            out.push(c);
        }
    }
    out
}

fn percent_decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = s
                .get(i + 1..i + 3)
                .and_then(|h| u8::from_str_radix(h, 16).ok())
                .ok_or_else(|| format!("bad escape in `{s}`"))?;
            out.push(hex);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| format!("bad UTF-8 in `{s}`"))
}

// ---------------------------------------------------------------------------------------------
// Token alphabet (derived from the spec)
// ---------------------------------------------------------------------------------------------

#[derive(Clone, Copy)]
enum ArgFmt {
    /// Grid cell: column letters (`a`..`z`, `aa`..) + row number counted from the bottom (`h8`).
    Coord {
        rows: u32,
        cols: u32,
    },
    /// Range with constant bounds spanning at most 26 values: one letter, `a` = `min`.
    Letter {
        min: i64,
    },
    Decimal,
}

struct Alphabet {
    /// Per action (index in the compiled game): format of each argument.
    args: Vec<Vec<ArgFmt>>,
    /// Per chance event: label of each outcome.
    chance: Vec<Vec<String>>,
}

fn const_eval(e: &IExpr) -> Option<i64> {
    let all = |v: &[IExpr]| v.iter().map(const_eval).collect::<Option<Vec<i64>>>();
    match e {
        IExpr::Lit(v) => Some(*v),
        IExpr::Add(v) => all(v)?.into_iter().try_fold(0i64, |a, b| a.checked_add(b)),
        IExpr::Mul(v) => all(v)?.into_iter().try_fold(1i64, |a, b| a.checked_mul(b)),
        IExpr::Sub(b) => const_eval(&b.0)?.checked_sub(const_eval(&b.1)?),
        IExpr::Min(v) => all(v)?.into_iter().min(),
        IExpr::Max(v) => all(v)?.into_iter().max(),
        _ => None,
    }
}

impl Alphabet {
    fn new(game: &Game) -> Alphabet {
        let def = &game.0;
        let grid = !matches!(def.spec.components.board, Board::Graph(_));
        let args = def
            .actions
            .iter()
            .map(|a| {
                a.args
                    .iter()
                    .map(|(_, d)| match d {
                        IDomain::Cell | IDomain::Reach(_) if grid => ArgFmt::Coord {
                            rows: def.rows,
                            cols: def.cols,
                        },
                        IDomain::Cell | IDomain::Reach(_) => ArgFmt::Decimal,
                        IDomain::Range(lo, hi) => match (const_eval(lo), const_eval(hi)) {
                            (Some(lo), Some(hi)) if hi >= lo && hi - lo < 26 => {
                                ArgFmt::Letter { min: lo }
                            }
                            _ => ArgFmt::Decimal,
                        },
                    })
                    .collect()
            })
            .collect();
        let faces: BTreeMap<&str, &Vec<i64>> = def
            .spec
            .components
            .dice
            .iter()
            .map(|d| (d.id.as_str(), &d.faces))
            .collect();
        let chance = def
            .chance
            .iter()
            .zip(&def.spec.chance)
            .map(|(c, ev)| {
                let by_index: Vec<String> = (0..c.outcomes.len()).map(|i| i.to_string()).collect();
                match &ev.source {
                    ChanceSource::Die { die, .. } => {
                        let labels: Vec<String> = faces
                            .get(die.as_str())
                            .map(|f| f.iter().map(|v| v.to_string()).collect())
                            .unwrap_or_default();
                        let mut uniq = labels.clone();
                        uniq.sort();
                        uniq.dedup();
                        if labels.len() == c.outcomes.len() && uniq.len() == labels.len() {
                            labels
                        } else {
                            by_index
                        }
                    }
                    ChanceSource::Weighted(_) => by_index,
                }
            })
            .collect();
        Alphabet { args, chance }
    }

    fn render_arg(fmt: ArgFmt, v: i64, out: &mut String) {
        match fmt {
            ArgFmt::Coord { rows, cols } if v >= 0 && (v as u64) < rows as u64 * cols as u64 => {
                let (r, c) = (v as u32 / cols, v as u32 % cols);
                // Bijective base 26: a..z, aa..az, ...
                let mut n = c + 1;
                let mut letters = Vec::new();
                while n > 0 {
                    n -= 1;
                    letters.push((b'a' + (n % 26) as u8) as char);
                    n /= 26;
                }
                out.extend(letters.iter().rev());
                let _ = write!(out, "{}", rows - r);
            }
            ArgFmt::Letter { min } if (0..26).contains(&(v - min)) => {
                out.push((b'a' + (v - min) as u8) as char);
            }
            _ => {
                let _ = write!(out, "{v}");
            }
        }
    }

    /// Candidate tokens of each legal move at `state`, from shortest to longest form.
    fn candidates(&self, state: &State, legal: &[Move]) -> Vec<Vec<String>> {
        if let Some(ev) = state.pending_chance_event() {
            let labels = &self.chance[ev as usize];
            return legal
                .iter()
                .map(|m| {
                    let i = m.args.iter().next().map(|(_, v)| v).unwrap_or(0);
                    vec![
                        labels
                            .get(i as usize)
                            .cloned()
                            .unwrap_or_else(|| i.to_string()),
                    ]
                })
                .collect();
        }
        let def = &state.game().0;
        legal
            .iter()
            .map(|m| {
                let fmts = def
                    .actions
                    .iter()
                    .position(|a| a.name == m.action)
                    .map(|i| self.args[i].as_slice())
                    .unwrap_or(&[]);
                let mut args = String::new();
                for (k, (_, v)) in m.args.iter().enumerate() {
                    let fmt = fmts.get(k).copied().unwrap_or(ArgFmt::Decimal);
                    let mut piece = String::new();
                    Self::render_arg(fmt, v, &mut piece);
                    // Two numbers in a row need a separator to stay unambiguous.
                    let digit_end = args.ends_with(|c: char| c.is_ascii_digit());
                    if digit_end && piece.starts_with(|c: char| c.is_ascii_digit() || c == '-') {
                        args.push(',');
                    }
                    args.push_str(&piece);
                }
                let name = m.action.as_str();
                let mut forms = Vec::with_capacity(3);
                if !args.is_empty() {
                    forms.push(args.clone());
                }
                if let Some(c) = name.chars().next().filter(char::is_ascii_alphabetic) {
                    forms.push(format!("{}{args}", c.to_ascii_uppercase()));
                }
                forms.push(format!("[{name}]{args}"));
                forms
            })
            .collect()
    }
}

/// How often each form occurs among `cands`; a form names a move only when it occurs once.
fn form_counts(cands: &[Vec<String>]) -> BTreeMap<&str, usize> {
    let mut count = BTreeMap::new();
    for f in cands.iter().flatten() {
        *count.entry(f.as_str()).or_default() += 1;
    }
    count
}

/// Shortest of `forms` that names one legal move only.
fn shortest_form<'a>(forms: &'a [String], count: &BTreeMap<&str, usize>) -> Option<&'a str> {
    forms
        .iter()
        .map(String::as_str)
        .find(|f| count.get(f) == Some(&1))
}

// ---------------------------------------------------------------------------------------------
// Codes of single moves
// ---------------------------------------------------------------------------------------------

/// A legal move with its code, the token that names it in a movetext.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CodedMove {
    pub code: String,
    #[serde(rename = "move")]
    pub mv: Move,
}

/// Every legal move at `state` with its code, in the order of [`State::legal_moves`]. Forced moves,
/// which a movetext leaves out, have a code too. Codes are distinct and only meaningful at `state`.
pub fn coded_moves(state: &State) -> Result<Vec<CodedMove>, NotationError> {
    let legal = state.legal_moves();
    let cands = Alphabet::new(state.game()).candidates(state, &legal);
    let count = form_counts(&cands);
    legal
        .iter()
        .zip(&cands)
        .map(|(mv, forms)| {
            let code = shortest_form(forms, &count).ok_or_else(|| NotationError::Move {
                index: state.move_count() as usize,
                message: format!("{mv} cannot be told apart"),
            })?;
            Ok(CodedMove {
                code: code.to_string(),
                mv: *mv,
            })
        })
        .collect()
}

/// Code of `mv` at `state`; fails with `illegal_move` if `mv` is not legal there.
pub fn move_code(state: &State, mv: &Move) -> Result<String, NotationError> {
    coded_moves(state)?
        .into_iter()
        .find(|c| c.mv == *mv)
        .map(|c| c.code)
        .ok_or_else(|| NotationError::Move {
            index: state.move_count() as usize,
            message: format!("{mv} is not legal"),
        })
}

/// The legal move at `state` named by `code`. Like a movetext reader it also accepts the longer
/// forms (`Ea`, `[enter]a`) as long as they name one move only. The code must match in full:
/// spaces and comments are not skipped. Fails with `bad_token` otherwise.
pub fn move_from_code(state: &State, code: &str) -> Result<Move, NotationError> {
    let legal = state.legal_moves();
    let cands = Alphabet::new(state.game()).candidates(state, &legal);
    let mut hits = legal
        .iter()
        .zip(&cands)
        .filter(|(_, forms)| forms.iter().any(|f| f == code))
        .map(|(mv, _)| *mv);
    let bad = |what: &str| NotationError::Token {
        pos: 0,
        message: format!("`{}` {what}", code.chars().take(64).collect::<String>()),
    };
    match (hits.next(), hits.next()) {
        (Some(mv), None) => Ok(mv),
        (Some(_), Some(_)) => Err(bad("is ambiguous here")),
        (None, _) => Err(bad("is not a legal move here")),
    }
}

// ---------------------------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------------------------

/// How chance outcomes are written.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChanceMode {
    /// Omit them (`S<seed>~`) when every outcome follows the seed, otherwise write them.
    #[default]
    Auto,
    /// Always write them (readable dice).
    Explicit,
    /// Omit them; fails if an outcome does not follow the seed.
    Seed,
}

/// Options of [`encode`].
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct EncodeOptions {
    pub chance: ChanceMode,
    /// Space between turns of different players, lines wrapped at 72 characters.
    pub pretty: bool,
    pub names: BTreeMap<u8, String>,
    pub tags: BTreeMap<String, String>,
}

/// Shortest way to write the bound parameters: overrides of the defaults, or a preset plus
/// overrides of that preset (preset preferred on ties). A preset the caller chose (`keep`) is
/// kept for readability, with only the overrides it needs.
fn shortest_variant(spec: &RuleSpec, bound: &BTreeMap<String, i64>, keep: Option<&str>) -> Variant {
    let defaults: BTreeMap<&str, i64> = spec
        .parameters
        .iter()
        .map(|p| (p.name.as_str(), p.default))
        .collect();
    let diff = |base: &BTreeMap<&str, i64>| -> BTreeMap<String, i64> {
        bound
            .iter()
            .filter(|(k, v)| base.get(k.as_str()) != Some(v))
            .map(|(k, v)| (k.clone(), *v))
            .collect()
    };
    let cost = |v: &Variant| {
        v.preset.as_ref().map_or(0, |p| p.len() + 2)
            + v.params
                .iter()
                .map(|(k, x)| k.len() + x.to_string().len() + 2)
                .sum::<usize>()
    };
    let mut best = Variant {
        preset: None,
        params: diff(&defaults),
    };
    for (name, preset) in &spec.presets {
        if keep.is_some_and(|k| k != name) {
            continue;
        }
        let mut base = defaults.clone();
        for (k, v) in &preset.params {
            base.insert(k.as_str(), *v);
        }
        let cand = Variant {
            preset: Some(name.clone()),
            params: diff(&base),
        };
        let better =
            cost(&cand) < cost(&best) || best.preset.is_none() && cost(&cand) == cost(&best);
        if keep.is_some() || better {
            best = cand;
        }
    }
    best
}

/// Writes `record` (played on `spec` with `variant`) as notation.
pub fn encode_with_variant(
    spec: &RuleSpec,
    variant: &Variant,
    record: &GameRecord,
    opts: &EncodeOptions,
) -> Result<String, NotationError> {
    let game = Game::new(spec, variant)?;
    if game.spec_hash() != record.spec_hash {
        return Err(NotationError::SpecHash {
            notation: record.spec_hash.clone(),
            game: game.spec_hash().to_string(),
        });
    }
    let line = Line {
        seed: record.seed,
        players: record.players,
        moves: &record.moves,
    };
    let (text, end) = write_notation(spec, variant, &game, &line, opts)?;
    if let Some(result) = GameResult::of(&end)
        && result != record.result
    {
        return Err(NotationError::Result {
            header: serde_json::to_string(&record.result).unwrap_or_default(),
            replay: serde_json::to_string(&result).unwrap_or_default(),
        });
    }
    Ok(text)
}

/// Writes the `moves` played so far on `spec` with `variant`, whether or not they finish the game.
/// `moves` holds every move, forced moves and chance outcomes included, as in
/// [`GameRecord::moves`]. An unfinished game gets the field `M<n>`, so that [`decode`] returns the
/// same moves and state; a finished one is written exactly as by [`encode_with_variant`].
pub fn encode_moves(
    spec: &RuleSpec,
    variant: &Variant,
    seed: u64,
    players: u8,
    moves: &[Move],
    opts: &EncodeOptions,
) -> Result<String, NotationError> {
    let game = Game::new(spec, variant)?;
    let line = Line {
        seed,
        players,
        moves,
    };
    write_notation(spec, variant, &game, &line, opts).map(|(text, _)| text)
}

/// Moves played from the start of a game.
struct Line<'a> {
    seed: u64,
    players: u8,
    moves: &'a [Move],
}

/// Header and movetext of `line`, and the state it reaches. `game` is `spec` with `variant`.
fn write_notation(
    spec: &RuleSpec,
    variant: &Variant,
    game: &Game,
    line: &Line,
    opts: &EncodeOptions,
) -> Result<(String, State), NotationError> {
    let alphabet = Alphabet::new(game);
    let text = |from_seed| movetext(game, &alphabet, line, from_seed, opts.pretty);
    let ((body, chance_from_seed), end) = match opts.chance {
        ChanceMode::Explicit => text(false)?,
        ChanceMode::Seed => text(true)?,
        ChanceMode::Auto => match text(true) {
            Err(NotationError::Move { .. }) => text(false)?,
            other => other?,
        },
    };
    let result = GameResult::of(&end);
    // Same bound parameters, hence the same rules and hash as `game`.
    let short = shortest_variant(spec, game.params(), variant.preset.as_deref());
    let header = Header {
        game: spec.id.clone(),
        preset: short.preset,
        params: short.params,
        hash: Some(game.spec_hash()[..HASH_PREFIX_LEN].to_string()),
        players: line.players,
        seed: line.seed,
        chance_from_seed,
        result: result.as_ref().map(HeaderResult::of),
        moves: match result {
            Some(_) => None,
            None => Some(u32::try_from(line.moves.len()).map_err(|_| NotationError::TooLong)?),
        },
        names: opts.names.clone(),
        tags: opts.tags.clone(),
    };
    let mut out = header.to_line();
    out.push('\n');
    out.push_str(&body);
    if !body.is_empty() {
        out.push('\n');
    }
    Ok((out, end))
}

/// Writes `record` as notation; the variant comes from `record.params` (all bound parameters, as
/// [`GameRecord::new`] fills them).
pub fn encode(
    spec: &RuleSpec,
    record: &GameRecord,
    opts: &EncodeOptions,
) -> Result<String, NotationError> {
    let variant = Variant {
        preset: None,
        params: record.params.clone(),
    };
    encode_with_variant(spec, &variant, record, opts)
}

/// Movetext of `line`; returns `((text, chance_from_seed), final state)`.
fn movetext(
    game: &Game,
    alphabet: &Alphabet,
    line: &Line,
    from_seed: bool,
    pretty: bool,
) -> Result<((String, bool), State), NotationError> {
    let mut state = State::new(game, line.seed, line.players).map_err(NotationError::Setup)?;
    let mut out = String::new();
    let mut line_start = 0usize;
    let mut need_space = false;
    let mut last_player: Option<u8> = None;
    let mut used_seed = false;
    for (index, mv) in line.moves.iter().enumerate() {
        let reject = |message: String| NotationError::Move { index, message };
        let legal = state.legal_moves();
        let Some(pos) = legal.iter().position(|m| m == mv) else {
            return Err(reject(format!("{mv} is not legal")));
        };
        let token = if legal.len() == 1 {
            None
        } else if state.is_chance_node() && from_seed {
            if state.sample_chance().as_ref() != Some(mv) {
                return Err(reject("chance outcome does not follow the seed".into()));
            }
            used_seed = true;
            None
        } else {
            let cands = alphabet.candidates(&state, &legal);
            let token = shortest_form(&cands[pos], &form_counts(&cands))
                .ok_or_else(|| reject("move cannot be told apart".into()))?
                .to_string();
            let prefix = cands
                .iter()
                .flatten()
                .any(|f| f.len() > token.len() && f.starts_with(token.as_str()));
            Some((token, prefix))
        };
        if let Some((token, prefix)) = token {
            let player = state.current_player();
            if pretty && !out.is_empty() {
                if out.len() - line_start + token.len() + 1 > PRETTY_WIDTH {
                    out.push('\n');
                    line_start = out.len();
                    need_space = false;
                } else if player != last_player {
                    need_space = true;
                }
            }
            if need_space {
                out.push(' ');
            }
            out.push_str(&token);
            need_space = prefix;
            last_player = player;
        }
        state
            .apply_in_place(mv)
            .map_err(|e| reject(e.to_string()))?;
    }
    // A chance-free game never needs the flag.
    Ok(((out, from_seed && used_seed), state))
}

// ---------------------------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------------------------

/// A decoded notation.
#[derive(Debug, Clone)]
pub struct Decoded {
    pub header: Header,
    pub game: Game,
    /// Every move, forced moves and chance outcomes included (as in [`GameRecord::moves`]).
    pub moves: Vec<Move>,
    pub state: State,
}

impl Decoded {
    /// The game record, if the game is finished.
    pub fn record(&self) -> Option<GameRecord> {
        GameRecord::new(&self.state, self.moves.clone())
    }
}

/// Reads a notation for `spec` (the spec whose id is [`Header::game`]): builds the game from the
/// header's variant, checks the hash prefix and replays every move through the engine.
pub fn decode(spec: &RuleSpec, text: &str) -> Result<Decoded, NotationError> {
    let header = Header::parse(text)?;
    if header.game != spec.id {
        return Err(NotationError::WrongGame {
            notation: header.game.clone(),
            spec: spec.id.clone(),
        });
    }
    let game = Game::new(spec, &header.variant())?;
    if let Some(h) = &header.hash
        && !game.spec_hash().starts_with(h.as_str())
    {
        return Err(NotationError::SpecHash {
            notation: h.clone(),
            game: game.spec_hash().to_string(),
        });
    }
    let alphabet = Alphabet::new(&game);
    let body_start = text.find('\n').map_or(text.len(), |i| i + 1);
    let body = &text[body_start..];
    let mut state = State::new(&game, header.seed, header.players).map_err(NotationError::Setup)?;
    let mut moves = Vec::new();
    let mut i = 0usize;
    loop {
        let stop = header.moves.is_some_and(|n| moves.len() >= n as usize);
        if state.is_terminal() || stop {
            break;
        }
        if moves.len() >= MAX_DECODED_MOVES {
            return Err(NotationError::TooLong);
        }
        let index = moves.len();
        let mv = if state.is_chance_node() && header.chance_from_seed {
            state.sample_chance().expect("chance node has an outcome")
        } else {
            let legal = state.legal_moves();
            if legal.len() == 1 {
                legal[0]
            } else {
                i = skip_blank(body, i);
                if i >= body.len() {
                    break;
                }
                let cands = alphabet.candidates(&state, &legal);
                let mut by_form: BTreeMap<&str, Option<usize>> = BTreeMap::new();
                for (k, forms) in cands.iter().enumerate() {
                    for f in forms {
                        by_form
                            .entry(f.as_str())
                            .and_modify(|e| *e = None)
                            .or_insert(Some(k));
                    }
                }
                let rest = &body[i..];
                let (form, hit) = by_form
                    .iter()
                    .filter(|(f, _)| rest.starts_with(*f))
                    .max_by_key(|(f, _)| f.len())
                    .ok_or_else(|| NotationError::Token {
                        pos: body_start + i,
                        message: format!(
                            "`{}` is not a legal move here",
                            rest.chars().take(8).collect::<String>()
                        ),
                    })?;
                let k = hit.ok_or_else(|| NotationError::Token {
                    pos: body_start + i,
                    message: format!("`{form}` is ambiguous here"),
                })?;
                i += form.len();
                legal[k]
            }
        };
        state.apply_in_place(&mv).map_err(|e| NotationError::Move {
            index,
            message: e.to_string(),
        })?;
        moves.push(mv);
    }
    i = skip_blank(body, i);
    if i < body.len() {
        return Err(NotationError::Token {
            pos: body_start + i,
            message: if state.is_terminal() {
                "text after the end of the game".into()
            } else {
                format!("text after move {} (`M` field)", moves.len())
            },
        });
    }
    if let Some(n) = header.moves
        && n as usize != moves.len()
    {
        return Err(NotationError::MoveCount {
            header: n,
            replay: moves.len(),
        });
    }
    let replay = GameResult::of(&state).map(|r| HeaderResult::of(&r));
    if let Some(h) = header.result
        && Some(h) != replay
    {
        return Err(NotationError::Result {
            header: format!("{h:?}"),
            replay: replay.map_or_else(|| "unfinished game".to_string(), |r| format!("{r:?}")),
        });
    }
    Ok(Decoded {
        header,
        game,
        moves,
        state,
    })
}

/// Skips whitespace and `;` comments (to end of line).
fn skip_blank(s: &str, mut i: usize) -> usize {
    let b = s.as_bytes();
    while i < b.len() {
        if b[i].is_ascii_whitespace() {
            i += 1;
        } else if b[i] == b';' {
            while i < b.len() && b[i] != b'\n' {
                i += 1;
            }
        } else {
            break;
        }
    }
    i
}
