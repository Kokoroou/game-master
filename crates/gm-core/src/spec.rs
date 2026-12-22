//! Rule Spec v0: the declarative JSON description of a game.
//!
//! A spec has seven parts: components (board graph, pieces, dice), state fields, turn order and
//! phases, actions (precondition + effect), chance events, termination + scoring, and named
//! variant parameters. There is no scripting: every rule is built from the fixed primitive set
//! below ([`IntExpr`], [`Cond`], [`Effect`]). See `docs/adr/0002-rule-spec-v0.md`.

use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// The only spec format version understood by this engine.
pub const SPEC_VERSION: &str = "0";

/// A complete game description.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RuleSpec {
    /// Rule Spec format version; must be `"0"`.
    pub spec_version: String,
    /// Stable machine identifier of the game, e.g. `"mnk"`.
    pub id: String,
    /// Human-readable name.
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// Allowed number of players.
    pub players: PlayerCount,
    /// Named integer parameters; reference them anywhere an [`IntExpr`] is accepted with
    /// `{"param": "<name>"}`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub parameters: Vec<Parameter>,
    /// Named parameter bundles (variants), e.g. `tictactoe = {m: 3, n: 3, k: 3}`.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub presets: BTreeMap<String, Preset>,
    pub components: Components,
    #[serde(default, skip_serializing_if = "StateSpec::is_empty")]
    pub state: StateSpec,
    pub turn: TurnSpec,
    pub actions: Vec<ActionSpec>,
    /// Chance events, triggered by the [`Effect::Chance`] effect.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub chance: Vec<ChanceEvent>,
    pub termination: Termination,
    pub scoring: Scoring,
    /// How this game relates to other games (family tree). Metadata only: it does not change
    /// the rules and is excluded from the content hash.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lineage: Option<Lineage>,
}

/// Place of a game in the family tree. Ids name other specs (`games/<id>/spec.json`),
/// structural variants or entries of `games/families.json` (traditional games without a spec).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Lineage {
    /// Id of the game this one is a variant (child) of.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub variant_of: Option<String>,
    /// Ids of the games this one combines.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub combines: Vec<String>,
    /// Short human-readable note on the relation.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub relation_note: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PlayerCount {
    pub min: u8,
    pub max: u8,
}

/// A named integer variant parameter with its allowed range.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Parameter {
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(rename = "type")]
    pub kind: ParamType,
    pub default: i64,
    pub min: i64,
    pub max: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ParamType {
    Int,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Preset {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    pub params: BTreeMap<String, i64>,
}

// ---------------------------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Components {
    pub board: Board,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pieces: Vec<PieceSpec>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dice: Vec<DieSpec>,
    /// Pieces on the board at the start of every game.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub setup: Vec<SetupSpec>,
}

/// Placed pieces of one kind and owner on the board at the start (see [`Components::setup`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SetupSpec {
    /// A placed piece kind (not a track piece).
    pub piece: String,
    /// Owning seat; must be below `players.min` so it exists in every game.
    pub owner: u8,
    /// Cells (constant expressions), each holding one such piece.
    pub cells: Vec<IntExpr>,
}

/// The board is a graph of cells numbered `0..cell_count`.
///
/// - `grid`: rows × cols with named directions; cell index = `row * cols + col`.
/// - `graph`: an explicit cell count with optional cell tags and per-seat tracks (directed
///   paths that track pieces move along), for race games.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Board {
    Grid(GridBoard),
    Graph(GraphBoard),
}

/// A board given by its number of cells, cell tags and tracks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct GraphBoard {
    /// Number of cells (constant expression).
    pub cells: IntExpr,
    /// Named cell sets, e.g. `{"safe": [0, 13]}`; test with [`Cond::CellTagged`].
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub tags: BTreeMap<String, Vec<IntExpr>>,
    /// Paths that track pieces (pieces with `per_player`) follow.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tracks: Vec<TrackSpec>,
    /// Named link directions between cells (adjacency); like grid directions, every link
    /// `[a, b]` also implies the opposite link `b -> a`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub directions: Vec<GraphDirection>,
}

/// A named direction of a graph board: links `[from, to]` (constant expressions). A cell has
/// at most one forward and one backward neighbour per direction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct GraphDirection {
    pub name: String,
    pub links: Vec<(IntExpr, IntExpr)>,
}

/// A track: one path of cells per seat. A track piece's position is its *progress*, an index
/// into its owner's path (`-1` = in reserve, off the board; the last index is the goal).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TrackSpec {
    pub id: String,
    /// `per_seat[s]` is the path of seat `s`, as a concatenation of segments. There must be a
    /// path for every seat up to `players.max`.
    pub per_seat: Vec<Vec<TrackSegment>>,
}

/// A run of cells: `count` cells starting at `from`, stepping by +1. With `wrap`, indices stay
/// on the ring `base..base + size` (cell `base + (from - base + i) mod size`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TrackSegment {
    pub from: IntExpr,
    pub count: IntExpr,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wrap: Option<Ring>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Ring {
    pub base: IntExpr,
    pub size: IntExpr,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct GridBoard {
    /// Number of rows (constant expression).
    pub rows: IntExpr,
    /// Number of columns (constant expression).
    pub cols: IntExpr,
    /// Link directions. Each direction `d` links cell `(r, c)` to `(r + dr, c + dc)`; the
    /// opposite link is implied. Lines (see [`Cond::Line`]) run along these directions.
    pub directions: Vec<GridDirection>,
    /// Named cell sets (zones), e.g. a palace or a promotion row; test with
    /// [`Cond::CellTagged`] or use them in a [`MovePattern`].
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub tags: BTreeMap<String, Vec<IntExpr>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct GridDirection {
    pub name: String,
    pub dr: i64,
    pub dc: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PieceSpec {
    pub id: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// Makes this a *track piece* kind: every seat owns this many pieces (constant expression),
    /// identified by index `0..per_player`, all starting in reserve. Requires `track`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub per_player: Option<IntExpr>,
    /// Id of the board track these pieces move along (graph boards only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub track: Option<String>,
    /// How a placed piece of this kind moves: the union of these patterns. Read by
    /// [`Domain::Reach`] (where may it land) and [`Cond::Attacked`] (what does it threaten).
    /// Not available in games with track pieces.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub moves: Vec<MovePattern>,
}

/// One movement pattern: either `slide` or `leap`, plus restrictions. Direction numbers are
/// those of [`IntExpr`] (`d < D` forward, `D + d` backward).
///
/// - `slide`: walk in a straight line along one of the directions. The line is blocked by the
///   first piece met (which may be captured); with `screens: n` the walk must first pass over
///   exactly `n` pieces, of any owner, and only lands beyond them.
/// - `leap`: each path is a list of directions followed one link at a time; the piece lands on
///   the last cell. Cells on the way are ignored, unless `clear_path` requires them empty.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MovePattern {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub slide: Vec<u8>,
    /// Longest slide in cells (default: to the board edge).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<u32>,
    /// Number of pieces a slide jumps over before it may land (default 0).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub screens: Option<u32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub leap: Vec<Vec<u8>>,
    /// The intermediate cells of a `leap` must be empty.
    #[serde(default, skip_serializing_if = "is_false")]
    pub clear_path: bool,
    /// What the landing cell may hold.
    #[serde(default, skip_serializing_if = "Landing::is_default")]
    pub landing: Landing,
    /// The pattern only captures pieces of this kind (needs `landing: capture`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    /// Only pieces of this seat move this way.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seat: Option<u8>,
    /// Only from cells carrying this tag.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_tag: Option<String>,
    /// Only onto cells carrying this tag.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to_tag: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Landing {
    /// An empty cell or a piece of another seat (captured).
    #[default]
    Any,
    /// Only an empty cell.
    Empty,
    /// Only a piece of another seat.
    Capture,
}

impl Landing {
    fn is_default(&self) -> bool {
        *self == Landing::Any
    }
}

/// A die with explicit integer faces; every face has weight 1.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DieSpec {
    pub id: String,
    pub faces: Vec<i64>,
}

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct StateSpec {
    #[serde(default)]
    pub fields: Vec<StateField>,
}

impl StateSpec {
    pub fn is_empty(&self) -> bool {
        self.fields.is_empty()
    }
}

/// An integer state variable, either one global value or one value per player.
///
/// With `size`, a global field is an *array* of `size` integers (cells holding counts, edges
/// drawn, …): every element starts at `init`, then the `init_at` overrides apply in order.
/// Elements are read and written with an `index` (see [`VarTarget`], [`VarAssign`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct StateField {
    pub name: String,
    pub scope: Scope,
    /// Initial value (constant expression); for an array, the value of every element.
    pub init: IntExpr,
    /// Number of elements (constant expression, `1..=4096`); only for `global` fields.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<IntExpr>,
    /// Initial values of single array elements, applied after `init`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub init_at: Vec<InitAt>,
    /// The field is part of the position compared by [`Cond::Repetition`] (e.g. castling
    /// rights); by default variables are not.
    #[serde(default, skip_serializing_if = "is_false")]
    pub position: bool,
}

/// Initial value of one array element (both constant expressions).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct InitAt {
    pub index: IntExpr,
    pub value: IntExpr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Global,
    PerPlayer,
}

// ---------------------------------------------------------------------------------------------
// Turn
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TurnSpec {
    pub order: TurnOrder,
    /// Phases of a turn. A turn starts in the first phase; `set_phase` moves between phases and
    /// `end_turn` passes to the next player and resets to the first phase.
    pub phases: Vec<Phase>,
    /// What happens when the player to move has no legal action.
    #[serde(default)]
    pub no_moves: NoMoves,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum TurnOrder {
    /// Seats 0, 1, ..., players-1, 0, ...
    RoundRobin,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Phase {
    pub id: String,
    /// Ids of actions available in this phase.
    pub actions: Vec<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum NoMoves {
    /// The game ends in a draw.
    #[default]
    Draw,
    /// The only legal move is `{"action": "pass", "args": {}}`, which ends the turn.
    Pass,
    /// The player to move loses: the other seat wins (two-player games only).
    Lose,
}

// ---------------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ActionSpec {
    pub id: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// Integer arguments; legal moves are enumerated over the cartesian product of domains.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<ArgSpec>,
    /// All conditions must hold for the move to be legal.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub precondition: Vec<Cond>,
    /// Effects applied in order.
    pub effects: Vec<Effect>,
    /// Conditions on the position right after `effects`: the move is legal only if they hold
    /// there (the engine tries the move on a copy). After an `end_turn`, `last_mover` is the
    /// player who moved and `current` the opponent. In an action with postconditions,
    /// `has_moves` must name an action everywhere and `repetition` is not available.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub postcondition: Vec<Cond>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ArgSpec {
    pub name: String,
    pub domain: Domain,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Domain {
    /// Any board cell index.
    Cell,
    /// Integers `min..=max` (evaluated in the current state).
    Range { min: IntExpr, max: IntExpr },
    /// Cells the placed piece on `from` can land on by its [`PieceSpec::moves`], in ascending
    /// order (none if `from` holds no piece).
    Reach { from: IntExpr },
}

// ---------------------------------------------------------------------------------------------
// Chance
// ---------------------------------------------------------------------------------------------

/// An explicit chance node. While pending, the only legal moves are
/// `{"action": "chance", "args": {"outcome": i}}`, one per outcome with weight > 0.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ChanceEvent {
    pub id: String,
    pub source: ChanceSource,
    /// Effects applied after the chosen outcome's effects.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub then: Vec<Effect>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum ChanceSource {
    /// Roll a die (uniform over its faces) and store the face value into a variable.
    Die { die: String, into: VarTarget },
    /// Explicit outcomes with integer weights.
    Weighted(Vec<WeightedOutcome>),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WeightedOutcome {
    pub weight: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub effects: Vec<Effect>,
}

// ---------------------------------------------------------------------------------------------
// Termination and scoring
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Termination {
    /// Checked in order after every move once no chance event is pending; the first rule whose
    /// condition holds ends the game.
    pub rules: Vec<TerminalRule>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TerminalRule {
    pub when: Cond,
    pub outcome: OutcomeSpec,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum OutcomeSpec {
    Winner(PlayerRef),
    Draw,
}

/// Integer returns per seat at the end of the game.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Scoring {
    pub win: i64,
    pub loss: i64,
    pub draw: i64,
}

// ---------------------------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------------------------

/// Integer expression. JSON forms: a number, a keyword string (see [`Special`]),
/// `{"param": name}`, `{"arg": name}`, `{"var": name, "player"?: PlayerRef}`,
/// `{"var": name, "index": expr}` (array element), `{"add": [..]}`, `{"sub": [a, b]}`,
/// `{"mul": [..]}`, `{"div": [a, b]}`, `{"mod": [a, b]}`, `{"min": [..]}`, `{"max": [..]}`,
/// `{"sum": {var, from, to}}` (sum of array elements), and for track pieces
/// `{"progress": PieceRef}`, `{"track_cell": {piece, progress}}`,
/// `{"count_pieces": {kind, owner, min_progress?, max_progress?}}`; on the board
/// `{"neighbor": {cell, dir, steps?}}`, `{"ray": {from, dir, bind, while}}`,
/// `{"count_cells": {owner?, piece?}}`, `{"find_piece": {piece, owner}}` and the bounded count
/// `{"count": {bind, from, to, where}}`.
///
/// **Directions.** A board with `D` declared directions (grid or graph) has direction numbers
/// `0..2D`: `d < D` follows direction `d` forward, `D + d` follows it backward.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum IntExpr {
    Lit(i64),
    Special(Special),
    Param(ParamRef),
    Arg(ArgRef),
    Var(VarTarget),
    Add(AddExpr),
    Sub(SubExpr),
    Mul(MulExpr),
    Min(MinExpr),
    Max(MaxExpr),
    Progress(ProgressExpr),
    TrackCell(TrackCellExpr),
    CountPieces(CountPiecesExpr),
    Div(DivExpr),
    Mod(ModExpr),
    Sum(SumExpr),
    Neighbor(NeighborExpr),
    Ray(RayExpr),
    CountCells(CountCellsExpr),
    Count(CountExpr),
    FindPiece(FindPieceExpr),
}

/// The lowest cell holding a placed piece of kind `piece` of `owner`, or `-1`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FindPieceExpr {
    pub find_piece: FindPieceArgs,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FindPieceArgs {
    pub piece: String,
    pub owner: PlayerRef,
}

/// The cell `steps` links away from `cell` along direction number `dir` (see [`IntExpr`]), or
/// `-1` past the board edge or when `cell` is not a cell. `steps` defaults to 1; a negative
/// value walks the opposite way.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct NeighborExpr {
    pub neighbor: Box<NeighborArgs>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct NeighborArgs {
    pub cell: IntExpr,
    pub dir: IntExpr,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steps: Option<IntExpr>,
}

/// Directional scan: the number of consecutive cells `x` = 1, 2, … steps from `from` along
/// direction number `dir` for which `while` holds, with `{"arg": bind}` naming `x` inside
/// `while`. Stops at the board edge and after at most `cell_count` cells.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RayExpr {
    pub ray: Box<RayArgs>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RayArgs {
    pub from: IntExpr,
    pub dir: IntExpr,
    /// Name the scanned cell takes inside `while` (an argument name).
    pub bind: String,
    #[serde(rename = "while")]
    pub cond: Cond,
}

/// Number of board cells holding a placed piece, optionally only of `owner` and/or of kind
/// `piece`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CountCellsExpr {
    pub count_cells: CountCellsArgs,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CountCellsArgs {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<PlayerRef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub piece: Option<String>,
}

/// Bounded count: the number of integers `v` in `from..=to` (bounds evaluated once, at most
/// [`MAX_LOOP_ITERATIONS`] values) for which `where` holds, with `{"arg": bind}` naming `v`.
/// `{"count": {"bind": "c", "from": 0, "to": {"sub": ["cell_count", 1]}, "where": ..}}`
/// counts cells; `> 0` makes it "there is".
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CountExpr {
    pub count: Box<CountArgs>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CountArgs {
    /// Name the counted value takes inside `where` (an argument name).
    pub bind: String,
    pub from: IntExpr,
    pub to: IntExpr,
    #[serde(rename = "where")]
    pub cond: Cond,
}

/// Integer division rounded toward negative infinity (`a.div_euclid(b)`, `b > 0`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DivExpr {
    pub div: Box<(IntExpr, IntExpr)>,
}

/// Non-negative remainder (`a.rem_euclid(b)`, `b > 0`): `{"mod": [-1, 12]}` is 11, which makes
/// stepping around a ring of cells in either direction one expression.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ModExpr {
    #[serde(rename = "mod")]
    pub modulo: Box<(IntExpr, IntExpr)>,
}

/// Sum of the elements `from..=to` of an array field (`0` when `from > to`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SumExpr {
    pub sum: Box<SumArgs>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SumArgs {
    /// Name of a global array field.
    pub var: String,
    pub from: IntExpr,
    pub to: IntExpr,
}

/// Smallest of a non-empty list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MinExpr {
    pub min: Vec<IntExpr>,
}

/// Largest of a non-empty list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MaxExpr {
    pub max: Vec<IntExpr>,
}

/// One track piece: piece kind, owning seat and index among that seat's pieces of the kind.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PieceRef {
    pub kind: String,
    pub owner: PlayerRef,
    pub index: IntExpr,
}

/// Progress of a track piece along its owner's path: `-1` in reserve, else `0..=last`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ProgressExpr {
    pub progress: Box<PieceRef>,
}

/// Cell at index `progress` of the path of `piece`'s owner, or `-1` outside `0..=last`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TrackCellExpr {
    pub track_cell: Box<TrackCellArgs>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct TrackCellArgs {
    pub piece: PieceRef,
    pub progress: IntExpr,
}

/// Number of `owner`'s pieces of `kind` whose progress lies in `min_progress..=max_progress`
/// (bounds default to the whole range, reserve included).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CountPiecesExpr {
    pub count_pieces: Box<CountPiecesArgs>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CountPiecesArgs {
    pub kind: String,
    pub owner: PlayerRef,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_progress: Option<IntExpr>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_progress: Option<IntExpr>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Special {
    /// Cell of the last `place` effect, or -1.
    LastCell,
    /// Number of player actions applied so far.
    MoveCount,
    /// Number of players in this game.
    Players,
    /// Seat of the player to move.
    CurrentPlayer,
    /// Seat that made the last player action, or -1.
    LastMover,
    /// Number of board cells.
    CellCount,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ParamRef {
    pub param: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ArgRef {
    pub arg: String,
}

/// Reference to a state variable. `player` is required for `per_player` fields and forbidden
/// for `global` ones; `index` is required for array fields and forbidden otherwise.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct VarTarget {
    pub var: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub player: Option<PlayerRef>,
    /// Element of an array field (`0..size`; outside is a rule error).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub index: Option<Box<IntExpr>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AddExpr {
    pub add: Vec<IntExpr>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SubExpr {
    pub sub: Box<(IntExpr, IntExpr)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MulExpr {
    pub mul: Vec<IntExpr>,
}

/// A seat: `"current"`, `"last_mover"`, `"next"`, `"each"` (inside `for_each_player`) or
/// `{"seat": n}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(untagged)]
pub enum PlayerRef {
    Named(NamedPlayer),
    Seat(SeatRef),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum NamedPlayer {
    Current,
    LastMover,
    Next,
    /// The seat of the enclosing [`Effect::ForEachPlayer`] loop (only valid inside it).
    Each,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct SeatRef {
    pub seat: u8,
}

/// Boolean condition.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Cond {
    All(Vec<Cond>),
    Any(Vec<Cond>),
    Not(Box<Cond>),
    Compare(Compare),
    /// The cell holds no piece, placed or track piece (false for an out-of-range index).
    CellEmpty(IntExpr),
    /// The cell holds a piece (placed or track piece) owned by the player.
    CellOwner {
        cell: IntExpr,
        player: PlayerRef,
    },
    /// The cell holds a piece (placed or track piece) owned by a seat other than the player.
    CellOpponent {
        cell: IntExpr,
        player: PlayerRef,
    },
    /// The cell carries the tag (see `board.graph.tags`); false for an out-of-range index.
    CellTagged {
        cell: IntExpr,
        tag: String,
    },
    /// Every cell is occupied.
    BoardFull,
    /// A straight run of cells owned by `owner` passes through `cell` along one of the board's
    /// directions with at least `length` cells (exactly `length` when `exact`).
    Line(LineCond),
    /// The current phase has this id.
    InPhase(String),
    /// No piece stands on the cells strictly between `piece`'s position and the position
    /// `steps` further along its path (the path end bounds the destination). A piece in
    /// reserve starts before index 0.
    PathClear {
        piece: PieceRef,
        steps: IntExpr,
    },
    /// `b` is one link away from `a` along some direction, forward or backward.
    Adjacent {
        a: IntExpr,
        b: IntExpr,
    },
    /// The cell holds a placed piece of kind `piece` (owned by `player`, when given).
    CellPiece {
        cell: IntExpr,
        piece: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        player: Option<PlayerRef>,
    },
    /// `player` (default: the player to move) would have a legal move: of `action` in the
    /// current phase when given, else of the first phase (start of a turn). Inside an action's
    /// precondition it must name an action, and actions may not depend on each other in a cycle.
    HasMoves(HasMoves),
    /// The current position (board, seat to move, phase, and the state fields marked
    /// `position`; other variables excluded) has occurred at least this many times since the start or the last `clear_history`, the current one
    /// included. Using it makes the state keep a position history.
    Repetition(IntExpr),
    /// Some piece of `by` could capture on `cell` by its [`PieceSpec::moves`], as if an
    /// opposing piece stood there (so an empty cell can be attacked). Whether that capture
    /// would be a legal move is not considered. False when `cell` is not a cell.
    Attacked {
        cell: IntExpr,
        by: PlayerRef,
    },
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct HasMoves {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub player: Option<PlayerRef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Compare {
    pub left: IntExpr,
    pub op: CmpOp,
    pub right: IntExpr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum CmpOp {
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LineCond {
    pub cell: IntExpr,
    pub length: IntExpr,
    pub owner: PlayerRef,
    #[serde(default, skip_serializing_if = "is_false")]
    pub exact: bool,
}

fn is_false(b: &bool) -> bool {
    !*b
}

/// State change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Effect {
    /// Put a piece on an empty cell.
    Place(PlaceEffect),
    /// Remove the piece from a cell (no-op if empty).
    ClearCell(IntExpr),
    SetVar(VarAssign),
    AddVar(VarAssign),
    /// Trigger a chance event by id; it is resolved after the current effect list.
    Chance(String),
    SetPhase(String),
    /// Pass the turn to the next seat and reset to the first phase.
    EndTurn,
    /// End the game immediately.
    EndGame(OutcomeSpec),
    /// Set a track piece's progress (`-1` returns it to reserve, else `0..=last`).
    MovePiece {
        piece: PieceRef,
        to: IntExpr,
    },
    /// Send every track piece on `cell` whose owner is not `player` back to reserve.
    Capture {
        cell: IntExpr,
        player: PlayerRef,
    },
    /// Run `then` if `cond` holds, else `else`.
    If(IfEffect),
    /// Run the effects once for every seat `0..players`, in seat order, with `"each"` naming
    /// that seat. Loops do not nest.
    ForEachPlayer(Vec<Effect>),
    /// Run `do` `times` times (evaluated once; `<= 0` runs nothing, more than
    /// [`MAX_LOOP_ITERATIONS`] is a rule error).
    Repeat(RepeatEffect),
    /// Set the global scalar `var` to `from`, `from + 1`, …, `to` (bounds evaluated once,
    /// inclusive; nothing when `from > to`) and run `do` for each value. More than
    /// [`MAX_LOOP_ITERATIONS`] values is a rule error.
    ForRange(ForRangeEffect),
    /// Run `do` while `cond` holds, at most `max` times (a constant upper bound written in the
    /// spec); after `max` rounds the loop stops even if `cond` still holds.
    While(WhileEffect),
    /// Move the placed piece on `from` (kind and owner kept) to the empty cell `to`; `to`
    /// becomes the last cell.
    MoveCell {
        from: IntExpr,
        to: IntExpr,
    },
    /// Give the placed piece on `cell` to `player` (kind kept; the last cell is unchanged).
    SetOwner {
        cell: IntExpr,
        player: PlayerRef,
    },
    /// Forget the position history (after an irreversible move, e.g. a capture), so that
    /// [`Cond::Repetition`] only counts positions from now on.
    ClearHistory,
}

/// Upper bound on the number of rounds of one `repeat`, `for_range` or `while` loop.
pub const MAX_LOOP_ITERATIONS: i64 = 1 << 16;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RepeatEffect {
    pub times: IntExpr,
    #[serde(rename = "do")]
    pub body: Vec<Effect>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ForRangeEffect {
    /// A global scalar state field used as the loop variable.
    pub var: String,
    pub from: IntExpr,
    pub to: IntExpr,
    #[serde(rename = "do")]
    pub body: Vec<Effect>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WhileEffect {
    pub cond: Cond,
    /// Most rounds (`1..=MAX_LOOP_ITERATIONS`).
    pub max: u32,
    #[serde(rename = "do")]
    pub body: Vec<Effect>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct IfEffect {
    pub cond: Cond,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub then: Vec<Effect>,
    #[serde(default, rename = "else", skip_serializing_if = "Vec::is_empty")]
    pub otherwise: Vec<Effect>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PlaceEffect {
    pub cell: IntExpr,
    pub piece: String,
    pub owner: PlayerRef,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct VarAssign {
    pub var: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub player: Option<PlayerRef>,
    /// Element of an array field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub index: Option<IntExpr>,
    pub value: IntExpr,
}
