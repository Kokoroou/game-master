//! Hand-written reference tests for a spec, as data.
//!
//! A [`RefSuite`] (`games/<base>/variants/<id>.ref.json`) holds the rule text of a variant (the
//! input of the GĐ2 rules-to-spec pipeline) and scenarios: a move sequence from a seeded start
//! and what must hold afterwards. Suites are written by hand **before** any pipeline run, so
//! they judge a generated spec independently of how it was produced (`gm reftest`).

use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::SpecError;
use crate::game::Game;
use crate::moves::Move;
use crate::spec::RuleSpec;
use crate::state::State;
use crate::variant::Variant;

/// The only reference suite format version understood by this engine.
pub const REF_VERSION: &str = "0";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RefSuite {
    pub ref_version: String,
    /// Id of the variant (spec or diff) the suite is for.
    pub variant: String,
    /// Id of the base game the rule text refers to.
    pub base: String,
    /// The variant's rules in plain Vietnamese, relative to the base game (pipeline input).
    pub rule_text: String,
    pub cases: Vec<RefCase>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RefCase {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<String, i64>,
    /// Number of players (default: the spec's minimum).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub players: Option<u8>,
    #[serde(default)]
    pub seed: u64,
    /// Moves from the start, chance outcomes included; each must be legal.
    #[serde(default)]
    #[schemars(with = "Vec<Value>")]
    pub moves: Vec<Move>,
    pub expect: Expect,
}

/// What must hold after the moves. Every given field is checked.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Expect {
    /// Moves that must be legal now.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schemars(with = "Vec<Value>")]
    pub legal: Vec<Move>,
    /// Moves that must be rejected now.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[schemars(with = "Vec<Value>")]
    pub illegal: Vec<Move>,
    /// Exact number of legal moves.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub legal_count: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub terminal: Option<bool>,
    /// Winning seat (`null` = draw); implies `terminal: true`.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        serialize_with = "serde_with_null::serialize",
        deserialize_with = "serde_with_null::deserialize"
    )]
    #[schemars(with = "Option<u8>")]
    pub winner: Option<Option<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub returns: Option<Vec<i64>>,
    /// JSON that must be contained in the state snapshot (`State::to_json`): objects match
    /// key by key, arrays element by element (same length), scalars exactly.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<Value>,
}

/// `Option<Option<T>>` where a present `null` is `Some(None)`.
mod serde_with_null {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};

    pub fn serialize<S: Serializer>(v: &Option<Option<u8>>, s: S) -> Result<S::Ok, S::Error> {
        v.as_ref().expect("skipped when None").serialize(s)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Option<u8>>, D::Error> {
        Option::<u8>::deserialize(d).map(Some)
    }
}

/// Result of running a suite.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct RefReport {
    pub passed: usize,
    /// `(case name, reason)`.
    pub failed: Vec<(String, String)>,
}

impl RefReport {
    pub fn ok(&self) -> bool {
        self.failed.is_empty()
    }
}

impl RefSuite {
    pub fn from_json(json: &str) -> Result<RefSuite, SpecError> {
        let s: RefSuite = serde_json::from_str(json)
            .map_err(|e| SpecError::new(format!("reference suite parse error: {e}")))?;
        if s.ref_version != REF_VERSION {
            return Err(SpecError::new(format!(
                "unsupported ref_version `{}` (expected `{REF_VERSION}`)",
                s.ref_version
            )));
        }
        Ok(s)
    }

    /// Runs every case against `spec`. A case fails (it does not abort the run) when its
    /// variant does not load, a move is rejected or an expectation does not hold.
    pub fn run(&self, spec: &RuleSpec) -> RefReport {
        let mut report = RefReport::default();
        for case in &self.cases {
            match run_case(spec, case) {
                Ok(()) => report.passed += 1,
                Err(e) => report.failed.push((case.name.clone(), e)),
            }
        }
        report
    }
}

fn run_case(spec: &RuleSpec, case: &RefCase) -> Result<(), String> {
    let variant = Variant {
        preset: case.preset.clone(),
        params: case.params.clone(),
    };
    let game = Game::new(spec, &variant).map_err(|e| e.to_string())?;
    let players = case.players.unwrap_or(game.player_range().0);
    let mut s = State::new(&game, case.seed, players).map_err(|e| e.to_string())?;
    for (i, mv) in case.moves.iter().enumerate() {
        s = s
            .apply(mv)
            .map_err(|e| format!("move {i} {mv} rejected: {e}"))?;
    }
    check(&s, &case.expect)
}

fn check(s: &State, e: &Expect) -> Result<(), String> {
    let legal = s.legal_moves();
    for mv in &e.legal {
        if !legal.contains(mv) {
            return Err(format!("{mv} should be legal"));
        }
    }
    for mv in &e.illegal {
        if legal.contains(mv) || s.apply(mv).is_ok() {
            return Err(format!("{mv} should be illegal"));
        }
    }
    if let Some(n) = e.legal_count
        && legal.len() != n
    {
        return Err(format!("{} legal moves, expected {n}", legal.len()));
    }
    let terminal = e.terminal.or(e.winner.map(|_| true));
    if let Some(t) = terminal
        && s.is_terminal() != t
    {
        return Err(format!("terminal = {}, expected {t}", s.is_terminal()));
    }
    if let Some(w) = e.winner {
        let actual = match s.outcome() {
            Some(crate::state::Outcome::Winner(x)) => Some(x),
            _ => None,
        };
        if actual != w {
            return Err(format!("winner {actual:?}, expected {w:?}"));
        }
    }
    if let Some(r) = &e.returns
        && s.returns() != *r
    {
        return Err(format!("returns {:?}, expected {r:?}", s.returns()));
    }
    if let Some(want) = &e.state {
        let snap = serde_json::to_value(s.snapshot()).expect("snapshot serializes");
        contains(&snap, want, "")?;
    }
    Ok(())
}

fn contains(actual: &Value, want: &Value, path: &str) -> Result<(), String> {
    match (actual, want) {
        (Value::Object(a), Value::Object(w)) => {
            for (k, wv) in w {
                let av = a
                    .get(k)
                    .ok_or_else(|| format!("state{path}: no key `{k}`"))?;
                contains(av, wv, &format!("{path}.{k}"))?;
            }
            Ok(())
        }
        (Value::Array(a), Value::Array(w)) if a.len() == w.len() => {
            for (i, (av, wv)) in a.iter().zip(w).enumerate() {
                contains(av, wv, &format!("{path}[{i}]"))?;
            }
            Ok(())
        }
        _ if actual == want => Ok(()),
        _ => Err(format!("state{path} = {actual}, expected {want}")),
    }
}
