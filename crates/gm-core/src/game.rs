//! A loaded game: a resolved spec compiled to an index-based IR for fast interpretation.

use std::collections::BTreeMap;
use std::sync::Arc;

use crate::error::SpecError;
use crate::moves::{CHANCE_ACTION, MAX_ARGS, Name, PASS_ACTION};
use crate::spec::*;
use crate::variant::{Variant, resolve, spec_hash};

/// Maximum number of seats supported by the engine.
pub const MAX_PLAYERS: u8 = 16;
/// Maximum number of board cells.
pub const MAX_CELLS: i64 = 1 << 16;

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
    pub pieces: Vec<Name>,
    pub globals: Vec<(Name, i64)>,
    pub per_player: Vec<(Name, i64)>,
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
}

pub(crate) struct CPhase {
    pub name: Name,
    pub actions: Vec<usize>,
}

pub(crate) struct CAction {
    pub name: Name,
    pub args: Vec<(Name, IDomain)>,
    pub pre: Vec<ICond>,
    pub effects: Vec<IEffect>,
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
}

#[derive(Clone, Copy)]
pub(crate) enum IPlayer {
    Current,
    LastMover,
    Next,
    Seat(u8),
}

pub(crate) enum IVar {
    Global(usize),
    PerPlayer(usize, IPlayer),
}

pub(crate) enum IExpr {
    Lit(i64),
    Special(Special),
    Arg(usize),
    Var(IVar),
    Add(Vec<IExpr>),
    Sub(Box<(IExpr, IExpr)>),
    Mul(Vec<IExpr>),
}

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
}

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

    /// Grid size `(rows, cols)`.
    pub fn grid_size(&self) -> (u32, u32) {
        (self.0.rows, self.0.cols)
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
    phases: &'a [Name],
    pieces: &'a [Name],
    chance: &'a [Name],
    /// Argument names in scope (an action's args), `None` where args are not allowed.
    args: Option<&'a [(Name, IDomain)]>,
    max_players: u8,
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
    let Board::Grid(grid) = &spec.components.board;
    let rows = const_eval(&grid.rows).map_err(|e| e.context("board.grid.rows"))?;
    let cols = const_eval(&grid.cols).map_err(|e| e.context("board.grid.cols"))?;
    if rows < 1 || cols < 1 || rows.saturating_mul(cols) > MAX_CELLS {
        return err(format!(
            "grid must be non-empty with at most {MAX_CELLS} cells"
        ));
    }
    let mut dirs = Vec::new();
    let mut dir_names = Vec::new();
    for d in &grid.directions {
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

    // Pieces, dice.
    let mut pieces = Vec::new();
    for p in &spec.components.pieces {
        let n = intern(&p.id)?;
        if pieces.contains(&n) {
            return err(format!("duplicate piece `{}`", p.id));
        }
        pieces.push(n);
    }
    if pieces.len() > 254 {
        return err("at most 254 piece kinds");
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
    for f in &spec.state.fields {
        let n = intern(&f.name)?;
        if globals
            .iter()
            .chain(per_player.iter())
            .any(|(g, _)| *g == n)
        {
            return err(format!("duplicate state field `{}`", f.name));
        }
        let init =
            const_eval(&f.init).map_err(|e| e.context(&format!("state field `{}`", f.name)))?;
        match f.scope {
            Scope::Global => globals.push((n, init)),
            Scope::PerPlayer => per_player.push((n, init)),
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
    let base_ctx = Ctx {
        globals: &globals,
        per_player: &per_player,
        phases: &phase_names,
        pieces: &pieces,
        chance: &chance_names,
        args: None,
        max_players: spec.players.max,
    };

    // Actions.
    let mut actions: Vec<CAction> = Vec::new();
    for a in &spec.actions {
        let name = intern(&a.id)?;
        if a.id == CHANCE_ACTION || a.id == PASS_ACTION {
            return err(format!("action id `{}` is reserved", a.id));
        }
        if actions.iter().any(|x| x.name == name) {
            return err(format!("duplicate action `{}`", a.id));
        }
        if a.args.len() > MAX_ARGS {
            return err(format!("action `{}` has more than {MAX_ARGS} args", a.id));
        }
        let mut args: Vec<(Name, IDomain)> = Vec::new();
        for arg in &a.args {
            let n = intern(&arg.name)?;
            if args.iter().any(|(x, _)| *x == n) {
                return err(format!("action `{}`: duplicate arg `{}`", a.id, arg.name));
            }
            let dom = match &arg.domain {
                Domain::Cell => IDomain::Cell,
                Domain::Range { min, max } => {
                    IDomain::Range(expr(min, &base_ctx)?, expr(max, &base_ctx)?)
                }
            };
            args.push((n, dom));
        }
        let ctx = Ctx {
            args: Some(&args),
            ..base_ctx
        };
        let wrap = |e: SpecError| e.context(&format!("action `{}`", a.id));
        let pre = a
            .precondition
            .iter()
            .map(|c| cond(c, &ctx))
            .collect::<Result<_, _>>()
            .map_err(wrap)?;
        let effects = a
            .effects
            .iter()
            .map(|e| effect(e, &ctx))
            .collect::<Result<_, _>>()
            .map_err(wrap)?;
        actions.push(CAction {
            name,
            args,
            pre,
            effects,
        });
    }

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
                let target = var(&into.var, into.player.as_ref(), &base_ctx).map_err(wrap)?;
                faces
                    .iter()
                    .map(|f| {
                        let t = match &target {
                            IVar::Global(i) => IVar::Global(*i),
                            IVar::PerPlayer(i, p) => IVar::PerPlayer(*i, *p),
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
        pieces,
        globals,
        per_player,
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
        spec,
        params,
        hash,
    })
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
        IntExpr::Param(p) => err(format!("unresolved parameter `{}`", p.param)),
        _ => err("expected a constant expression"),
    }
}

fn player(p: &PlayerRef, ctx: &Ctx) -> Result<IPlayer, SpecError> {
    Ok(match p {
        PlayerRef::Named(NamedPlayer::Current) => IPlayer::Current,
        PlayerRef::Named(NamedPlayer::LastMover) => IPlayer::LastMover,
        PlayerRef::Named(NamedPlayer::Next) => IPlayer::Next,
        PlayerRef::Seat(s) => {
            if s.seat >= ctx.max_players {
                return err(format!("seat {} out of range", s.seat));
            }
            IPlayer::Seat(s.seat)
        }
    })
}

fn var(name: &str, p: Option<&PlayerRef>, ctx: &Ctx) -> Result<IVar, SpecError> {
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
                .position(|(n, _)| n.as_str() == a.arg)
                .ok_or_else(|| SpecError::new(format!("unknown argument `{}`", a.arg)))?;
            IExpr::Arg(i)
        }
        IntExpr::Var(v) => IExpr::Var(var(&v.var, v.player.as_ref(), ctx)?),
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
        Effect::Place(p) => IEffect::Place {
            cell: expr(&p.cell, ctx)?,
            piece: ctx
                .pieces
                .iter()
                .position(|n| n.as_str() == p.piece)
                .ok_or_else(|| SpecError::new(format!("unknown piece `{}`", p.piece)))?
                as u8,
            owner: player(&p.owner, ctx)?,
        },
        Effect::ClearCell(c) => IEffect::ClearCell(expr(c, ctx)?),
        Effect::SetVar(a) => {
            IEffect::SetVar(var(&a.var, a.player.as_ref(), ctx)?, expr(&a.value, ctx)?)
        }
        Effect::AddVar(a) => {
            IEffect::AddVar(var(&a.var, a.player.as_ref(), ctx)?, expr(&a.value, ctx)?)
        }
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
    })
}
