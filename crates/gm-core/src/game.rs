//! A loaded game: a resolved spec compiled to an index-based IR for fast interpretation.

use std::collections::BTreeMap;
use std::sync::{Arc, OnceLock};

use crate::error::SpecError;
use crate::moves::{CHANCE_ACTION, MAX_ARGS, Name, PASS_ACTION};
use crate::notation::Alphabet;
use crate::spec::*;
use crate::variant::{Variant, resolve, spec_hash};

/// Maximum number of seats supported by the engine.
pub const MAX_PLAYERS: u8 = 16;
/// Maximum number of board cells.
pub const MAX_CELLS: i64 = 1 << 16;
/// Maximum number of track pieces per seat and kind.
pub const MAX_PIECES_PER_PLAYER: i64 = 64;
/// Maximum length of one track path.
pub const MAX_TRACK_LEN: i64 = 1 << 12;
/// Maximum number of elements of one array state field.
pub const MAX_ARRAY_LEN: i64 = 1 << 12;
/// Maximum number of argument slots in scope: action arguments plus the values bound by
/// nested `count` / `ray` expressions.
pub const MAX_BOUND_SLOTS: usize = 8;

pub(crate) const NO_CELL: u32 = u32::MAX;

/// A loaded, validated game (resolved spec + compiled rules). Cheap to clone.
#[derive(Clone)]
pub struct Game(pub(crate) Arc<GameDef>);

impl std::fmt::Debug for Game {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Game")
            .field("id", &self.0.spec.id)
            .field("params", &self.0.params)
            .field("hash", &self.0.hash)
            .finish()
    }
}

pub(crate) struct GameDef {
    pub spec: RuleSpec,
    pub params: BTreeMap<String, i64>,
    pub hash: String,
    pub rows: u32,
    pub cols: u32,
    pub cells: u32,
    /// Per direction: (forward neighbour, backward neighbour) of each cell, `NO_CELL` if none.
    pub dirs: Vec<(Vec<u32>, Vec<u32>)>,
    /// Initial placed pieces: `(cell, encoded board value)`.
    pub setup: Vec<(u32, u16)>,
    /// The state keeps a position history (the spec uses `repetition`).
    pub track_history: bool,
    /// State fields that belong to a position (see `StateField::position`).
    pub position_fields: Vec<PosField>,
    /// Movement patterns of each piece kind.
    pub moves: Vec<Vec<CPattern>>,
    /// Per seat: the movement patterns turned around, to look for attackers from a cell.
    pub attacks: Vec<AttackTable>,
    pub pieces: Vec<Name>,
    /// Per tag: membership of each cell.
    pub tags: Vec<(String, Vec<bool>)>,
    /// `tracks[t][seat]` = path of cells.
    pub tracks: Vec<Vec<Vec<u32>>>,
    /// Track piece kinds.
    pub tokens: Vec<TokenKind>,
    pub globals: Vec<(Name, i64)>,
    pub per_player: Vec<(Name, i64)>,
    /// Array fields, stored after the per-player fields in declaration order.
    pub arrays: Vec<ArrayDef>,
    pub phases: Vec<CPhase>,
    pub actions: Vec<CAction>,
    pub chance: Vec<CChance>,
    pub rules: Vec<(ICond, IOutcome)>,
    pub no_moves: NoMoves,
    pub scoring: Scoring,
    pub min_players: u8,
    pub max_players: u8,
    pub chance_action: Name,
    pub chance_arg: Name,
    pub pass_action: Name,
    /// How moves of this game are written in a movetext; built on first use.
    pub alphabet: OnceLock<Alphabet>,
}

#[derive(Clone, Copy)]
pub(crate) enum PosField {
    Global(usize),
    PerPlayer(usize),
    Array(usize),
}

/// A compiled [`MovePattern`].
pub(crate) struct CPattern {
    pub shape: CShape,
    pub landing: Landing,
    pub seat: Option<u8>,
    pub limits: CLimits,
}

pub(crate) enum CShape {
    Slide {
        dirs: Vec<usize>,
        max: u32,
        screens: u32,
    },
    Leap {
        paths: Vec<Vec<usize>>,
        clear: bool,
    },
}

/// Cell and target restrictions of a pattern (tag indices, piece kind).
#[derive(Clone, Copy)]
pub(crate) struct CLimits {
    pub from_tag: Option<usize>,
    pub to_tag: Option<usize>,
    pub target: Option<u8>,
}

/// Capturing patterns of one seat, seen from the attacked cell.
#[derive(Default)]
pub(crate) struct AttackTable {
    /// One entry per direction walked away from the attacked cell.
    pub slides: Vec<SlideAttack>,
    pub leaps: Vec<LeapAttack>,
}

pub(crate) struct SlideAttack {
    pub back: usize,
    /// Most pieces any of `hits` jumps over.
    pub screens: u32,
    pub hits: Vec<SlideHit>,
}

pub(crate) struct SlideHit {
    /// Board value of the attacker.
    pub value: u16,
    pub max: u32,
    pub screens: u32,
    pub limits: CLimits,
}

pub(crate) struct LeapAttack {
    pub value: u16,
    /// Directions from the attacked cell back to the attacker.
    pub back: Vec<usize>,
    pub clear: bool,
    pub limits: CLimits,
}

pub(crate) struct ArrayDef {
    pub name: Name,
    /// Initial elements.
    pub init: Vec<i64>,
    /// Offset of element 0 within the array region of the state variables.
    pub offset: usize,
}

pub(crate) struct TokenKind {
    pub name: Name,
    pub per_player: u32,
    pub track: usize,
}

pub(crate) struct CPhase {
    pub name: Name,
    pub actions: Vec<usize>,
}

pub(crate) struct CAction {
    pub name: Name,
    /// Actions named by `has_moves` wherever deciding legality evaluates it: the
    /// precondition and argument domains, and with a postcondition also the effects.
    pub depends_on: Vec<usize>,
    pub args: Vec<(Name, IDomain)>,
    pub pre: Vec<ICond>,
    /// Per precondition: how many leading arguments it needs. Move enumeration checks it as
    /// soon as those are chosen, instead of once per argument combination.
    pub pre_level: Vec<usize>,
    pub effects: Vec<IEffect>,
    /// Conditions on the position after `effects`.
    pub post: Vec<ICond>,
    /// The part of `effects` that `post` depends on (empty without postconditions).
    pub trial: Vec<IEffect>,
}

pub(crate) struct CChance {
    pub name: Name,
    pub outcomes: Vec<(u32, Vec<IEffect>)>,
    pub total: u64,
    pub then: Vec<IEffect>,
}

pub(crate) enum IDomain {
    Cell,
    Range(IExpr, IExpr),
    Reach(IExpr),
}

#[derive(Clone, Copy)]
pub(crate) enum IPlayer {
    Current,
    LastMover,
    Next,
    Each,
    Seat(u8),
}

#[derive(Clone)]
pub(crate) enum IVar {
    Global(usize),
    PerPlayer(usize, IPlayer),
    /// Array field and element index.
    Array(usize, Box<IExpr>),
}

#[derive(Clone)]
pub(crate) enum IExpr {
    Lit(i64),
    Special(Special),
    Arg(usize),
    Var(IVar),
    Add(Vec<IExpr>),
    Sub(Box<(IExpr, IExpr)>),
    Mul(Vec<IExpr>),
    Min(Vec<IExpr>),
    Max(Vec<IExpr>),
    Progress(Box<IPiece>),
    TrackCell(Box<(IPiece, IExpr)>),
    CountPieces {
        kind: usize,
        owner: IPlayer,
        min: Option<Box<IExpr>>,
        max: Option<Box<IExpr>>,
    },
    Div(Box<(IExpr, IExpr)>),
    Mod(Box<(IExpr, IExpr)>),
    /// Array field, first and last index (inclusive).
    Sum(usize, Box<(IExpr, IExpr)>),
    /// Cell, direction number, steps (default 1).
    Neighbor(Box<(IExpr, IExpr, Option<IExpr>)>),
    /// Start cell, direction number, slot of the bound cell, condition.
    Ray(Box<(IExpr, IExpr, usize, ICond)>),
    CountCells(Option<IPlayer>, Option<u8>),
    /// Slot of the bound value, first and last value, condition.
    Count(Box<(usize, IExpr, IExpr, ICond)>),
    /// Board value to look for: piece kind, owner.
    FindPiece(u8, IPlayer),
}

/// A track piece reference: kind index, owner, index among the owner's pieces of the kind.
#[derive(Clone)]
pub(crate) struct IPiece {
    pub kind: usize,
    pub owner: IPlayer,
    pub index: IExpr,
}

#[derive(Clone)]
pub(crate) enum ICond {
    All(Vec<ICond>),
    Any(Vec<ICond>),
    Not(Box<ICond>),
    Compare(IExpr, CmpOp, IExpr),
    CellEmpty(IExpr),
    CellOwner(IExpr, IPlayer),
    BoardFull,
    Line {
        cell: IExpr,
        length: IExpr,
        owner: IPlayer,
        exact: bool,
    },
    InPhase(u16),
    CellOpponent(IExpr, IPlayer),
    CellTagged(IExpr, usize),
    PathClear(Box<IPiece>, IExpr),
    Adjacent(IExpr, IExpr),
    CellPiece(IExpr, u8, Option<IPlayer>),
    /// Seat (default: current), action (default: every action of the first phase).
    HasMoves(Option<IPlayer>, Option<usize>),
    Repetition(IExpr),
    Attacked(IExpr, IPlayer),
}

#[derive(Clone)]
pub(crate) enum IEffect {
    Place {
        cell: IExpr,
        piece: u8,
        owner: IPlayer,
    },
    ClearCell(IExpr),
    SetVar(IVar, IExpr),
    AddVar(IVar, IExpr),
    Chance(u16),
    SetPhase(u16),
    EndTurn,
    EndGame(IOutcome),
    MovePiece(IPiece, IExpr),
    Capture(IExpr, IPlayer),
    If(ICond, Vec<IEffect>, Vec<IEffect>),
    ForEachPlayer(Vec<IEffect>),
    Repeat(IExpr, Vec<IEffect>),
    /// Loop variable (global scalar index), first and last value.
    ForRange(usize, IExpr, IExpr, Vec<IEffect>),
    While(ICond, u32, Vec<IEffect>),
    MoveCell(IExpr, IExpr),
    SetOwner(IExpr, IPlayer),
    ClearHistory,
}

#[derive(Clone, Copy)]
pub(crate) enum IOutcome {
    Winner(IPlayer),
    Draw,
}

impl Game {
    /// Parses a spec from JSON and loads it with the given variant.
    pub fn from_json(json: &str, variant: &Variant) -> Result<Game, SpecError> {
        let spec: RuleSpec =
            serde_json::from_str(json).map_err(|e| SpecError::new(format!("parse error: {e}")))?;
        Game::new(&spec, variant)
    }

    /// Resolves `variant` against `spec`, validates and compiles it.
    pub fn new(spec: &RuleSpec, variant: &Variant) -> Result<Game, SpecError> {
        let (resolved, params) = resolve(spec, variant)?;
        let hash = spec_hash(&resolved);
        let def = compile(resolved, params, hash)?;
        Ok(Game(Arc::new(def)))
    }

    /// The resolved spec (parameters bound, presets removed).
    pub fn spec(&self) -> &RuleSpec {
        &self.0.spec
    }

    /// Bound parameter values.
    pub fn params(&self) -> &BTreeMap<String, i64> {
        &self.0.params
    }

    /// Content hash of the resolved spec (SHA-256 hex of its canonical JSON).
    pub fn spec_hash(&self) -> &str {
        &self.0.hash
    }

    pub fn id(&self) -> &str {
        &self.0.spec.id
    }

    pub fn cell_count(&self) -> u32 {
        self.0.cells
    }

    /// Grid size `(rows, cols)`; a graph board reports `(1, cell_count)`.
    pub fn grid_size(&self) -> (u32, u32) {
        (self.0.rows, self.0.cols)
    }

    /// True for a `graph` board (cells without grid geometry).
    pub fn is_graph_board(&self) -> bool {
        matches!(self.0.spec.components.board, Board::Graph(_))
    }

    pub fn player_range(&self) -> (u8, u8) {
        (self.0.min_players, self.0.max_players)
    }
}

fn err<T>(msg: impl Into<String>) -> Result<T, SpecError> {
    Err(SpecError::new(msg))
}

fn intern(s: &str) -> Result<Name, SpecError> {
    Name::intern(s).map_err(|e| SpecError::new(format!("`{s}`: {e}")))
}

struct Ctx<'a> {
    globals: &'a [(Name, i64)],
    per_player: &'a [(Name, i64)],
    arrays: &'a [ArrayDef],
    phases: &'a [Name],
    pieces: &'a [Name],
    tokens: &'a [TokenKind],
    tags: &'a [(String, Vec<bool>)],
    chance: &'a [Name],
    actions: &'a [Name],
    /// Argument names in scope (an action's args, then names bound by `count` / `ray`),
    /// `None` where no argument is in scope.
    args: Option<&'a [Name]>,
    max_players: u8,
    /// Inside a `for_each_player` loop (`"each"` allowed, no nested loop).
    in_each: bool,
    /// Compiling something that decides an action's legality (see [`CAction::depends_on`]).
    in_pre: bool,
    /// Actions named by `has_moves` (collected while compiling one action's precondition).
    deps: &'a std::cell::RefCell<Vec<usize>>,
    /// Set when a `repetition` condition is compiled.
    uses_history: &'a std::cell::Cell<bool>,
}

fn compile(
    spec: RuleSpec,
    params: BTreeMap<String, i64>,
    hash: String,
) -> Result<GameDef, SpecError> {
    if spec.players.min == 0
        || spec.players.min > spec.players.max
        || spec.players.max > MAX_PLAYERS
    {
        return err(format!(
            "players must satisfy 1 <= min <= max <= {MAX_PLAYERS}"
        ));
    }

    // Board.
    let mut dirs: Vec<(Vec<u32>, Vec<u32>)> = Vec::new();
    let mut tags: Vec<(String, Vec<bool>)> = Vec::new();
    let mut tracks: Vec<Vec<Vec<u32>>> = Vec::new();
    let mut track_names: Vec<&str> = Vec::new();
    let mut graph_dirs: &[GraphDirection] = &[];
    let (rows, cols, grid_dirs): (i64, i64, &[GridDirection]) = match &spec.components.board {
        Board::Grid(grid) => {
            let rows = const_eval(&grid.rows).map_err(|e| e.context("board.grid.rows"))?;
            let cols = const_eval(&grid.cols).map_err(|e| e.context("board.grid.cols"))?;
            if rows < 1 || cols < 1 || rows.saturating_mul(cols) > MAX_CELLS {
                return err(format!(
                    "grid must be non-empty with at most {MAX_CELLS} cells"
                ));
            }
            read_tags(&grid.tags, rows * cols, &mut tags)?;
            (rows, cols, &grid.directions)
        }
        Board::Graph(graph) => {
            let n = const_eval(&graph.cells).map_err(|e| e.context("board.graph.cells"))?;
            if !(1..=MAX_CELLS).contains(&n) {
                return err(format!("graph must have 1..={MAX_CELLS} cells"));
            }
            let cell = |e: &IntExpr, what: &str| -> Result<u32, SpecError> {
                let c = const_eval(e).map_err(|x| x.context(what))?;
                if (0..n).contains(&c) {
                    Ok(c as u32)
                } else {
                    err(format!("{what}: cell {c} out of range"))
                }
            };
            read_tags(&graph.tags, n, &mut tags)?;
            for t in &graph.tracks {
                if track_names.contains(&t.id.as_str()) {
                    return err(format!("duplicate track `{}`", t.id));
                }
                track_names.push(&t.id);
                let what = format!("track `{}`", t.id);
                if t.per_seat.len() < spec.players.max as usize {
                    return err(format!(
                        "{what}: needs a path for each of {} seats",
                        spec.players.max
                    ));
                }
                let mut paths = Vec::new();
                for segs in &t.per_seat {
                    let mut path: Vec<u32> = Vec::new();
                    for seg in segs {
                        let from = const_eval(&seg.from).map_err(|e| e.context(&what))?;
                        let count = const_eval(&seg.count).map_err(|e| e.context(&what))?;
                        if count < 0 || path.len() as i64 + count > MAX_TRACK_LEN {
                            return err(format!("{what}: bad segment length"));
                        }
                        match &seg.wrap {
                            None => {
                                for i in 0..count {
                                    path.push(cell(&IntExpr::Lit(from + i), &what)?);
                                }
                            }
                            Some(ring) => {
                                let base = const_eval(&ring.base).map_err(|e| e.context(&what))?;
                                let size = const_eval(&ring.size).map_err(|e| e.context(&what))?;
                                if size < 1 || base < 0 || base.saturating_add(size) > n {
                                    return err(format!("{what}: ring outside the board"));
                                }
                                let off = from
                                    .checked_sub(base)
                                    .ok_or_else(|| SpecError::new("integer overflow"))?;
                                for i in 0..count {
                                    path.push((base + (off + i).rem_euclid(size)) as u32);
                                }
                            }
                        }
                    }
                    if path.is_empty() {
                        return err(format!("{what}: empty path"));
                    }
                    paths.push(path);
                }
                tracks.push(paths);
            }
            graph_dirs = &graph.directions;
            (1, n, &[])
        }
    };
    let mut dir_names = Vec::new();
    for d in grid_dirs {
        if (d.dr == 0 && d.dc == 0) || d.dr.abs() > rows || d.dc.abs() > cols {
            return err(format!("direction `{}` has an invalid offset", d.name));
        }
        if dir_names.contains(&d.name) {
            return err(format!("duplicate direction `{}`", d.name));
        }
        dir_names.push(d.name.clone());
        let n = (rows * cols) as usize;
        let mut fwd = vec![NO_CELL; n];
        let mut back = vec![NO_CELL; n];
        for r in 0..rows {
            for c in 0..cols {
                let i = (r * cols + c) as usize;
                let link = |sr: i64, sc: i64| {
                    let (nr, nc) = (r + sr, c + sc);
                    if (0..rows).contains(&nr) && (0..cols).contains(&nc) {
                        (nr * cols + nc) as u32
                    } else {
                        NO_CELL
                    }
                };
                fwd[i] = link(d.dr, d.dc);
                back[i] = link(-d.dr, -d.dc);
            }
        }
        dirs.push((fwd, back));
    }
    for d in graph_dirs {
        if dir_names.contains(&d.name) {
            return err(format!("duplicate direction `{}`", d.name));
        }
        dir_names.push(d.name.clone());
        let n = cols as usize;
        let mut fwd = vec![NO_CELL; n];
        let mut back = vec![NO_CELL; n];
        let what = format!("direction `{}`", d.name);
        for (a, b) in &d.links {
            let a = const_eval(a).map_err(|e| e.context(&what))?;
            let b = const_eval(b).map_err(|e| e.context(&what))?;
            if !(0..cols).contains(&a) || !(0..cols).contains(&b) || a == b {
                return err(format!("{what}: bad link [{a}, {b}]"));
            }
            let (a, b) = (a as usize, b as usize);
            if fwd[a] != NO_CELL || back[b] != NO_CELL {
                return err(format!(
                    "{what}: a cell has two neighbours the same way ([{a}, {b}])"
                ));
            }
            fwd[a] = b as u32;
            back[b] = a as u32;
        }
        dirs.push((fwd, back));
    }
    if dirs.len() > 64 {
        return err("at most 64 directions");
    }

    // Pieces, dice.
    let mut pieces = Vec::new();
    let mut tokens = Vec::new();
    for p in &spec.components.pieces {
        let n = intern(&p.id)?;
        if pieces.contains(&n) {
            return err(format!("duplicate piece `{}`", p.id));
        }
        pieces.push(n);
        match (&p.per_player, &p.track) {
            (None, None) => {}
            (Some(count), Some(track)) => {
                let count =
                    const_eval(count).map_err(|e| e.context(&format!("piece `{}`", p.id)))?;
                if !(1..=MAX_PIECES_PER_PLAYER).contains(&count) {
                    return err(format!(
                        "piece `{}`: per_player must be 1..={MAX_PIECES_PER_PLAYER}",
                        p.id
                    ));
                }
                let t = track_names
                    .iter()
                    .position(|x| *x == track)
                    .ok_or_else(|| {
                        SpecError::new(format!("piece `{}`: unknown track `{track}`", p.id))
                    })?;
                tokens.push(TokenKind {
                    name: n,
                    per_player: count as u32,
                    track: t,
                });
            }
            _ => {
                return err(format!(
                    "piece `{}`: `per_player` and `track` go together",
                    p.id
                ));
            }
        }
    }
    if pieces.len() > 254 {
        return err("at most 254 piece kinds");
    }
    let moves = spec
        .components
        .pieces
        .iter()
        .map(|p| {
            if !p.moves.is_empty() && !tokens.is_empty() {
                return err("`moves` is not available in games with track pieces");
            }
            p.moves
                .iter()
                .map(|m| pattern(m, dirs.len(), &pieces, &tags, spec.players.max))
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.context(&format!("piece `{}`: moves", p.id)))
        })
        .collect::<Result<Vec<_>, _>>()?;
    let attacks = attack_tables(&moves, dirs.len(), spec.players.max);
    let mut setup: Vec<(u32, u16)> = Vec::new();
    for st in &spec.components.setup {
        let what = format!("setup `{}`", st.piece);
        let k = pieces
            .iter()
            .position(|n| n.as_str() == st.piece)
            .ok_or_else(|| SpecError::new(format!("{what}: unknown piece")))?;
        if tokens.iter().any(|t| t.name == pieces[k]) {
            return err(format!("{what}: track pieces cannot be set up on cells"));
        }
        if st.owner >= spec.players.min {
            return err(format!("{what}: owner must be below players.min"));
        }
        for c in &st.cells {
            let c = const_eval(c).map_err(|e| e.context(&what))?;
            if !(0..rows * cols).contains(&c) {
                return err(format!("{what}: cell {c} out of range"));
            }
            if setup.iter().any(|(x, _)| *x as i64 == c) {
                return err(format!("{what}: cell {c} is set up twice"));
            }
            setup.push((c as u32, ((k as u16 + 1) << 8) | st.owner as u16));
        }
    }
    let mut dice: BTreeMap<&str, &[i64]> = BTreeMap::new();
    for d in &spec.components.dice {
        if d.faces.is_empty() || dice.insert(&d.id, &d.faces).is_some() {
            return err(format!("die `{}` is duplicated or has no faces", d.id));
        }
    }

    // State fields.
    let mut globals = Vec::new();
    let mut per_player = Vec::new();
    let mut arrays: Vec<ArrayDef> = Vec::new();
    let mut array_len = 0usize;
    let mut position_fields = Vec::new();
    for f in &spec.state.fields {
        let n = intern(&f.name)?;
        if globals
            .iter()
            .chain(per_player.iter())
            .any(|(g, _)| *g == n)
            || arrays.iter().any(|a| a.name == n)
        {
            return err(format!("duplicate state field `{}`", f.name));
        }
        let what = format!("state field `{}`", f.name);
        let init = const_eval(&f.init).map_err(|e| e.context(&what))?;
        match (&f.size, f.scope) {
            (None, scope) => {
                if !f.init_at.is_empty() {
                    return err(format!("{what}: `init_at` needs `size`"));
                }
                let field = match scope {
                    Scope::Global => {
                        globals.push((n, init));
                        PosField::Global(globals.len() - 1)
                    }
                    Scope::PerPlayer => {
                        per_player.push((n, init));
                        PosField::PerPlayer(per_player.len() - 1)
                    }
                };
                if f.position {
                    position_fields.push(field);
                }
            }
            (Some(_), Scope::PerPlayer) => {
                return err(format!("{what}: arrays (`size`) must be global"));
            }
            (Some(size), Scope::Global) => {
                let size = const_eval(size).map_err(|e| e.context(&what))?;
                if !(1..=MAX_ARRAY_LEN).contains(&size) {
                    return err(format!("{what}: size must be 1..={MAX_ARRAY_LEN}"));
                }
                let mut values = vec![init; size as usize];
                for at in &f.init_at {
                    let i = const_eval(&at.index).map_err(|e| e.context(&what))?;
                    let v = const_eval(&at.value).map_err(|e| e.context(&what))?;
                    if !(0..size).contains(&i) {
                        return err(format!("{what}: init_at index {i} out of range"));
                    }
                    values[i as usize] = v;
                }
                arrays.push(ArrayDef {
                    name: n,
                    init: values,
                    offset: array_len,
                });
                array_len += size as usize;
                if f.position {
                    position_fields.push(PosField::Array(arrays.len() - 1));
                }
            }
        }
    }

    // Names of phases, actions, chance events.
    let mut phase_names = Vec::new();
    for p in &spec.turn.phases {
        let n = intern(&p.id)?;
        if phase_names.contains(&n) {
            return err(format!("duplicate phase `{}`", p.id));
        }
        phase_names.push(n);
    }
    if phase_names.is_empty() {
        return err("turn.phases must not be empty");
    }
    let mut chance_names = Vec::new();
    for c in &spec.chance {
        let n = intern(&c.id)?;
        if chance_names.contains(&n) {
            return err(format!("duplicate chance event `{}`", c.id));
        }
        chance_names.push(n);
    }
    let mut action_names = Vec::new();
    for a in &spec.actions {
        let name = intern(&a.id)?;
        if a.id == CHANCE_ACTION || a.id == PASS_ACTION {
            return err(format!("action id `{}` is reserved", a.id));
        }
        if action_names.contains(&name) {
            return err(format!("duplicate action `{}`", a.id));
        }
        action_names.push(name);
    }
    let deps = std::cell::RefCell::new(Vec::new());
    let uses_history = std::cell::Cell::new(false);
    let base_ctx = Ctx {
        globals: &globals,
        per_player: &per_player,
        arrays: &arrays,
        phases: &phase_names,
        pieces: &pieces,
        tokens: &tokens,
        tags: &tags,
        chance: &chance_names,
        actions: &action_names,
        args: None,
        max_players: spec.players.max,
        in_each: false,
        in_pre: false,
        deps: &deps,
        uses_history: &uses_history,
    };
    if spec.turn.no_moves == NoMoves::Lose && spec.players.max != 2 {
        return err("turn.no_moves `lose` needs a two-player game");
    }

    // Actions.
    let mut actions: Vec<CAction> = Vec::new();
    for (a, &name) in spec.actions.iter().zip(&action_names) {
        if a.args.len() > MAX_ARGS {
            return err(format!("action `{}` has more than {MAX_ARGS} args", a.id));
        }
        let wrap = |e: SpecError| e.context(&format!("action `{}`", a.id));
        deps.borrow_mut().clear();
        let pre_ctx = Ctx {
            in_pre: true,
            ..base_ctx
        };
        let mut args: Vec<(Name, IDomain)> = Vec::new();
        for arg in &a.args {
            let n = intern(&arg.name)?;
            if args.iter().any(|(x, _)| *x == n) {
                return err(format!("action `{}`: duplicate arg `{}`", a.id, arg.name));
            }
            let dom = match &arg.domain {
                Domain::Cell => IDomain::Cell,
                Domain::Range { min, max } => IDomain::Range(
                    expr(min, &pre_ctx).map_err(wrap)?,
                    expr(max, &pre_ctx).map_err(wrap)?,
                ),
                Domain::Reach { from } => {
                    // Like a precondition, `from` may name the arguments before this one.
                    let names: Vec<Name> = args.iter().map(|(n, _)| *n).collect();
                    let c = Ctx {
                        args: Some(&names),
                        ..pre_ctx
                    };
                    IDomain::Reach(expr(from, &c).map_err(wrap)?)
                }
            };
            args.push((n, dom));
        }
        let arg_names: Vec<Name> = args.iter().map(|(n, _)| *n).collect();
        let pre_ctx = Ctx {
            args: Some(&arg_names),
            ..pre_ctx
        };
        let has_post = !a.postcondition.is_empty();
        let ctx = Ctx {
            args: Some(&arg_names),
            in_pre: has_post,
            ..base_ctx
        };
        let pre: Vec<ICond> = a
            .precondition
            .iter()
            .map(|c| cond(c, &pre_ctx))
            .collect::<Result<_, _>>()
            .map_err(wrap)?;
        let history_before = uses_history.replace(false);
        let effects = effects(&a.effects, &ctx).map_err(wrap)?;
        let post: Vec<ICond> = a
            .postcondition
            .iter()
            .map(|c| cond(c, &ctx))
            .collect::<Result<_, _>>()
            .map_err(wrap)?;
        if has_post && uses_history.get() {
            return err(format!(
                "action `{}`: `repetition` is not available with a postcondition",
                a.id
            ));
        }
        uses_history.set(uses_history.get() || history_before);
        let mut depends_on = deps.borrow().clone();
        depends_on.sort_unstable();
        depends_on.dedup();
        actions.push(CAction {
            name,
            depends_on,
            pre_level: pre
                .iter()
                .map(|c| {
                    // The smallest `k` such that no argument slot in `k..n` is read.
                    let n = args.len();
                    (0..n).find(|&k| !cond_reads_args(c, k, n)).unwrap_or(n)
                })
                .collect(),
            args,
            pre,
            trial: if has_post {
                trial_effects(&effects, &post)
            } else {
                Vec::new()
            },
            effects,
            post,
        });
    }

    check_action_cycles(&actions)?;

    let mut phases = Vec::new();
    for (p, name) in spec.turn.phases.iter().zip(&phase_names) {
        let mut idx = Vec::new();
        for a in &p.actions {
            let i = actions
                .iter()
                .position(|x| x.name.as_str() == a)
                .ok_or_else(|| SpecError::new(format!("phase `{}`: unknown action `{a}`", p.id)))?;
            if !idx.contains(&i) {
                idx.push(i);
            }
        }
        phases.push(CPhase {
            name: *name,
            actions: idx,
        });
    }

    // Chance events.
    let mut chance = Vec::new();
    for (c, name) in spec.chance.iter().zip(&chance_names) {
        let wrap = |e: SpecError| e.context(&format!("chance `{}`", c.id));
        let outcomes: Vec<(u32, Vec<IEffect>)> = match &c.source {
            ChanceSource::Die { die, into } => {
                let faces = dice.get(die.as_str()).ok_or_else(|| {
                    SpecError::new(format!("chance `{}`: unknown die `{die}`", c.id))
                })?;
                if into.index.is_some() {
                    return err(format!(
                        "chance `{}`: a die rolls into a scalar field",
                        c.id
                    ));
                }
                let target = var(&into.var, into.player.as_ref(), None, &base_ctx).map_err(wrap)?;
                faces
                    .iter()
                    .map(|f| {
                        let t = match &target {
                            IVar::Global(i) => IVar::Global(*i),
                            IVar::PerPlayer(i, p) => IVar::PerPlayer(*i, *p),
                            IVar::Array(..) => unreachable!("rejected above"),
                        };
                        (1, vec![IEffect::SetVar(t, IExpr::Lit(*f))])
                    })
                    .collect()
            }
            ChanceSource::Weighted(list) => list
                .iter()
                .map(|o| {
                    let effs = o
                        .effects
                        .iter()
                        .map(|e| effect(e, &base_ctx))
                        .collect::<Result<Vec<_>, _>>()?;
                    Ok((o.weight, effs))
                })
                .collect::<Result<_, SpecError>>()
                .map_err(wrap)?,
        };
        let total: u64 = outcomes.iter().map(|(w, _)| *w as u64).sum();
        if total == 0 {
            return err(format!(
                "chance `{}` has no outcome with positive weight",
                c.id
            ));
        }
        let then = c
            .then
            .iter()
            .map(|e| effect(e, &base_ctx))
            .collect::<Result<_, _>>()
            .map_err(wrap)?;
        chance.push(CChance {
            name: *name,
            outcomes,
            total,
            then,
        });
    }

    let rules = spec
        .termination
        .rules
        .iter()
        .map(|r| Ok((cond(&r.when, &base_ctx)?, outcome(&r.outcome, &base_ctx)?)))
        .collect::<Result<_, SpecError>>()
        .map_err(|e| e.context("termination"))?;

    Ok(GameDef {
        rows: rows as u32,
        cols: cols as u32,
        cells: (rows * cols) as u32,
        dirs,
        setup,
        track_history: uses_history.get(),
        position_fields,
        moves,
        attacks,
        pieces,
        tags,
        tracks,
        tokens,
        globals,
        per_player,
        arrays,
        phases,
        actions,
        chance,
        rules,
        no_moves: spec.turn.no_moves,
        scoring: spec.scoring,
        min_players: spec.players.min,
        max_players: spec.players.max,
        chance_action: intern(CHANCE_ACTION)?,
        chance_arg: intern(crate::moves::CHANCE_ARG)?,
        pass_action: intern(PASS_ACTION)?,
        alphabet: OnceLock::new(),
        spec,
        params,
        hash,
    })
}

fn read_tags(
    spec: &BTreeMap<String, Vec<IntExpr>>,
    cells: i64,
    out: &mut Vec<(String, Vec<bool>)>,
) -> Result<(), SpecError> {
    for (name, list) in spec {
        let what = format!("tag `{name}`");
        let mut member = vec![false; cells as usize];
        for c in list {
            let c = const_eval(c).map_err(|e| e.context(&what))?;
            if !(0..cells).contains(&c) {
                return err(format!("{what}: cell {c} out of range"));
            }
            member[c as usize] = true;
        }
        out.push((name.clone(), member));
    }
    Ok(())
}

/// Longest `leap` path.
const MAX_LEAP: usize = 8;

fn pattern(
    m: &MovePattern,
    n_dirs: usize,
    pieces: &[Name],
    tags: &[(String, Vec<bool>)],
    max_players: u8,
) -> Result<CPattern, SpecError> {
    let dir = |d: &u8| {
        if (*d as usize) < 2 * n_dirs {
            Ok(*d as usize)
        } else {
            err(format!("direction number {d} out of range"))
        }
    };
    let list = |v: &[u8]| v.iter().map(dir).collect::<Result<Vec<_>, _>>();
    let shape = match (m.slide.is_empty(), m.leap.is_empty()) {
        (false, true) => {
            if m.clear_path {
                return err("`clear_path` goes with `leap`");
            }
            CShape::Slide {
                dirs: list(&m.slide)?,
                max: m.max.unwrap_or(u32::MAX),
                screens: m.screens.unwrap_or(0),
            }
        }
        (true, false) => {
            if m.max.is_some() || m.screens.is_some() {
                return err("`max` and `screens` go with `slide`");
            }
            if m.leap.iter().any(|p| p.is_empty() || p.len() > MAX_LEAP) {
                return err(format!("a `leap` path has 1..={MAX_LEAP} directions"));
            }
            CShape::Leap {
                paths: m.leap.iter().map(|p| list(p)).collect::<Result<_, _>>()?,
                clear: m.clear_path,
            }
        }
        _ => return err("a pattern has either `slide` or `leap`"),
    };
    if m.seat.is_some_and(|s| s >= max_players) {
        return err("seat out of range");
    }
    if m.target.is_some() && m.landing != Landing::Capture {
        return err("`target` needs `landing: capture`");
    }
    let tag = |t: &Option<String>| -> Result<Option<usize>, SpecError> {
        t.as_ref()
            .map(|t| {
                tags.iter()
                    .position(|(n, _)| n == t)
                    .ok_or_else(|| SpecError::new(format!("unknown cell tag `{t}`")))
            })
            .transpose()
    };
    let target = m
        .target
        .as_ref()
        .map(|t| {
            pieces
                .iter()
                .position(|n| n.as_str() == t)
                .map(|k| k as u8)
                .ok_or_else(|| SpecError::new(format!("unknown piece `{t}`")))
        })
        .transpose()?;
    Ok(CPattern {
        shape,
        landing: m.landing,
        seat: m.seat,
        limits: CLimits {
            from_tag: tag(&m.from_tag)?,
            to_tag: tag(&m.to_tag)?,
            target,
        },
    })
}

/// Turns the capturing patterns around, one table per seat (none when no piece has patterns).
fn attack_tables(moves: &[Vec<CPattern>], n_dirs: usize, seats: u8) -> Vec<AttackTable> {
    if moves.iter().all(Vec::is_empty) {
        return Vec::new();
    }
    let opposite = |d: usize| if d < n_dirs { d + n_dirs } else { d - n_dirs };
    (0..seats)
        .map(|seat| {
            let mut t = AttackTable::default();
            for (kind, patterns) in moves.iter().enumerate() {
                let value = board_value(kind as u8, seat);
                for p in patterns {
                    if p.landing == Landing::Empty || p.seat.is_some_and(|s| s != seat) {
                        continue;
                    }
                    match &p.shape {
                        CShape::Slide { dirs, max, screens } => {
                            for &d in dirs {
                                let back = opposite(d);
                                let hit = SlideHit {
                                    value,
                                    max: *max,
                                    screens: *screens,
                                    limits: p.limits,
                                };
                                match t.slides.iter_mut().find(|s| s.back == back) {
                                    Some(s) => {
                                        s.screens = s.screens.max(*screens);
                                        s.hits.push(hit);
                                    }
                                    None => t.slides.push(SlideAttack {
                                        back,
                                        screens: *screens,
                                        hits: vec![hit],
                                    }),
                                }
                            }
                        }
                        CShape::Leap { paths, clear } => {
                            t.leaps.extend(paths.iter().map(|path| LeapAttack {
                                value,
                                back: path.iter().rev().map(|&d| opposite(d)).collect(),
                                clear: *clear,
                                limits: p.limits,
                            }));
                        }
                    }
                }
            }
            t
        })
        .collect()
}

/// Encoded board value of a placed piece (`0` is an empty cell).
pub(crate) fn board_value(kind: u8, owner: u8) -> u16 {
    ((kind as u16 + 1) << 8) | owner as u16
}

/// Rejects actions whose legality depends on each other through `has_moves` in a cycle
/// (evaluating them would never end).
fn check_action_cycles(actions: &[CAction]) -> Result<(), SpecError> {
    // 0 = unvisited, 1 = on the stack, 2 = done. Iterative DFS, bounded by the action count.
    let mut mark = vec![0u8; actions.len()];
    for start in 0..actions.len() {
        if mark[start] != 0 {
            continue;
        }
        let mut stack: Vec<(usize, usize)> = vec![(start, 0)];
        mark[start] = 1;
        while let Some(&mut (a, ref mut next)) = stack.last_mut() {
            if let Some(&b) = actions[a].depends_on.get(*next) {
                *next += 1;
                match mark[b] {
                    0 => {
                        mark[b] = 1;
                        stack.push((b, 0));
                    }
                    1 => {
                        return err(format!(
                            "action `{}`: `has_moves` dependencies form a cycle through `{}`",
                            actions[a].name, actions[b].name
                        ));
                    }
                    _ => {}
                }
            } else {
                mark[a] = 2;
                stack.pop();
            }
        }
    }
    Ok(())
}

/// One node of a condition or expression tree.
#[derive(Clone, Copy)]
enum Node<'a> {
    Cond(&'a ICond),
    Expr(&'a IExpr),
}

/// True if `f` holds for `c` or anything nested in it.
fn any_in_cond(c: &ICond, f: &dyn Fn(Node) -> bool) -> bool {
    let e = |x: &IExpr| any_in_expr(x, f);
    if f(Node::Cond(c)) {
        return true;
    }
    match c {
        ICond::All(v) | ICond::Any(v) => v.iter().any(|x| any_in_cond(x, f)),
        ICond::Not(x) => any_in_cond(x, f),
        ICond::Compare(a, _, b) | ICond::Adjacent(a, b) => e(a) || e(b),
        ICond::CellEmpty(x)
        | ICond::CellOwner(x, _)
        | ICond::CellOpponent(x, _)
        | ICond::CellTagged(x, _)
        | ICond::CellPiece(x, _, _)
        | ICond::Attacked(x, _)
        | ICond::Repetition(x) => e(x),
        ICond::Line { cell, length, .. } => e(cell) || e(length),
        ICond::PathClear(p, x) => e(&p.index) || e(x),
        ICond::BoardFull | ICond::InPhase(_) | ICond::HasMoves(..) => false,
    }
}

/// True if `f` holds for `x` or anything nested in it.
fn any_in_expr(x: &IExpr, f: &dyn Fn(Node) -> bool) -> bool {
    let e = |y: &IExpr| any_in_expr(y, f);
    if f(Node::Expr(x)) {
        return true;
    }
    match x {
        IExpr::Lit(_)
        | IExpr::Special(_)
        | IExpr::Arg(_)
        | IExpr::CountCells(..)
        | IExpr::FindPiece(..) => false,
        IExpr::Var(v) => any_in_var(v, f),
        IExpr::Add(v) | IExpr::Mul(v) | IExpr::Min(v) | IExpr::Max(v) => v.iter().any(e),
        IExpr::Sub(b) | IExpr::Div(b) | IExpr::Mod(b) => e(&b.0) || e(&b.1),
        IExpr::Sum(_, b) => e(&b.0) || e(&b.1),
        IExpr::Progress(p) => e(&p.index),
        IExpr::TrackCell(b) => e(&b.0.index) || e(&b.1),
        IExpr::CountPieces { min, max, .. } => {
            min.as_deref().is_some_and(e) || max.as_deref().is_some_and(e)
        }
        IExpr::Neighbor(b) => e(&b.0) || e(&b.1) || b.2.as_ref().is_some_and(e),
        IExpr::Ray(b) => e(&b.0) || e(&b.1) || any_in_cond(&b.3, f),
        IExpr::Count(b) => e(&b.1) || e(&b.2) || any_in_cond(&b.3, f),
    }
}

/// [`any_in_expr`] for the index of an array element.
fn any_in_var(v: &IVar, f: &dyn Fn(Node) -> bool) -> bool {
    matches!(v, IVar::Array(_, i) if any_in_expr(i, f))
}

/// True if `f` holds for a condition or expression read by any of `effects`.
fn any_in_effects(effects: &[IEffect], f: &dyn Fn(Node) -> bool) -> bool {
    let e = |x: &IExpr| any_in_expr(x, f);
    effects.iter().any(|x| match x {
        IEffect::Place { cell, .. } => e(cell),
        IEffect::ClearCell(x) | IEffect::Capture(x, _) | IEffect::SetOwner(x, _) => e(x),
        IEffect::SetVar(v, x) | IEffect::AddVar(v, x) => any_in_var(v, f) || e(x),
        IEffect::MovePiece(p, x) => e(&p.index) || e(x),
        IEffect::MoveCell(a, b) => e(a) || e(b),
        IEffect::If(c, a, b) => any_in_cond(c, f) || any_in_effects(a, f) || any_in_effects(b, f),
        IEffect::ForEachPlayer(v) => any_in_effects(v, f),
        IEffect::Repeat(x, v) => e(x) || any_in_effects(v, f),
        IEffect::ForRange(_, a, b, v) => e(a) || e(b) || any_in_effects(v, f),
        IEffect::While(c, _, v) => any_in_cond(c, f) || any_in_effects(v, f),
        IEffect::Chance(_)
        | IEffect::SetPhase(_)
        | IEffect::EndTurn
        | IEffect::EndGame(_)
        | IEffect::ClearHistory => false,
    })
}

/// True if the condition reads an argument slot in `lo..n` (`n` = number of action arguments).
fn cond_reads_args(c: &ICond, lo: usize, n: usize) -> bool {
    any_in_cond(
        c,
        &|x| matches!(x, Node::Expr(IExpr::Arg(i)) if (lo..n).contains(i)),
    )
}

/// The effects that can change whether `post` holds, for trying moves out quickly: bookkeeping
/// (writes to variables nothing else in the trial reads, `clear_history`) is left out. The full
/// effects run when the move is played, so an evaluation error in skipped bookkeeping (a spec
/// bug) shows up there, as it does for actions without postconditions.
fn trial_effects(effects: &[IEffect], post: &[ICond]) -> Vec<IEffect> {
    /// Keeps the effects that matter, given the variables known to be read.
    fn keep(effects: &[IEffect], read: &dyn Fn(&IVar) -> bool) -> Vec<IEffect> {
        effects
            .iter()
            .filter_map(|e| match e {
                IEffect::ClearHistory => None,
                IEffect::SetVar(v, _) | IEffect::AddVar(v, _) if !read(v) => None,
                IEffect::If(c, a, b) => {
                    let (a, b) = (keep(a, read), keep(b, read));
                    (!a.is_empty() || !b.is_empty()).then(|| IEffect::If(c.clone(), a, b))
                }
                _ => Some(e.clone()),
            })
            .collect()
    }
    let same = |a: &IVar, b: &IVar| match (a, b) {
        (IVar::Global(i), IVar::Global(j)) => i == j,
        (IVar::PerPlayer(i, _), IVar::PerPlayer(j, _)) => i == j,
        (IVar::Array(i, _), IVar::Array(j, _)) => i == j,
        _ => false,
    };
    // Leave everything out first, then put back what the kept part turns out to read. Each
    // round keeps at least one more effect, so this ends.
    let mut kept = keep(effects, &|_| false);
    loop {
        let next = {
            let read = |v: &IVar| {
                let hit = |x: Node| match x {
                    Node::Expr(IExpr::Var(w)) => same(v, w),
                    Node::Expr(IExpr::Sum(a, _)) => matches!(v, IVar::Array(b, _) if a == b),
                    // The named action may read any variable.
                    Node::Cond(ICond::HasMoves(..)) => true,
                    _ => false,
                };
                any_in_effects(&kept, &hit) || post.iter().any(|c| any_in_cond(c, &hit))
            };
            keep(effects, &read)
        };
        if count_effects(&next) == count_effects(&kept) {
            return next;
        }
        kept = next;
    }
}

fn count_effects(effects: &[IEffect]) -> usize {
    effects
        .iter()
        .map(|e| match e {
            IEffect::If(_, a, b) => 1 + count_effects(a) + count_effects(b),
            _ => 1,
        })
        .sum()
}

/// A context with one more argument slot named `name` (for `count` / `ray`), and its slot.
fn bind_name(name: &str, ctx: &Ctx) -> Result<(Vec<Name>, usize), SpecError> {
    let n = intern(name)?;
    let mut names: Vec<Name> = ctx.args.unwrap_or(&[]).to_vec();
    if names.contains(&n) {
        return err(format!("`{name}` is already an argument name in scope"));
    }
    if names.len() >= MAX_BOUND_SLOTS {
        return err(format!(
            "at most {MAX_BOUND_SLOTS} arguments and bound names in scope"
        ));
    }
    names.push(n);
    let slot = names.len() - 1;
    Ok((names, slot))
}

fn piece_kind(id: &str, ctx: &Ctx) -> Result<u8, SpecError> {
    let k = ctx
        .pieces
        .iter()
        .position(|n| n.as_str() == id)
        .ok_or_else(|| SpecError::new(format!("unknown piece `{id}`")))?;
    if ctx.tokens.iter().any(|t| t.name == ctx.pieces[k]) {
        return err(format!("`{id}` is a track piece, not a placed piece"));
    }
    Ok(k as u8)
}

/// Evaluates a constant expression (literals and arithmetic only).
fn const_eval(e: &IntExpr) -> Result<i64, SpecError> {
    let ov = || SpecError::new("integer overflow");
    match e {
        IntExpr::Lit(v) => Ok(*v),
        IntExpr::Add(a) => a.add.iter().try_fold(0i64, |acc, x| {
            acc.checked_add(const_eval(x)?).ok_or_else(ov)
        }),
        IntExpr::Mul(m) => m.mul.iter().try_fold(1i64, |acc, x| {
            acc.checked_mul(const_eval(x)?).ok_or_else(ov)
        }),
        IntExpr::Sub(s) => const_eval(&s.sub.0)?
            .checked_sub(const_eval(&s.sub.1)?)
            .ok_or_else(ov),
        IntExpr::Min(m) => const_fold(&m.min, i64::min),
        IntExpr::Max(m) => const_fold(&m.max, i64::max),
        IntExpr::Param(p) => err(format!("unresolved parameter `{}`", p.param)),
        _ => err("expected a constant expression"),
    }
}

fn const_fold(v: &[IntExpr], f: fn(i64, i64) -> i64) -> Result<i64, SpecError> {
    let mut acc: Option<i64> = None;
    for x in v {
        let x = const_eval(x)?;
        acc = Some(acc.map_or(x, |a| f(a, x)));
    }
    acc.ok_or_else(|| SpecError::new("`min`/`max` need at least one value"))
}

fn player(p: &PlayerRef, ctx: &Ctx) -> Result<IPlayer, SpecError> {
    Ok(match p {
        PlayerRef::Named(NamedPlayer::Current) => IPlayer::Current,
        PlayerRef::Named(NamedPlayer::LastMover) => IPlayer::LastMover,
        PlayerRef::Named(NamedPlayer::Next) => IPlayer::Next,
        PlayerRef::Named(NamedPlayer::Each) => {
            if !ctx.in_each {
                return err("`each` is only valid inside `for_each_player`");
            }
            IPlayer::Each
        }
        PlayerRef::Seat(s) => {
            if s.seat >= ctx.max_players {
                return err(format!("seat {} out of range", s.seat));
            }
            IPlayer::Seat(s.seat)
        }
    })
}

fn var(
    name: &str,
    p: Option<&PlayerRef>,
    index: Option<&IntExpr>,
    ctx: &Ctx,
) -> Result<IVar, SpecError> {
    if let Some(i) = ctx.arrays.iter().position(|a| a.name.as_str() == name) {
        if p.is_some() {
            return err(format!("array `{name}` takes no player"));
        }
        let index =
            index.ok_or_else(|| SpecError::new(format!("array `{name}` needs an `index`")))?;
        return Ok(IVar::Array(i, Box::new(expr(index, ctx)?)));
    }
    if index.is_some() {
        return err(format!("variable `{name}` is not an array; drop `index`"));
    }
    if let Some(i) = ctx.globals.iter().position(|(n, _)| n.as_str() == name) {
        if p.is_some() {
            return err(format!("global variable `{name}` takes no player"));
        }
        return Ok(IVar::Global(i));
    }
    if let Some(i) = ctx.per_player.iter().position(|(n, _)| n.as_str() == name) {
        let p = p.ok_or_else(|| {
            SpecError::new(format!("per-player variable `{name}` needs a player"))
        })?;
        return Ok(IVar::PerPlayer(i, player(p, ctx)?));
    }
    err(format!("unknown variable `{name}`"))
}

fn array_index(name: &str, ctx: &Ctx) -> Result<usize, SpecError> {
    ctx.arrays
        .iter()
        .position(|a| a.name.as_str() == name)
        .ok_or_else(|| SpecError::new(format!("`{name}` is not an array field")))
}

fn expr(e: &IntExpr, ctx: &Ctx) -> Result<IExpr, SpecError> {
    Ok(match e {
        IntExpr::Lit(v) => IExpr::Lit(*v),
        IntExpr::Special(s) => IExpr::Special(*s),
        IntExpr::Param(p) => return err(format!("unresolved parameter `{}`", p.param)),
        IntExpr::Arg(a) => {
            let args = ctx.args.ok_or_else(|| {
                SpecError::new(format!("argument `{}` used outside an action", a.arg))
            })?;
            let i = args
                .iter()
                .position(|n| n.as_str() == a.arg)
                .ok_or_else(|| SpecError::new(format!("unknown argument `{}`", a.arg)))?;
            IExpr::Arg(i)
        }
        IntExpr::Var(v) => IExpr::Var(var(&v.var, v.player.as_ref(), v.index.as_deref(), ctx)?),
        IntExpr::Add(a) => IExpr::Add(
            a.add
                .iter()
                .map(|x| expr(x, ctx))
                .collect::<Result<_, _>>()?,
        ),
        IntExpr::Mul(m) => IExpr::Mul(
            m.mul
                .iter()
                .map(|x| expr(x, ctx))
                .collect::<Result<_, _>>()?,
        ),
        IntExpr::Sub(s) => IExpr::Sub(Box::new((expr(&s.sub.0, ctx)?, expr(&s.sub.1, ctx)?))),
        IntExpr::Min(m) => IExpr::Min(nonempty(&m.min, "min", ctx)?),
        IntExpr::Max(m) => IExpr::Max(nonempty(&m.max, "max", ctx)?),
        IntExpr::Progress(p) => IExpr::Progress(Box::new(piece(&p.progress, ctx)?)),
        IntExpr::TrackCell(t) => IExpr::TrackCell(Box::new((
            piece(&t.track_cell.piece, ctx)?,
            expr(&t.track_cell.progress, ctx)?,
        ))),
        IntExpr::CountPieces(c) => {
            let c = &c.count_pieces;
            let bound = |b: &Option<IntExpr>| -> Result<Option<Box<IExpr>>, SpecError> {
                b.as_ref().map(|x| expr(x, ctx).map(Box::new)).transpose()
            };
            IExpr::CountPieces {
                kind: token_kind(&c.kind, ctx)?,
                owner: player(&c.owner, ctx)?,
                min: bound(&c.min_progress)?,
                max: bound(&c.max_progress)?,
            }
        }
        IntExpr::Div(d) => IExpr::Div(Box::new((expr(&d.div.0, ctx)?, expr(&d.div.1, ctx)?))),
        IntExpr::Mod(m) => IExpr::Mod(Box::new((expr(&m.modulo.0, ctx)?, expr(&m.modulo.1, ctx)?))),
        IntExpr::Sum(s) => IExpr::Sum(
            array_index(&s.sum.var, ctx)?,
            Box::new((expr(&s.sum.from, ctx)?, expr(&s.sum.to, ctx)?)),
        ),
        IntExpr::Neighbor(n) => {
            let n = &n.neighbor;
            IExpr::Neighbor(Box::new((
                expr(&n.cell, ctx)?,
                expr(&n.dir, ctx)?,
                n.steps.as_ref().map(|s| expr(s, ctx)).transpose()?,
            )))
        }
        IntExpr::Ray(r) => {
            let r = &r.ray;
            let (names, slot) = bind_name(&r.bind, ctx)?;
            let inner = Ctx {
                args: Some(&names),
                ..*ctx
            };
            IExpr::Ray(Box::new((
                expr(&r.from, ctx)?,
                expr(&r.dir, ctx)?,
                slot,
                cond(&r.cond, &inner)?,
            )))
        }
        IntExpr::CountCells(c) => IExpr::CountCells(
            c.count_cells
                .owner
                .as_ref()
                .map(|p| player(p, ctx))
                .transpose()?,
            c.count_cells
                .piece
                .as_ref()
                .map(|p| piece_kind(p, ctx))
                .transpose()?,
        ),
        IntExpr::Count(c) => {
            let c = &c.count;
            let (names, slot) = bind_name(&c.bind, ctx)?;
            let inner = Ctx {
                args: Some(&names),
                ..*ctx
            };
            IExpr::Count(Box::new((
                slot,
                expr(&c.from, ctx)?,
                expr(&c.to, ctx)?,
                cond(&c.cond, &inner)?,
            )))
        }
        IntExpr::FindPiece(f) => IExpr::FindPiece(
            piece_kind(&f.find_piece.piece, ctx)?,
            player(&f.find_piece.owner, ctx)?,
        ),
    })
}

fn nonempty(v: &[IntExpr], what: &str, ctx: &Ctx) -> Result<Vec<IExpr>, SpecError> {
    if v.is_empty() {
        return err(format!("`{what}` needs at least one value"));
    }
    v.iter().map(|x| expr(x, ctx)).collect()
}

fn token_kind(kind: &str, ctx: &Ctx) -> Result<usize, SpecError> {
    ctx.tokens
        .iter()
        .position(|t| t.name.as_str() == kind)
        .ok_or_else(|| SpecError::new(format!("`{kind}` is not a track piece kind")))
}

fn piece(p: &PieceRef, ctx: &Ctx) -> Result<IPiece, SpecError> {
    Ok(IPiece {
        kind: token_kind(&p.kind, ctx)?,
        owner: player(&p.owner, ctx)?,
        index: expr(&p.index, ctx)?,
    })
}

fn cond(c: &Cond, ctx: &Ctx) -> Result<ICond, SpecError> {
    let many = |v: &[Cond]| {
        v.iter()
            .map(|x| cond(x, ctx))
            .collect::<Result<Vec<_>, _>>()
    };
    Ok(match c {
        Cond::All(v) => ICond::All(many(v)?),
        Cond::Any(v) => ICond::Any(many(v)?),
        Cond::Not(c) => ICond::Not(Box::new(cond(c, ctx)?)),
        Cond::Compare(cmp) => ICond::Compare(expr(&cmp.left, ctx)?, cmp.op, expr(&cmp.right, ctx)?),
        Cond::CellEmpty(e) => ICond::CellEmpty(expr(e, ctx)?),
        Cond::CellOwner { cell, player: p } => ICond::CellOwner(expr(cell, ctx)?, player(p, ctx)?),
        Cond::BoardFull => ICond::BoardFull,
        Cond::Line(l) => ICond::Line {
            cell: expr(&l.cell, ctx)?,
            length: expr(&l.length, ctx)?,
            owner: player(&l.owner, ctx)?,
            exact: l.exact,
        },
        Cond::InPhase(p) => ICond::InPhase(phase_index(p, ctx)?),
        Cond::CellOpponent { cell, player: p } => {
            ICond::CellOpponent(expr(cell, ctx)?, player(p, ctx)?)
        }
        Cond::CellTagged { cell, tag } => ICond::CellTagged(
            expr(cell, ctx)?,
            ctx.tags
                .iter()
                .position(|(n, _)| n == tag)
                .ok_or_else(|| SpecError::new(format!("unknown cell tag `{tag}`")))?,
        ),
        Cond::PathClear { piece: p, steps } => {
            ICond::PathClear(Box::new(piece(p, ctx)?), expr(steps, ctx)?)
        }
        Cond::Adjacent { a, b } => ICond::Adjacent(expr(a, ctx)?, expr(b, ctx)?),
        Cond::CellPiece {
            cell,
            piece,
            player: p,
        } => ICond::CellPiece(
            expr(cell, ctx)?,
            piece_kind(piece, ctx)?,
            p.as_ref().map(|p| player(p, ctx)).transpose()?,
        ),
        Cond::HasMoves(h) => {
            let action = match &h.action {
                None if ctx.in_pre => {
                    return err(
                        "`has_moves` must name an `action` where it decides if a move is legal",
                    );
                }
                None => None,
                Some(a) => {
                    let i = ctx
                        .actions
                        .iter()
                        .position(|n| n.as_str() == a)
                        .ok_or_else(|| {
                            SpecError::new(format!("has_moves: unknown action `{a}`"))
                        })?;
                    if ctx.in_pre {
                        ctx.deps.borrow_mut().push(i);
                    }
                    Some(i)
                }
            };
            ICond::HasMoves(
                h.player.as_ref().map(|p| player(p, ctx)).transpose()?,
                action,
            )
        }
        Cond::Repetition(n) => {
            ctx.uses_history.set(true);
            ICond::Repetition(expr(n, ctx)?)
        }
        Cond::Attacked { cell, by } => ICond::Attacked(expr(cell, ctx)?, player(by, ctx)?),
    })
}

fn phase_index(p: &str, ctx: &Ctx) -> Result<u16, SpecError> {
    ctx.phases
        .iter()
        .position(|n| n.as_str() == p)
        .map(|i| i as u16)
        .ok_or_else(|| SpecError::new(format!("unknown phase `{p}`")))
}

fn outcome(o: &OutcomeSpec, ctx: &Ctx) -> Result<IOutcome, SpecError> {
    Ok(match o {
        OutcomeSpec::Winner(p) => IOutcome::Winner(player(p, ctx)?),
        OutcomeSpec::Draw => IOutcome::Draw,
    })
}

fn effect(e: &Effect, ctx: &Ctx) -> Result<IEffect, SpecError> {
    Ok(match e {
        Effect::Place(p) => {
            if ctx.tokens.iter().any(|t| t.name.as_str() == p.piece) {
                return err(format!(
                    "`{}` is a track piece; use `move_piece`, not `place`",
                    p.piece
                ));
            }
            IEffect::Place {
                cell: expr(&p.cell, ctx)?,
                piece: ctx
                    .pieces
                    .iter()
                    .position(|n| n.as_str() == p.piece)
                    .ok_or_else(|| SpecError::new(format!("unknown piece `{}`", p.piece)))?
                    as u8,
                owner: player(&p.owner, ctx)?,
            }
        }
        Effect::ClearCell(c) => IEffect::ClearCell(expr(c, ctx)?),
        Effect::SetVar(a) => IEffect::SetVar(
            var(&a.var, a.player.as_ref(), a.index.as_ref(), ctx)?,
            expr(&a.value, ctx)?,
        ),
        Effect::AddVar(a) => IEffect::AddVar(
            var(&a.var, a.player.as_ref(), a.index.as_ref(), ctx)?,
            expr(&a.value, ctx)?,
        ),
        Effect::Chance(id) => IEffect::Chance(
            ctx.chance
                .iter()
                .position(|n| n.as_str() == id)
                .ok_or_else(|| SpecError::new(format!("unknown chance event `{id}`")))?
                as u16,
        ),
        Effect::SetPhase(p) => IEffect::SetPhase(phase_index(p, ctx)?),
        Effect::EndTurn => IEffect::EndTurn,
        Effect::EndGame(o) => IEffect::EndGame(outcome(o, ctx)?),
        Effect::MovePiece { piece: p, to } => IEffect::MovePiece(piece(p, ctx)?, expr(to, ctx)?),
        Effect::Capture { cell, player: p } => IEffect::Capture(expr(cell, ctx)?, player(p, ctx)?),
        Effect::If(i) => {
            let list = |v: &[Effect]| {
                v.iter()
                    .map(|e| effect(e, ctx))
                    .collect::<Result<Vec<_>, _>>()
            };
            IEffect::If(cond(&i.cond, ctx)?, list(&i.then)?, list(&i.otherwise)?)
        }
        Effect::ForEachPlayer(v) => {
            if ctx.in_each {
                return err("`for_each_player` loops do not nest");
            }
            let inner = Ctx {
                in_each: true,
                ..*ctx
            };
            IEffect::ForEachPlayer(
                v.iter()
                    .map(|e| effect(e, &inner))
                    .collect::<Result<_, _>>()?,
            )
        }
        Effect::Repeat(r) => IEffect::Repeat(expr(&r.times, ctx)?, effects(&r.body, ctx)?),
        Effect::ForRange(f) => {
            let i = ctx
                .globals
                .iter()
                .position(|(n, _)| n.as_str() == f.var)
                .ok_or_else(|| {
                    SpecError::new(format!(
                        "for_range: `{}` must be a global scalar state field",
                        f.var
                    ))
                })?;
            IEffect::ForRange(
                i,
                expr(&f.from, ctx)?,
                expr(&f.to, ctx)?,
                effects(&f.body, ctx)?,
            )
        }
        Effect::While(w) => {
            if w.max == 0 || w.max as i64 > MAX_LOOP_ITERATIONS {
                return err(format!("while: max must be 1..={MAX_LOOP_ITERATIONS}"));
            }
            IEffect::While(cond(&w.cond, ctx)?, w.max, effects(&w.body, ctx)?)
        }
        Effect::MoveCell { from, to } => IEffect::MoveCell(expr(from, ctx)?, expr(to, ctx)?),
        Effect::SetOwner { cell, player: p } => {
            IEffect::SetOwner(expr(cell, ctx)?, player(p, ctx)?)
        }
        Effect::ClearHistory => IEffect::ClearHistory,
    })
}

fn effects(v: &[Effect], ctx: &Ctx) -> Result<Vec<IEffect>, SpecError> {
    v.iter().map(|e| effect(e, ctx)).collect()
}

/// An integer expression over a state of one game, evaluated from the point of view of a seat.
/// Built by [`Game::compile_seat_expr`]; not part of the rules (bots use it to score positions).
pub struct SeatExpr {
    pub(crate) game: Game,
    pub(crate) expr: IExpr,
}

impl Game {
    /// Compiles `e` (parameters are bound to this game's values). Inside it the seat is
    /// `{"arg": "seat"}` as a number and `"each"` as a player reference.
    pub fn compile_seat_expr(&self, e: &IntExpr) -> Result<SeatExpr, SpecError> {
        let def = &self.0;
        let e = crate::variant::bind_params(e, &def.params)?;
        let phases: Vec<Name> = def.phases.iter().map(|p| p.name).collect();
        let chance: Vec<Name> = def.chance.iter().map(|c| c.name).collect();
        let actions: Vec<Name> = def.actions.iter().map(|a| a.name).collect();
        let args = [intern("seat")?];
        let deps = std::cell::RefCell::new(Vec::new());
        let uses_history = std::cell::Cell::new(false);
        let ctx = Ctx {
            globals: &def.globals,
            per_player: &def.per_player,
            arrays: &def.arrays,
            phases: &phases,
            pieces: &def.pieces,
            tokens: &def.tokens,
            tags: &def.tags,
            chance: &chance,
            actions: &actions,
            args: Some(&args),
            max_players: def.max_players,
            in_each: true,
            in_pre: false,
            deps: &deps,
            uses_history: &uses_history,
        };
        let expr = expr(&e, &ctx)?;
        if uses_history.get() && !def.track_history {
            return err("`repetition` needs a game that keeps a position history");
        }
        Ok(SeatExpr {
            game: self.clone(),
            expr,
        })
    }
}
