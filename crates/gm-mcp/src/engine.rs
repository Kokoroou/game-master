//! Session table and tool logic. Independent of the MCP transport.
//!
//! Every function takes plain inputs and returns serializable outputs (with JSON Schema), or a
//! human-readable error string. Sessions live in memory in a `BTreeMap` keyed by `game_id`.

use std::collections::BTreeMap;

use gm_bot::Level;
use gm_core::builtin::BUILTIN;
use gm_core::diff::{SpecDiff, apply_diff};
use gm_core::{Game, GameRecord, Move, RuleSpec, State, Variant};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::analyze::{
    AnalysisJob, AnalyzeInput, AnalyzeOutput, AnalyzedVariant, DEFAULT_GAMES,
    DEFAULT_MAX_DECISIONS, DEFAULT_SKILL_GAMES, Job, MAX_GAMES, MAX_MAX_DECISIONS, MAX_SKILL_GAMES,
    Run, bounded,
};
use crate::describe::{chance_value, describe_state};
use crate::explain::{Clause, Topic, change_clauses, change_lines, clauses, search};

/// Maximum number of simultaneous games in one process.
pub const MAX_SESSIONS: usize = 256;
/// Maximum number of distinct variants loaded in one process.
pub const MAX_VARIANTS: usize = 256;
/// Maximum number of chance events resolved in a row before a spec is considered broken.
const MAX_CHANCE_CHAIN: usize = 1000;
/// Number of legal moves listed inside an "illegal move" error message.
const ERROR_MOVE_LIST: usize = 40;
/// Number of root moves returned by `suggest_move`.
const SUGGEST_TOP: usize = 10;

/// Every tool, by the name the MCP server and `gm tool` use.
pub const TOOL_NAMES: [&str; 10] = [
    "list_games",
    "load_variant",
    "explain_rules",
    "analyze_variant",
    "new_game",
    "legal_moves",
    "play",
    "suggest_move",
    "get_state",
    "get_record",
];

// ---------------------------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------------------------

/// A move: an action id plus integer arguments.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct MoveJson {
    /// Action id, for example `"place"` or `"roll"`.
    pub action: String,
    /// Integer arguments by name, for example `{"cell": 4}`. Omit when the action has none.
    #[serde(default)]
    pub args: BTreeMap<String, i64>,
}

impl MoveJson {
    fn from_move(m: &Move) -> MoveJson {
        serde_json::from_value(serde_json::to_value(m).expect("move serializes"))
            .expect("move has action and args")
    }

    fn to_move(&self) -> Result<Move, String> {
        serde_json::from_value(json!({"action": self.action, "args": self.args}))
            .map_err(|e| format!("invalid move: {e}"))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct ParamInfo {
    pub name: String,
    pub description: String,
    pub default: i64,
    pub min: i64,
    pub max: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct PresetInfo {
    pub name: String,
    pub description: String,
    /// Parameter values this preset sets.
    pub params: BTreeMap<String, i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct GameInfo {
    pub id: String,
    pub name: String,
    pub description: String,
    pub min_players: u8,
    pub max_players: u8,
    pub params: Vec<ParamInfo>,
    pub presets: Vec<PresetInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct ListGamesOutput {
    pub games: Vec<GameInfo>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
pub struct NewGameInput {
    /// Game id from `list_games`, for example `"mnk"` or `"ludo"`. May be omitted when
    /// `variant_id` is given.
    #[serde(default)]
    pub game: String,
    /// A `variant_id` returned by `load_variant`. It fixes the rules, so `preset` and `params`
    /// must then be omitted.
    #[serde(default)]
    pub variant_id: Option<String>,
    /// Preset name from `list_games`, for example `"tictactoe"`. Optional.
    #[serde(default)]
    pub preset: Option<String>,
    /// Parameter overrides applied after the preset, for example `{"m": 5, "n": 5, "k": 4}`.
    #[serde(default)]
    pub params: Option<BTreeMap<String, i64>>,
    /// Number of players (seats 0..players-1). Defaults to the game's minimum.
    #[serde(default)]
    pub players: Option<u8>,
    /// Seed for dice and bots. The same seed and the same moves always give the same game.
    /// Defaults to the number of games created so far in this process.
    #[serde(default)]
    pub seed: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
pub struct LoadVariantInput {
    /// Base game id from `list_games`. May be omitted when `diff` names it in `base`.
    #[serde(default)]
    pub game: Option<String>,
    /// Structural variant: operations on the base game's spec (`games/schema/spec-diff.v0.json`,
    /// same format and checks as `gm variant apply`).
    #[serde(default)]
    pub diff: Option<SpecDiff>,
    /// Preset of the base game, or one added by `diff`.
    #[serde(default)]
    pub preset: Option<String>,
    /// Parameter overrides applied after the preset.
    #[serde(default)]
    pub params: Option<BTreeMap<String, i64>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct VariantOutput {
    /// Pass this to `new_game` or `explain_rules`. The same rules give the same id.
    pub variant_id: String,
    /// Id of the built-in base game.
    pub game: String,
    /// Id of the loaded spec: the diff's `id`, or the base game id without a diff.
    pub spec_id: String,
    pub name: String,
    pub description: String,
    /// Content hash of the resolved rules; game records of this variant carry the same value.
    pub spec_hash: String,
    /// Bound parameter values.
    pub params: BTreeMap<String, i64>,
    pub min_players: u8,
    pub max_players: u8,
    /// One line per operation of the diff (empty for a parameter variant).
    pub changes: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
pub struct ExplainInput {
    /// Game id from `list_games`. May be omitted when `variant_id` is given.
    #[serde(default)]
    pub game: Option<String>,
    /// A `variant_id` returned by `load_variant`; then omit `preset` and `params`.
    #[serde(default)]
    pub variant_id: Option<String>,
    /// Preset of the game.
    #[serde(default)]
    pub preset: Option<String>,
    /// Parameter overrides applied after the preset.
    #[serde(default)]
    pub params: Option<BTreeMap<String, i64>>,
    /// Only clauses of this aspect.
    #[serde(default)]
    pub topic: Option<Topic>,
    /// Only clauses about this action id, for example `"place"`.
    #[serde(default)]
    pub action: Option<String>,
    /// Keywords or a short question, preferably in Vietnamese (the language of the clauses).
    /// Returns the clauses that share the most words with it.
    #[serde(default)]
    pub query: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct ExplainOutput {
    /// Id of the explained spec.
    pub spec_id: String,
    pub spec_hash: String,
    /// Action ids usable in `action`.
    pub actions: Vec<String>,
    /// Matching rule clauses; all of them when no filter is given, empty when nothing matches.
    pub clauses: Vec<Clause>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct GameIdInput {
    /// The `game_id` returned by `new_game`.
    pub game_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct PlayInput {
    /// The `game_id` returned by `new_game`.
    pub game_id: String,
    /// The move to play, copied from `legal_moves`, for example
    /// `{"action": "place", "args": {"cell": 4}}` or `{"action": "roll"}`.
    #[serde(rename = "move")]
    pub mv: MoveJson,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum SuggestLevel {
    Random,
    Easy,
    Medium,
    Hard,
}

impl SuggestLevel {
    fn level(self) -> Level {
        match self {
            SuggestLevel::Random => Level::Random,
            SuggestLevel::Easy => Level::Easy,
            SuggestLevel::Medium => Level::Medium,
            SuggestLevel::Hard => Level::Hard,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct SuggestInput {
    /// The `game_id` returned by `new_game`.
    pub game_id: String,
    /// Bot strength: `random` (no search), `easy` (100 simulations), `medium` (1000, default),
    /// `hard` (5000; can take seconds on big boards).
    #[serde(default)]
    pub level: Option<SuggestLevel>,
}

/// A chance event (die roll) resolved automatically after a move.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct ChanceInfo {
    /// Chance event id, for example `"d6"`.
    pub event: String,
    /// Index of the outcome drawn from the seeded generator.
    pub outcome: i64,
    /// Die face value, when the event is a die roll.
    pub value: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct GameView {
    pub game_id: String,
    pub game: String,
    pub seed: u64,
    pub players: u8,
    /// Seat to move (`null` when the game is over).
    pub to_move: Option<u8>,
    pub terminal: bool,
    /// Winning seat; `null` for a draw or while the game is running.
    pub winner: Option<u8>,
    /// Per-seat integer returns once the game is over.
    pub returns: Option<Vec<i64>>,
    pub move_count: u32,
    /// Moves the seat to move may play now (empty when the game is over).
    pub legal_moves: Vec<MoveJson>,
    /// Readable description: whose turn, board, variables, how to write moves.
    pub description: String,
    /// Dice rolled automatically by the move just played (empty for `new_game`, `get_state`).
    pub chance: Vec<ChanceInfo>,
    /// Full machine-readable state (stable JSON shape of `gm-core`).
    pub state: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct MoveStatJson {
    #[serde(rename = "move")]
    pub mv: MoveJson,
    pub visits: u32,
    /// Mean reward for the seat to move, 0 (loss) to 1 (win).
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct SuggestOutput {
    pub game_id: String,
    /// Seat the suggestion is for.
    pub player: u8,
    pub level: SuggestLevel,
    /// Number of search iterations run (0 for `random`).
    pub iterations: u32,
    /// The suggested move; pass it to `play` unchanged.
    #[serde(rename = "move")]
    pub suggested: MoveJson,
    /// Best root moves by visits (empty for `random`).
    pub stats: Vec<MoveStatJson>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct LegalMovesOutput {
    pub game_id: String,
    pub to_move: Option<u8>,
    pub legal_moves: Vec<MoveJson>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct RecordOutput {
    pub game_id: String,
    /// A `GameRecord` (spec hash, seed, players, moves incl. chance outcomes, result).
    /// Replayable with `gm replay` or the web app.
    pub record: Value,
}

// ---------------------------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------------------------

struct Session {
    game: Game,
    state: State,
    /// Every applied move, chance outcomes included.
    moves: Vec<Move>,
}

/// Resolved rules plus where they come from.
#[derive(Clone)]
struct Loaded {
    base: String,
    game: Game,
    diff: Option<SpecDiff>,
}

impl Loaded {
    /// Applies `diff` (if any) to the built-in game `base`, then the preset and parameters.
    fn build(
        base: &str,
        diff: Option<SpecDiff>,
        preset: Option<String>,
        params: Option<BTreeMap<String, i64>>,
    ) -> Result<Loaded, String> {
        let mut spec = parse_spec(base)?;
        if let Some(d) = &diff {
            spec = apply_diff(&spec, d).map_err(|e| e.to_string())?;
        }
        let variant = Variant {
            preset,
            params: params.unwrap_or_default(),
        };
        let game = Game::new(&spec, &variant).map_err(|e| e.to_string())?;
        Ok(Loaded {
            base: base.to_string(),
            game,
            diff,
        })
    }
}

/// All games and loaded variants of one server process.
#[derive(Default)]
pub struct Engine {
    sessions: BTreeMap<String, Session>,
    variants: BTreeMap<String, Loaded>,
    created: u64,
}

fn parse_spec(id: &str) -> Result<RuleSpec, String> {
    let text = gm_core::builtin::builtin_spec(id).ok_or_else(|| {
        format!(
            "unknown game `{id}`; available: {}",
            BUILTIN
                .iter()
                .map(|(i, _)| *i)
                .collect::<Vec<_>>()
                .join(", ")
        )
    })?;
    serde_json::from_str(text).map_err(|e| format!("bad built-in spec `{id}`: {e}"))
}

/// The built-in game a variant starts from.
fn base_of(game: Option<&String>, diff: Option<&SpecDiff>) -> Result<String, String> {
    match (game, diff) {
        (Some(g), Some(d)) if *g != d.base => Err(format!(
            "`game` is `{g}` but the diff is for base `{}`",
            d.base
        )),
        (Some(g), _) => Ok(g.clone()),
        (None, Some(d)) => Ok(d.base.clone()),
        (None, None) => Err("give `game` or `diff`".to_string()),
    }
}

impl Engine {
    pub fn new() -> Engine {
        Engine::default()
    }

    pub fn list_games(&self) -> Result<ListGamesOutput, String> {
        let mut games = Vec::new();
        for (id, _) in BUILTIN {
            let s = parse_spec(id)?;
            games.push(GameInfo {
                id: s.id.clone(),
                name: s.name.clone(),
                description: s.description.clone(),
                min_players: s.players.min,
                max_players: s.players.max,
                params: s
                    .parameters
                    .iter()
                    .map(|p| ParamInfo {
                        name: p.name.clone(),
                        description: p.description.clone(),
                        default: p.default,
                        min: p.min,
                        max: p.max,
                    })
                    .collect(),
                presets: s
                    .presets
                    .iter()
                    .map(|(name, p)| PresetInfo {
                        name: name.clone(),
                        description: p.description.clone(),
                        params: p.params.clone(),
                    })
                    .collect(),
            });
        }
        Ok(ListGamesOutput { games })
    }

    pub fn new_game(&mut self, input: NewGameInput) -> Result<GameView, String> {
        if self.sessions.len() >= MAX_SESSIONS {
            return Err(format!(
                "too many open games ({MAX_SESSIONS}); restart the server or finish games"
            ));
        }
        let game = self
            .rules(
                Some(input.game).filter(|g| !g.is_empty()),
                input.variant_id,
                input.preset,
                input.params,
            )?
            .game;
        let players = input.players.unwrap_or(game.player_range().0);
        let seed = input.seed.unwrap_or(self.created);
        let state = gm_core::new_game(&game, seed, players).map_err(|e| e.to_string())?;
        self.created += 1;
        let id = format!("g{}", self.created);
        let mut session = Session {
            game,
            state,
            moves: Vec::new(),
        };
        let chance = resolve_chance(&mut session)?;
        let view = view_of(&id, &session, chance);
        self.sessions.insert(id, session);
        Ok(view)
    }

    /// Loads a parameter or structural variant so that `new_game` and `explain_rules` can use it.
    pub fn load_variant(&mut self, input: LoadVariantInput) -> Result<VariantOutput, String> {
        let base = base_of(input.game.as_ref(), input.diff.as_ref())?;
        let loaded = Loaded::build(&base, input.diff, input.preset, input.params)?;
        let game = &loaded.game;
        let spec = game.spec();
        let variant_id = format!("v-{}", &game.spec_hash()[..16]);
        let out = VariantOutput {
            variant_id: variant_id.clone(),
            game: base,
            spec_id: spec.id.clone(),
            name: spec.name.clone(),
            description: spec.description.clone(),
            spec_hash: game.spec_hash().to_string(),
            params: game.params().clone(),
            min_players: spec.players.min,
            max_players: spec.players.max,
            changes: loaded.diff.as_ref().map(change_lines).unwrap_or_default(),
        };
        if self.variants.len() >= MAX_VARIANTS && !self.variants.contains_key(&variant_id) {
            return Err(format!(
                "too many loaded variants ({MAX_VARIANTS}); restart the server"
            ));
        }
        self.variants.insert(variant_id, loaded);
        Ok(out)
    }

    /// The rule clauses of a game or loaded variant that match the filters.
    pub fn explain_rules(&self, input: ExplainInput) -> Result<ExplainOutput, String> {
        let loaded = self.rules(input.game, input.variant_id, input.preset, input.params)?;
        let spec = loaded.game.spec();
        let actions: Vec<String> = spec.actions.iter().map(|a| a.id.clone()).collect();
        if let Some(a) = &input.action
            && !actions.contains(a)
        {
            return Err(format!(
                "unknown action `{a}`; available: {}",
                actions.join(", ")
            ));
        }
        let mut found = clauses(spec);
        if let Some(d) = &loaded.diff {
            found.extend(change_clauses(d));
        }
        found.retain(|c| {
            input.topic.is_none_or(|t| c.topic == t)
                && (input.action.is_none() || c.action == input.action)
        });
        if let Some(q) = input.query.as_deref().filter(|q| !q.trim().is_empty()) {
            found = search(found, q);
        }
        Ok(ExplainOutput {
            spec_id: spec.id.clone(),
            spec_hash: loaded.game.spec_hash().to_string(),
            actions,
            clauses: found,
        })
    }

    /// Calls one tool by name with its JSON arguments, as the MCP server would.
    pub fn call(&mut self, tool: &str, args: Value) -> Result<Value, String> {
        fn input<T: serde::de::DeserializeOwned>(args: Value) -> Result<T, String> {
            serde_json::from_value(args).map_err(|e| format!("invalid arguments: {e}"))
        }
        fn output<T: Serialize>(out: T) -> Result<Value, String> {
            serde_json::to_value(out).map_err(|e| e.to_string())
        }
        match tool {
            "list_games" => output(self.list_games()?),
            "load_variant" => output(self.load_variant(input(args)?)?),
            "explain_rules" => output(self.explain_rules(input(args)?)?),
            "analyze_variant" => output(self.analysis(input(args)?)?.run()),
            "new_game" => output(self.new_game(input(args)?)?),
            "legal_moves" => output(self.legal_moves(&input::<GameIdInput>(args)?.game_id)?),
            "play" => output(self.play(input(args)?)?),
            "suggest_move" => output(self.suggest_move(input(args)?)?),
            "get_state" => output(self.get_state(&input::<GameIdInput>(args)?.game_id)?),
            "get_record" => output(self.get_record(&input::<GameIdInput>(args)?.game_id)?),
            _ => Err(format!(
                "unknown tool `{tool}`; available: {}",
                TOOL_NAMES.join(", ")
            )),
        }
    }

    /// Checks an `analyze_variant` request and returns the simulation to run. Rules that do not
    /// load are a result (`valid: false`), a malformed request is an error.
    pub fn analysis(&self, input: AnalyzeInput) -> Result<AnalysisJob, String> {
        let games = bounded("games", input.games, DEFAULT_GAMES, MAX_GAMES)?;
        let skill_games = bounded(
            "skill_games",
            input.skill_games,
            DEFAULT_SKILL_GAMES,
            MAX_SKILL_GAMES,
        )?;
        let max_decisions = bounded(
            "max_decisions",
            input.max_decisions.map(u64::from),
            DEFAULT_MAX_DECISIONS.into(),
            MAX_MAX_DECISIONS.into(),
        )? as u32;
        let loaded = if input.variant_id.is_some() {
            if input.diff.is_some() {
                return Err("give `variant_id` or `diff`, not both".to_string());
            }
            self.rules(input.game, input.variant_id, input.preset, input.params)?
        } else {
            let base = base_of(input.game.as_ref(), input.diff.as_ref())?;
            parse_spec(&base)?;
            match Loaded::build(&base, input.diff, input.preset, input.params) {
                Ok(l) => l,
                Err(e) => {
                    return Ok(AnalysisJob(Job::Invalid(Box::new(AnalyzeOutput::invalid(
                        e,
                    )))));
                }
            }
        };
        let (min, max) = loaded.game.player_range();
        let players = input.players.unwrap_or(min);
        if !(min..=max).contains(&players) {
            return Err(format!("`players` must be between {min} and {max}"));
        }
        let spec = loaded.game.spec();
        let variant = AnalyzedVariant {
            game: loaded.base.clone(),
            spec_id: spec.id.clone(),
            name: spec.name.clone(),
            spec_hash: loaded.game.spec_hash().to_string(),
            params: loaded.game.params().clone(),
            changes: loaded.diff.as_ref().map(change_lines).unwrap_or_default(),
        };
        Ok(AnalysisJob(Job::Run(Box::new(Run {
            game: loaded.game,
            variant,
            players,
            seed: input.seed.unwrap_or(0),
            games,
            skill_games,
            max_decisions,
        }))))
    }

    /// The rules named by a loaded variant id, or by a built-in game with preset and parameters.
    fn rules(
        &self,
        game: Option<String>,
        variant_id: Option<String>,
        preset: Option<String>,
        params: Option<BTreeMap<String, i64>>,
    ) -> Result<Loaded, String> {
        let Some(id) = variant_id else {
            let game = game.ok_or("give `game` or `variant_id`")?;
            return Loaded::build(&game, None, preset, params);
        };
        if preset.is_some() || params.is_some() {
            return Err(
                "`preset` and `params` are fixed by `variant_id`; pass them to load_variant"
                    .to_string(),
            );
        }
        let loaded = self
            .variants
            .get(&id)
            .ok_or_else(|| format!("unknown variant_id `{id}`; create one with load_variant"))?;
        if let Some(g) = game
            && g != loaded.base
            && g != loaded.game.spec().id
        {
            return Err(format!(
                "variant `{id}` is based on `{}`, not `{g}`",
                loaded.base
            ));
        }
        Ok(loaded.clone())
    }

    pub fn get_state(&self, game_id: &str) -> Result<GameView, String> {
        let s = self.session(game_id)?;
        Ok(view_of(game_id, s, Vec::new()))
    }

    pub fn legal_moves(&self, game_id: &str) -> Result<LegalMovesOutput, String> {
        let s = self.session(game_id)?;
        Ok(LegalMovesOutput {
            game_id: game_id.to_string(),
            to_move: s.state.current_player(),
            legal_moves: legal_json(&s.state),
        })
    }

    pub fn play(&mut self, input: PlayInput) -> Result<GameView, String> {
        let s = self.session_mut(&input.game_id)?;
        if s.state.is_terminal() {
            return Err("the game is over; call get_record or start a new game".to_string());
        }
        let legal = s.state.legal_moves();
        let mv = input.mv.to_move()?;
        if !legal.contains(&mv) {
            let list = list_for_error(&legal);
            return Err(format!(
                "illegal move {}; seat {} to move. Legal moves: {list}",
                serde_json::to_string(&input.mv).unwrap_or_default(),
                s.state.current_player().unwrap_or(0)
            ));
        }
        s.state = s.state.apply(&mv).map_err(|e| e.to_string())?;
        s.moves.push(mv);
        let chance = resolve_chance(s)?;
        Ok(view_of(&input.game_id, s, chance))
    }

    pub fn suggest_move(&self, input: SuggestInput) -> Result<SuggestOutput, String> {
        let s = self.session(&input.game_id)?;
        if s.state.is_terminal() {
            return Err("the game is over; no move to suggest".to_string());
        }
        let sl = input.level.unwrap_or(SuggestLevel::Medium);
        let level = sl.level();
        let seed = s.state.seed();
        let r = level.spec_for(s.state.game()).search(seed, &s.state);
        Ok(SuggestOutput {
            game_id: input.game_id,
            player: r.player,
            level: sl,
            iterations: r.iterations,
            suggested: MoveJson::from_move(&r.best),
            stats: r
                .moves
                .iter()
                .take(SUGGEST_TOP)
                .map(|m| MoveStatJson {
                    mv: MoveJson::from_move(&m.mv),
                    visits: m.visits,
                    value: m.value,
                })
                .collect(),
        })
    }

    pub fn get_record(&self, game_id: &str) -> Result<RecordOutput, String> {
        let s = self.session(game_id)?;
        let rec = GameRecord::new(&s.state, s.moves.clone())
            .ok_or("the game is not finished yet; a record exists only for finished games")?;
        Ok(RecordOutput {
            game_id: game_id.to_string(),
            record: serde_json::to_value(rec).map_err(|e| e.to_string())?,
        })
    }

    fn session(&self, id: &str) -> Result<&Session, String> {
        self.sessions
            .get(id)
            .ok_or_else(|| format!("unknown game_id `{id}`; create one with new_game"))
    }

    fn session_mut(&mut self, id: &str) -> Result<&mut Session, String> {
        self.sessions
            .get_mut(id)
            .ok_or_else(|| format!("unknown game_id `{id}`; create one with new_game"))
    }
}

fn legal_json(state: &State) -> Vec<MoveJson> {
    state
        .legal_moves()
        .iter()
        .map(MoveJson::from_move)
        .collect()
}

fn list_for_error(legal: &[Move]) -> String {
    let mut items: Vec<String> = legal
        .iter()
        .take(ERROR_MOVE_LIST)
        .map(|m| serde_json::to_string(m).unwrap_or_default())
        .collect();
    if legal.len() > ERROR_MOVE_LIST {
        items.push(format!(
            "... (+{} more, call legal_moves)",
            legal.len() - ERROR_MOVE_LIST
        ));
    }
    items.join(" ")
}

/// Plays seeded chance outcomes until a player must decide (or the game ends).
fn resolve_chance(s: &mut Session) -> Result<Vec<ChanceInfo>, String> {
    let mut out = Vec::new();
    while !s.state.is_terminal() && s.state.is_chance_node() {
        // A loaded diff may chain chance events without ever asking a player.
        if out.len() >= MAX_CHANCE_CHAIN {
            return Err(format!(
                "more than {MAX_CHANCE_CHAIN} chance events in a row; check the variant's rules"
            ));
        }
        let event = s.state.snapshot().chance.unwrap_or_default();
        let mv = s
            .state
            .sample_chance()
            .ok_or("chance node without outcome")?;
        let outcome = mv.args.iter().next().map_or(0, |(_, v)| v);
        s.state = s.state.apply(&mv).map_err(|e| e.to_string())?;
        s.moves.push(mv);
        out.push(ChanceInfo {
            value: chance_value(&s.game, &event, outcome),
            event,
            outcome,
        });
    }
    Ok(out)
}

fn view_of(id: &str, s: &Session, chance: Vec<ChanceInfo>) -> GameView {
    let snap = s.state.snapshot();
    GameView {
        game_id: id.to_string(),
        game: snap.game.clone(),
        seed: snap.seed,
        players: snap.players,
        to_move: snap.current_player,
        terminal: snap.terminal,
        winner: snap.winner,
        returns: snap.returns.clone(),
        move_count: snap.move_count,
        legal_moves: legal_json(&s.state),
        description: describe_state(&s.state),
        chance,
        state: serde_json::to_value(&snap).expect("snapshot serializes"),
    }
}
