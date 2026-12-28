//! `analyze_variant`: validity, size and a bounded, seeded balance report of one game or variant.
//!
//! Runtime is bounded without a clock, so the output is a pure function of the input: the request
//! has hard upper limits, and the number of simulated games is scaled down when a few seeded
//! random games predict more than [`WORK_BUDGET`] engine moves.

use std::collections::BTreeMap;

use gm_bot::report::{BalanceReport, ReportConfig, balance_report};
use gm_bot::sim::{BotSpec, play_game};
use gm_core::diff::SpecDiff;
use gm_core::{Game, State};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Baseline self-play games: default and upper limit.
pub const DEFAULT_GAMES: u64 = 200;
pub const MAX_GAMES: u64 = 2_000;
/// Games of the skill bot against the random bot: default and upper limit.
pub const DEFAULT_SKILL_GAMES: u64 = 40;
pub const MAX_SKILL_GAMES: u64 = 200;
/// Player decisions after which a game is truncated: default and upper limit.
pub const DEFAULT_MAX_DECISIONS: u32 = 1_000;
pub const MAX_MAX_DECISIONS: u32 = 2_000;
/// Engine moves (search playouts included) one analysis aims not to exceed.
pub const WORK_BUDGET: u64 = 20_000_000;

/// Seeded random games used to predict the cost of the simulation.
const PROBE_GAMES: u64 = 8;
/// Baseline games kept even when the budget would allow fewer.
const MIN_GAMES: u64 = 10;
/// Chance events in a row after which the rules are considered broken.
const MAX_CHANCE_CHAIN: usize = 1_000;
/// Boards larger than this make every move proportionally more expensive.
const CELLS_PER_UNIT: u64 = 256;

#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
pub struct AnalyzeInput {
    /// Base game id from `list_games`. May be omitted when `diff` or `variant_id` is given.
    #[serde(default)]
    pub game: Option<String>,
    /// A `variant_id` returned by `load_variant`; then omit `diff`, `preset` and `params`.
    #[serde(default)]
    pub variant_id: Option<String>,
    /// Structural variant, same format as in `load_variant`.
    #[serde(default)]
    pub diff: Option<SpecDiff>,
    /// Preset of the base game, or one added by `diff`.
    #[serde(default)]
    pub preset: Option<String>,
    /// Parameter overrides applied after the preset.
    #[serde(default)]
    pub params: Option<BTreeMap<String, i64>>,
    /// Number of players. Defaults to the game's minimum.
    #[serde(default)]
    pub players: Option<u8>,
    /// Seed of the simulation (default 0). Same rules and same input give the same output.
    #[serde(default)]
    pub seed: Option<u64>,
    /// Games between random bots (default 200, 1..=2000).
    #[serde(default)]
    pub games: Option<u64>,
    /// Games of the `easy` bot against random bots (default 40, 1..=200).
    #[serde(default)]
    pub skill_games: Option<u64>,
    /// Player decisions after which a game is truncated (default 1000, 1..=2000).
    #[serde(default)]
    pub max_decisions: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct AnalyzedVariant {
    /// Id of the built-in base game.
    pub game: String,
    pub spec_id: String,
    pub name: String,
    pub spec_hash: String,
    /// Bound parameter values.
    pub params: BTreeMap<String, i64>,
    /// One line per operation of the diff (empty without a diff).
    pub changes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct VariantSize {
    pub cells: u32,
    /// Grid dimensions; `null` for graph boards.
    pub rows: Option<u32>,
    pub cols: Option<u32>,
    /// Number of action kinds in the rules.
    pub actions: u32,
    pub min_players: u8,
    pub max_players: u8,
    /// Player count that was analysed.
    pub players: u8,
    /// Legal moves of the first decision (seeded dice resolved first).
    pub initial_legal_moves: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct AnalysisLimits {
    pub seed: u64,
    pub max_decisions: u32,
    pub games_requested: u64,
    /// Baseline games actually played.
    pub games: u64,
    pub skill_games_requested: u64,
    /// Skill-bot games actually played.
    pub skill_games: u64,
    /// Predicted engine moves of the games played.
    pub estimated_moves: u64,
    pub work_budget: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct AnalyzeOutput {
    /// The rules load and the simulated games run without a rule error.
    pub valid: bool,
    /// Why the variant is not valid (empty when it is).
    pub errors: Vec<String>,
    /// Things to look at before trusting the numbers.
    pub warnings: Vec<String>,
    /// `null` when the rules do not load.
    pub variant: Option<AnalyzedVariant>,
    pub size: Option<VariantSize>,
    pub limits: Option<AnalysisLimits>,
    /// Balance report v0, same JSON as `gm report`.
    pub report: Option<Value>,
    /// The same report as a short Vietnamese Markdown page.
    pub summary: Option<String>,
}

impl AnalyzeOutput {
    pub(crate) fn invalid(error: String) -> AnalyzeOutput {
        AnalyzeOutput {
            valid: false,
            errors: vec![error],
            warnings: Vec::new(),
            variant: None,
            size: None,
            limits: None,
            report: None,
            summary: None,
        }
    }
}

/// A validated request, ready to simulate without the session table.
pub struct AnalysisJob(pub(crate) Job);

pub(crate) enum Job {
    /// The rules do not load: nothing to simulate.
    Invalid(Box<AnalyzeOutput>),
    Run(Box<Run>),
}

pub(crate) struct Run {
    pub game: Game,
    pub variant: AnalyzedVariant,
    pub players: u8,
    pub seed: u64,
    pub games: u64,
    pub skill_games: u64,
    pub max_decisions: u32,
}

/// `value` or `default`, within `1..=max`.
pub(crate) fn bounded(
    name: &str,
    value: Option<u64>,
    default: u64,
    max: u64,
) -> Result<u64, String> {
    let v = value.unwrap_or(default);
    if (1..=max).contains(&v) {
        Ok(v)
    } else {
        Err(format!("`{name}` must be between 1 and {max}, got {v}"))
    }
}

impl AnalysisJob {
    /// Simulates. Can take from milliseconds to minutes, depending on the game.
    pub fn run(self) -> AnalyzeOutput {
        match self.0 {
            Job::Invalid(out) => *out,
            Job::Run(run) => run.run(),
        }
    }
}

#[derive(Debug, PartialEq)]
struct Plan {
    games: u64,
    skill_games: u64,
    estimated_moves: u64,
}

/// How many of the requested games fit [`WORK_BUDGET`], when a random game takes `decisions`
/// decisions and the skill bot runs `iterations` playouts per move. Baseline games get at most
/// half of the budget; neither series goes below a small minimum (or what was asked, if less).
fn plan(
    decisions: u64,
    cells: u32,
    players: u8,
    iterations: u32,
    games: u64,
    skill_games: u64,
) -> Plan {
    let players = u64::from(players);
    let weight = u64::from(cells).div_ceil(CELLS_PER_UNIT).max(1);
    let per_game = decisions * weight;
    // The skill bot moves in one seat and searches with playouts of half a game on average.
    let per_skill_game = per_game
        + decisions.div_ceil(players) * u64::from(iterations) * decisions.div_ceil(2) * weight;
    let games = games.min((WORK_BUDGET / 2 / per_game).max(MIN_GAMES));
    let left = WORK_BUDGET.saturating_sub(games * per_game);
    let skill_games = skill_games.min((left / per_skill_game).max(players));
    Plan {
        games,
        skill_games,
        estimated_moves: games * per_game + skill_games * per_skill_game,
    }
}

struct Probe {
    /// Mean player decisions of a random game.
    decisions: u64,
    initial_legal_moves: u32,
}

impl Run {
    fn probe(&self) -> Result<Probe, String> {
        let mut state =
            State::new(&self.game, self.seed, self.players).map_err(|e| e.to_string())?;
        let mut chain = 0;
        while !state.is_terminal() && state.is_chance_node() {
            chain += 1;
            if chain > MAX_CHANCE_CHAIN {
                return Err(chance_chain_error());
            }
            let mv = state.sample_chance().ok_or("chance node without outcome")?;
            state.apply_in_place(&mv).map_err(|e| e.to_string())?;
        }
        let initial_legal_moves = state.legal_moves().len() as u32;
        let mut total = 0;
        for i in 0..PROBE_GAMES {
            // A decision limit alone would not stop rules that only ever roll dice.
            let seed = self.seed.wrapping_add(i);
            check_chance_chains(&self.game, seed, self.players, self.max_decisions)?;
            let mut bots = (0..self.players as u64)
                .map(|seat| BotSpec::Random.build(seed.wrapping_add(1_000 + seat)))
                .collect::<Vec<_>>();
            let played = play_game(&self.game, seed, &mut bots, self.max_decisions)
                .map_err(|e| e.to_string())?;
            total += u64::from(played.decisions);
        }
        Ok(Probe {
            decisions: total.div_ceil(PROBE_GAMES).max(1),
            initial_legal_moves,
        })
    }

    fn run(self) -> AnalyzeOutput {
        let probe = match self.probe() {
            Ok(p) => p,
            Err(e) => return self.failed(e),
        };
        let spec = self.game.spec();
        let level = ReportConfig::new(self.players, self.games, self.seed);
        let iterations = match level.skill_bot {
            BotSpec::Mcts { iterations, .. } | BotSpec::Guided { iterations, .. } => iterations,
            BotSpec::Random | BotSpec::Theory | BotSpec::Greedy => 0,
            BotSpec::AlphaBeta { nodes } | BotSpec::Expectiminimax { nodes } => nodes,
            BotSpec::Retro { positions } => positions,
        };
        let Plan {
            games,
            skill_games,
            estimated_moves: estimated,
        } = plan(
            probe.decisions,
            self.game.cell_count(),
            self.players,
            iterations,
            self.games,
            self.skill_games,
        );

        let cfg = ReportConfig {
            games,
            skill_games,
            max_decisions: self.max_decisions,
            ..level
        };
        let report = match balance_report(&self.game, &cfg) {
            Ok(r) => r,
            Err(e) => return self.failed(e.to_string()),
        };

        let mut warnings = warnings(&report);
        if games < self.games || skill_games < self.skill_games {
            warnings.push(format!(
                "fewer games than requested ({games} of {}, skill {skill_games} of {}) to stay \
                 within the work budget; intervals are wider",
                self.games, self.skill_games
            ));
        }
        if estimated > WORK_BUDGET {
            warnings.push("this variant is expensive: the work budget is exceeded".to_string());
        }
        let (rows, cols) = if self.game.is_graph_board() {
            (None, None)
        } else {
            let (r, c) = self.game.grid_size();
            (Some(r), Some(c))
        };
        AnalyzeOutput {
            valid: true,
            errors: Vec::new(),
            warnings,
            size: Some(VariantSize {
                cells: self.game.cell_count(),
                rows,
                cols,
                actions: spec.actions.len() as u32,
                min_players: spec.players.min,
                max_players: spec.players.max,
                players: self.players,
                initial_legal_moves: probe.initial_legal_moves,
            }),
            limits: Some(AnalysisLimits {
                seed: self.seed,
                max_decisions: self.max_decisions,
                games_requested: self.games,
                games,
                skill_games_requested: self.skill_games,
                skill_games,
                estimated_moves: estimated,
                work_budget: WORK_BUDGET,
            }),
            summary: Some(report.to_markdown()),
            report: Some(serde_json::to_value(&report).expect("report serializes")),
            variant: Some(self.variant),
        }
    }

    fn failed(self, error: String) -> AnalyzeOutput {
        AnalyzeOutput {
            variant: Some(self.variant),
            ..AnalyzeOutput::invalid(error)
        }
    }
}

fn chance_chain_error() -> String {
    format!("more than {MAX_CHANCE_CHAIN} chance events in a row; check the variant's rules")
}

/// Plays one seeded random game move by move, failing on an endless run of chance events.
fn check_chance_chains(
    game: &Game,
    seed: u64,
    players: u8,
    max_decisions: u32,
) -> Result<(), String> {
    let mut state = State::new(game, seed, players).map_err(|e| e.to_string())?;
    let mut bot = BotSpec::Random.build(seed);
    let (mut decisions, mut chain) = (0, 0);
    while !state.is_terminal() && decisions < max_decisions {
        let mv = if state.is_chance_node() {
            chain += 1;
            if chain > MAX_CHANCE_CHAIN {
                return Err(chance_chain_error());
            }
            state.sample_chance().ok_or("chance node without outcome")?
        } else {
            chain = 0;
            decisions += 1;
            if state.legal_moves().is_empty() {
                return Err("a seat has to move but has no legal move".to_string());
            }
            bot.choose(&state)
        };
        state.apply_in_place(&mv).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn warnings(r: &BalanceReport) -> Vec<String> {
    let mut out = Vec::new();
    let truncated = r.termination.truncated.rate;
    if truncated > 0.0 {
        out.push(format!(
            "{:.1}% of random games reached the limit of {} decisions",
            truncated * 100.0,
            r.termination.max_decisions
        ));
    }
    if r.first_player_advantage.draws.rate >= 1.0 {
        out.push("every random game was a draw".to_string());
    } else if r
        .first_player_advantage
        .seats
        .iter()
        .any(|s| s.wins.rate == 0.0)
    {
        out.push("at least one seat never won a random game".to_string());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cheap_games_are_played_as_requested() {
        let p = plan(7, 9, 2, 100, MAX_GAMES, MAX_SKILL_GAMES);
        assert_eq!((p.games, p.skill_games), (MAX_GAMES, MAX_SKILL_GAMES));
        assert!(p.estimated_moves <= WORK_BUDGET);
    }

    #[test]
    fn expensive_games_are_cut_to_the_budget() {
        // About a 15x15 five-in-a-row.
        let p = plan(110, 225, 2, 100, 200, 200);
        assert_eq!(p.games, 200);
        assert!(p.skill_games < 200 && p.skill_games >= 2, "{p:?}");
        assert!(p.estimated_moves <= WORK_BUDGET);
    }

    #[test]
    fn a_minimum_is_kept_even_above_the_budget() {
        let p = plan(2_000, 1_024, 4, 100, 2_000, 200);
        assert_eq!((p.games, p.skill_games), (1_250, 4));
        assert!(p.estimated_moves > WORK_BUDGET);
        assert_eq!(plan(2_000, 1_024, 4, 100, 5, 1).skill_games, 1);
    }
}
