//! Game state and the rule interpreter.

use std::collections::BTreeMap;

use rand_chacha::ChaCha8Rng;
use rand_core::{Rng, SeedableRng};
use serde::{Deserialize, Serialize, Serializer};

use crate::error::RuleError;
use crate::game::*;
use crate::moves::{Args, MAX_ARGS, Move};
use crate::spec::{CmpOp, NoMoves, Special};

/// How a finished game ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Winner(u8),
    Draw,
}

/// A game position. Cloning copies the board and variables and bumps one reference count.
#[derive(Clone)]
pub struct State {
    pub(crate) game: Game,
    seed: u64,
    players: u8,
    /// 0 = empty, otherwise `(piece + 1) << 8 | owner`.
    board: Vec<u16>,
    filled: u32,
    /// Global fields, then per-player fields laid out `field * players + seat`.
    vars: Vec<i64>,
    current: u8,
    phase: u16,
    last_mover: Option<u8>,
    last_cell: Option<u32>,
    move_count: u32,
    pending_chance: Option<u16>,
    chance_draws: u64,
    outcome: Option<Outcome>,
}

fn eval_err(msg: &str) -> RuleError {
    RuleError::Eval(msg.to_string())
}

impl State {
    /// Starts a new game. `seed` drives every chance event of the game.
    pub fn new(game: &Game, seed: u64, players: u8) -> Result<State, RuleError> {
        let def = &game.0;
        if players < def.min_players || players > def.max_players {
            return Err(RuleError::BadPlayerCount {
                players,
                min: def.min_players,
                max: def.max_players,
            });
        }
        let mut vars: Vec<i64> = def.globals.iter().map(|(_, v)| *v).collect();
        for (_, init) in &def.per_player {
            vars.extend(std::iter::repeat_n(*init, players as usize));
        }
        let mut s = State {
            game: game.clone(),
            seed,
            players,
            board: vec![0; def.cells as usize],
            filled: 0,
            vars,
            current: 0,
            phase: 0,
            last_mover: None,
            last_cell: None,
            move_count: 0,
            pending_chance: None,
            chance_draws: 0,
            outcome: None,
        };
        s.check_end(false)?;
        Ok(s)
    }

    pub fn game(&self) -> &Game {
        &self.game
    }

    pub fn seed(&self) -> u64 {
        self.seed
    }

    pub fn players(&self) -> u8 {
        self.players
    }

    /// Seat to move; `None` when the game is over.
    pub fn current_player(&self) -> Option<u8> {
        if self.outcome.is_some() {
            None
        } else {
            Some(self.current)
        }
    }

    pub fn is_terminal(&self) -> bool {
        self.outcome.is_some()
    }

    pub fn outcome(&self) -> Option<Outcome> {
        self.outcome
    }

    /// True while a chance event waits to be resolved.
    pub fn is_chance_node(&self) -> bool {
        self.pending_chance.is_some()
    }

    pub fn move_count(&self) -> u32 {
        self.move_count
    }

    pub fn last_cell(&self) -> Option<u32> {
        self.last_cell
    }

    /// Owner of the piece on `cell`, if any.
    pub fn cell_owner(&self, cell: u32) -> Option<u8> {
        match self.board.get(cell as usize) {
            Some(&v) if v != 0 => Some((v & 0xff) as u8),
            _ => None,
        }
    }

    /// Piece id on `cell`, if any.
    pub fn cell_piece(&self, cell: u32) -> Option<&'static str> {
        match self.board.get(cell as usize) {
            Some(&v) if v != 0 => Some(self.game.0.pieces[((v >> 8) - 1) as usize].as_str()),
            _ => None,
        }
    }

    /// Integer return per seat: scoring.win / loss / draw once terminal, zeros before.
    pub fn returns(&self) -> Vec<i64> {
        let sc = self.game.0.scoring;
        match self.outcome {
            None => vec![0; self.players as usize],
            Some(Outcome::Draw) => vec![sc.draw; self.players as usize],
            Some(Outcome::Winner(w)) => (0..self.players)
                .map(|p| if p == w { sc.win } else { sc.loss })
                .collect(),
        }
    }

    // -----------------------------------------------------------------------------------------
    // Legal moves
    // -----------------------------------------------------------------------------------------

    /// All legal moves. At a chance node these are the chance outcomes (see [`Self::chance_outcomes`]).
    pub fn legal_moves(&self) -> Vec<Move> {
        let mut out = Vec::new();
        if self.outcome.is_some() {
            return out;
        }
        if let Some(ev) = self.pending_chance {
            return self
                .chance_outcomes_for(ev)
                .into_iter()
                .map(|(m, _)| m)
                .collect();
        }
        self.enumerate_player_moves(&mut |m| {
            out.push(m);
            true
        });
        if out.is_empty() && self.game.0.no_moves == NoMoves::Pass {
            out.push(Move {
                action: self.game.0.pass_action,
                args: Args::empty(),
            });
        }
        out
    }

    /// Chance outcomes with their integer weights (empty unless at a chance node).
    pub fn chance_outcomes(&self) -> Vec<(Move, u32)> {
        match (self.outcome, self.pending_chance) {
            (None, Some(ev)) => self.chance_outcomes_for(ev),
            _ => Vec::new(),
        }
    }

    fn chance_outcomes_for(&self, ev: u16) -> Vec<(Move, u32)> {
        let def = &self.game.0;
        def.chance[ev as usize]
            .outcomes
            .iter()
            .enumerate()
            .filter(|(_, (w, _))| *w > 0)
            .map(|(i, (w, _))| {
                let mut args = Args::empty();
                args.push(def.chance_arg, i as i64).expect("one arg");
                (
                    Move {
                        action: def.chance_action,
                        args,
                    },
                    *w,
                )
            })
            .collect()
    }

    /// The chance outcome dictated by the game seed (deterministic; does not change `self`).
    pub fn sample_chance(&self) -> Option<Move> {
        let ev = self.pending_chance?;
        if self.outcome.is_some() {
            return None;
        }
        let c = &self.game.0.chance[ev as usize];
        let mut rng = ChaCha8Rng::seed_from_u64(self.seed);
        rng.set_word_pos(self.chance_draws as u128 * 2);
        let x = rng.next_u64();
        let mut pick = ((x as u128 * c.total as u128) >> 64) as u64;
        for (m, w) in self.chance_outcomes_for(ev) {
            if pick < w as u64 {
                return Some(m);
            }
            pick -= w as u64;
        }
        unreachable!("pick < total weight")
    }

    /// Calls `f` for each legal player move; stops early when `f` returns false.
    fn enumerate_player_moves(&self, f: &mut dyn FnMut(Move) -> bool) {
        let def = &self.game.0;
        for &ai in &def.phases[self.phase as usize].actions {
            let a = &def.actions[ai];
            let mut vals = [0i64; MAX_ARGS];
            if !self.enum_args(a, 0, &mut vals, f) {
                return;
            }
        }
    }

    fn enum_args(
        &self,
        a: &CAction,
        i: usize,
        vals: &mut [i64; MAX_ARGS],
        f: &mut dyn FnMut(Move) -> bool,
    ) -> bool {
        if i == a.args.len() {
            if self.check_pre(a, &vals[..i]).unwrap_or(false) {
                let mut args = Args::empty();
                for (k, (n, _)) in a.args.iter().enumerate() {
                    args.push(*n, vals[k]).expect("validated arg count");
                }
                return f(Move {
                    action: a.name,
                    args,
                });
            }
            return true;
        }
        let (lo, hi) = match &a.args[i].1 {
            IDomain::Cell => (0, self.game.0.cells as i64 - 1),
            IDomain::Range(lo, hi) => {
                match (self.eval(lo, &vals[..i]), self.eval(hi, &vals[..i])) {
                    (Ok(l), Ok(h)) => (l, h),
                    _ => return true,
                }
            }
        };
        let mut v = lo;
        while v <= hi {
            vals[i] = v;
            if !self.enum_args(a, i + 1, vals, f) {
                return false;
            }
            v += 1;
        }
        true
    }

    fn has_player_move(&self) -> bool {
        let mut found = false;
        self.enumerate_player_moves(&mut |_| {
            found = true;
            false
        });
        found
    }

    fn check_pre(&self, a: &CAction, args: &[i64]) -> Result<bool, RuleError> {
        for c in &a.pre {
            if !self.cond(c, args)? {
                return Ok(false);
            }
        }
        Ok(true)
    }

    // -----------------------------------------------------------------------------------------
    // Apply
    // -----------------------------------------------------------------------------------------

    /// Applies a move, returning the next state. `self` is unchanged.
    pub fn apply(&self, mv: &Move) -> Result<State, RuleError> {
        let mut next = self.clone();
        next.apply_in_place(mv)?;
        Ok(next)
    }

    /// Applies a move to `self`. On error `self` may be partially modified only if the error
    /// came from effect evaluation (a spec bug); validation errors leave it untouched.
    pub fn apply_in_place(&mut self, mv: &Move) -> Result<(), RuleError> {
        if self.outcome.is_some() {
            return Err(RuleError::GameOver);
        }
        let game = self.game.clone();
        let def = &game.0;
        if let Some(ev) = self.pending_chance {
            if mv.action != def.chance_action {
                return Err(RuleError::UnknownAction(mv.action.to_string()));
            }
            let c = &def.chance[ev as usize];
            let idx = match (mv.args.len(), mv.args.get(def.chance_arg)) {
                (1, Some(i))
                    if i >= 0
                        && (i as usize) < c.outcomes.len()
                        && c.outcomes[i as usize].0 > 0 =>
                {
                    i as usize
                }
                _ => {
                    return Err(RuleError::BadArgs {
                        action: mv.action.to_string(),
                        reason: "expected {\"outcome\": <index of an outcome with weight > 0>}"
                            .into(),
                    });
                }
            };
            self.pending_chance = None;
            self.chance_draws += 1;
            self.run_effects(&c.outcomes[idx].1, &[])?;
            self.run_effects(&c.then, &[])?;
            return self.check_end(true);
        }

        if mv.action == def.pass_action && def.no_moves == NoMoves::Pass {
            if !mv.args.is_empty() || self.has_player_move() {
                return Err(RuleError::Illegal(
                    "pass is only allowed without other moves".into(),
                ));
            }
            self.last_mover = Some(self.current);
            self.move_count += 1;
            self.end_turn();
            return self.check_end(true);
        }

        let phase = &def.phases[self.phase as usize];
        let a = phase
            .actions
            .iter()
            .map(|&i| &def.actions[i])
            .find(|a| a.name == mv.action)
            .ok_or_else(|| RuleError::UnknownAction(mv.action.to_string()))?;
        let bad = |reason: String| RuleError::BadArgs {
            action: a.name.to_string(),
            reason,
        };
        if mv.args.len() != a.args.len() {
            return Err(bad(format!("expected {} argument(s)", a.args.len())));
        }
        let mut vals = [0i64; MAX_ARGS];
        for (k, (n, dom)) in a.args.iter().enumerate() {
            let v = mv
                .args
                .get(*n)
                .ok_or_else(|| bad(format!("missing `{n}`")))?;
            let ok = match dom {
                IDomain::Cell => v >= 0 && v < def.cells as i64,
                IDomain::Range(lo, hi) => {
                    self.eval(lo, &vals[..k])? <= v && v <= self.eval(hi, &vals[..k])?
                }
            };
            if !ok {
                return Err(bad(format!("`{n}` = {v} is out of range")));
            }
            vals[k] = v;
        }
        let args = &vals[..a.args.len()];
        if !self.check_pre(a, args)? {
            return Err(RuleError::Illegal(format!(
                "precondition of `{}` failed for {mv}",
                a.name
            )));
        }
        self.last_mover = Some(self.current);
        self.move_count += 1;
        self.run_effects(&a.effects, args)?;
        self.check_end(true)
    }

    fn end_turn(&mut self) {
        self.current = (self.current + 1) % self.players;
        self.phase = 0;
    }

    /// Applies termination rules (only after a move) and the no-moves rule.
    fn check_end(&mut self, after_move: bool) -> Result<(), RuleError> {
        if self.outcome.is_none() && self.pending_chance.is_none() {
            let game = self.game.clone();
            let rules: &[_] = if after_move { &game.0.rules } else { &[] };
            for (c, o) in rules {
                if self.cond(c, &[])? {
                    self.finish(*o)?;
                    break;
                }
            }
            if self.outcome.is_none() && game.0.no_moves == NoMoves::Draw && !self.has_player_move()
            {
                self.outcome = Some(Outcome::Draw);
            }
        }
        if self.outcome.is_some() {
            // Canonical terminal state: nothing pending, seat/phase reset.
            self.pending_chance = None;
            self.current = 0;
            self.phase = 0;
        }
        Ok(())
    }

    fn finish(&mut self, o: IOutcome) -> Result<(), RuleError> {
        self.outcome = Some(match o {
            IOutcome::Draw => Outcome::Draw,
            IOutcome::Winner(p) => Outcome::Winner(self.seat(p)?),
        });
        Ok(())
    }

    fn run_effects(&mut self, effects: &[IEffect], args: &[i64]) -> Result<(), RuleError> {
        for e in effects {
            if self.outcome.is_some() {
                break;
            }
            match e {
                IEffect::Place { cell, piece, owner } => {
                    let c = self.cell_index(self.eval(cell, args)?)?;
                    if self.board[c] != 0 {
                        return Err(eval_err("place on an occupied cell"));
                    }
                    let o = self.seat(*owner)?;
                    self.board[c] = ((*piece as u16 + 1) << 8) | o as u16;
                    self.filled += 1;
                    self.last_cell = Some(c as u32);
                }
                IEffect::ClearCell(cell) => {
                    let c = self.cell_index(self.eval(cell, args)?)?;
                    if self.board[c] != 0 {
                        self.board[c] = 0;
                        self.filled -= 1;
                    }
                }
                IEffect::SetVar(v, e) => {
                    let val = self.eval(e, args)?;
                    let i = self.var_index(v)?;
                    self.vars[i] = val;
                }
                IEffect::AddVar(v, e) => {
                    let val = self.eval(e, args)?;
                    let i = self.var_index(v)?;
                    self.vars[i] = self.vars[i]
                        .checked_add(val)
                        .ok_or_else(|| eval_err("integer overflow"))?;
                }
                IEffect::Chance(ev) => {
                    if self.pending_chance.is_some() {
                        return Err(eval_err("two chance events pending at once"));
                    }
                    self.pending_chance = Some(*ev);
                }
                IEffect::SetPhase(p) => self.phase = *p,
                IEffect::EndTurn => self.end_turn(),
                IEffect::EndGame(o) => self.finish(*o)?,
            }
        }
        Ok(())
    }

    // -----------------------------------------------------------------------------------------
    // Evaluation
    // -----------------------------------------------------------------------------------------

    fn cell_index(&self, v: i64) -> Result<usize, RuleError> {
        if v >= 0 && v < self.game.0.cells as i64 {
            Ok(v as usize)
        } else {
            Err(eval_err("cell index out of range"))
        }
    }

    fn seat(&self, p: IPlayer) -> Result<u8, RuleError> {
        match p {
            IPlayer::Current => Ok(self.current),
            IPlayer::Next => Ok((self.current + 1) % self.players),
            IPlayer::LastMover => self.last_mover.ok_or_else(|| eval_err("no last mover yet")),
            IPlayer::Seat(s) if s < self.players => Ok(s),
            IPlayer::Seat(_) => Err(eval_err("seat not in this game")),
        }
    }

    fn var_index(&self, v: &IVar) -> Result<usize, RuleError> {
        Ok(match v {
            IVar::Global(i) => *i,
            IVar::PerPlayer(f, p) => {
                self.game.0.globals.len() + f * self.players as usize + self.seat(*p)? as usize
            }
        })
    }

    fn eval(&self, e: &IExpr, args: &[i64]) -> Result<i64, RuleError> {
        let ov = || eval_err("integer overflow");
        Ok(match e {
            IExpr::Lit(v) => *v,
            IExpr::Arg(i) => args[*i],
            IExpr::Var(v) => self.vars[self.var_index(v)?],
            IExpr::Special(s) => match s {
                Special::LastCell => self.last_cell.map_or(-1, |c| c as i64),
                Special::MoveCount => self.move_count as i64,
                Special::Players => self.players as i64,
                Special::CurrentPlayer => self.current as i64,
                Special::LastMover => self.last_mover.map_or(-1, |p| p as i64),
                Special::CellCount => self.game.0.cells as i64,
            },
            IExpr::Add(v) => {
                let mut acc = 0i64;
                for x in v {
                    acc = acc.checked_add(self.eval(x, args)?).ok_or_else(ov)?;
                }
                acc
            }
            IExpr::Mul(v) => {
                let mut acc = 1i64;
                for x in v {
                    acc = acc.checked_mul(self.eval(x, args)?).ok_or_else(ov)?;
                }
                acc
            }
            IExpr::Sub(b) => self
                .eval(&b.0, args)?
                .checked_sub(self.eval(&b.1, args)?)
                .ok_or_else(ov)?,
        })
    }

    fn owner_at(&self, cell: u32) -> Option<u8> {
        let v = self.board[cell as usize];
        if v == 0 { None } else { Some((v & 0xff) as u8) }
    }

    fn cond(&self, c: &ICond, args: &[i64]) -> Result<bool, RuleError> {
        Ok(match c {
            ICond::All(v) => {
                for x in v {
                    if !self.cond(x, args)? {
                        return Ok(false);
                    }
                }
                true
            }
            ICond::Any(v) => {
                for x in v {
                    if self.cond(x, args)? {
                        return Ok(true);
                    }
                }
                false
            }
            ICond::Not(x) => !self.cond(x, args)?,
            ICond::Compare(l, op, r) => {
                let (l, r) = (self.eval(l, args)?, self.eval(r, args)?);
                match op {
                    CmpOp::Eq => l == r,
                    CmpOp::Ne => l != r,
                    CmpOp::Lt => l < r,
                    CmpOp::Le => l <= r,
                    CmpOp::Gt => l > r,
                    CmpOp::Ge => l >= r,
                }
            }
            ICond::CellEmpty(e) => {
                let v = self.eval(e, args)?;
                v >= 0 && v < self.game.0.cells as i64 && self.board[v as usize] == 0
            }
            ICond::CellOwner(e, p) => {
                let v = self.eval(e, args)?;
                v >= 0
                    && v < self.game.0.cells as i64
                    && self.owner_at(v as u32) == Some(self.seat(*p)?)
            }
            ICond::BoardFull => self.filled == self.game.0.cells,
            ICond::Line {
                cell,
                length,
                owner,
                exact,
            } => {
                let c = self.eval(cell, args)?;
                if c < 0 || c >= self.game.0.cells as i64 {
                    return Ok(false);
                }
                let c = c as u32;
                let k = self.eval(length, args)?;
                let p = match owner {
                    IPlayer::LastMover if self.last_mover.is_none() => return Ok(false),
                    _ => self.seat(*owner)?,
                };
                if self.owner_at(c) != Some(p) {
                    return Ok(false);
                }
                for (fwd, back) in &self.game.0.dirs {
                    let mut run = 1i64;
                    for links in [fwd, back] {
                        let mut x = links[c as usize];
                        while x != NO_CELL && self.owner_at(x) == Some(p) {
                            run += 1;
                            x = links[x as usize];
                        }
                    }
                    if (*exact && run == k) || (!*exact && run >= k) {
                        return Ok(true);
                    }
                }
                false
            }
            ICond::InPhase(p) => self.phase == *p,
        })
    }

    // -----------------------------------------------------------------------------------------
    // Serialization
    // -----------------------------------------------------------------------------------------

    /// Plain-data view of the state (the stable JSON shape).
    pub fn snapshot(&self) -> StateSnapshot {
        let def = &self.game.0;
        let cells = (0..def.cells)
            .map(|c| {
                self.owner_at(c).map(|owner| CellView {
                    piece: self.cell_piece(c).expect("occupied").to_string(),
                    owner,
                })
            })
            .collect();
        let global = def
            .globals
            .iter()
            .enumerate()
            .map(|(i, (n, _))| (n.to_string(), self.vars[i]))
            .collect();
        let g = def.globals.len();
        let p = self.players as usize;
        let per_player = def
            .per_player
            .iter()
            .enumerate()
            .map(|(f, (n, _))| {
                (
                    n.to_string(),
                    self.vars[g + f * p..g + (f + 1) * p].to_vec(),
                )
            })
            .collect();
        StateSnapshot {
            game: def.spec.id.clone(),
            spec_hash: def.hash.clone(),
            seed: self.seed,
            players: self.players,
            current_player: self.current_player(),
            phase: def.phases[self.phase as usize].name.to_string(),
            chance: self
                .pending_chance
                .map(|c| def.chance[c as usize].name.to_string()),
            board: BoardView {
                rows: def.rows,
                cols: def.cols,
                cells,
            },
            vars: VarsView { global, per_player },
            move_count: self.move_count,
            last_cell: self.last_cell,
            last_mover: self.last_mover,
            chance_draws: self.chance_draws,
            terminal: self.is_terminal(),
            winner: match self.outcome {
                Some(Outcome::Winner(w)) => Some(w),
                _ => None,
            },
            returns: self.outcome.map(|_| self.returns()),
        }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.snapshot()).expect("state serialization cannot fail")
    }

    /// Rebuilds a state of `game` from a snapshot, validating it.
    pub fn restore(game: &Game, s: &StateSnapshot) -> Result<State, RuleError> {
        let def = &game.0;
        let bad = |m: &str| RuleError::BadState(m.to_string());
        if s.spec_hash != def.hash {
            return Err(bad("spec_hash differs"));
        }
        let mut st = State::new(game, s.seed, s.players)?;
        if s.board.cells.len() != def.cells as usize {
            return Err(bad("wrong number of cells"));
        }
        for (i, c) in s.board.cells.iter().enumerate() {
            if let Some(c) = c {
                let piece = def
                    .pieces
                    .iter()
                    .position(|n| n.as_str() == c.piece)
                    .ok_or_else(|| bad("unknown piece"))?;
                if c.owner >= s.players {
                    return Err(bad("cell owner out of range"));
                }
                st.board[i] = ((piece as u16 + 1) << 8) | c.owner as u16;
                st.filled += 1;
            }
        }
        for (i, (n, _)) in def.globals.iter().enumerate() {
            st.vars[i] = *s
                .vars
                .global
                .get(n.as_str())
                .ok_or_else(|| bad("missing global var"))?;
        }
        let g = def.globals.len();
        let p = s.players as usize;
        for (f, (n, _)) in def.per_player.iter().enumerate() {
            let vals = s
                .vars
                .per_player
                .get(n.as_str())
                .filter(|v| v.len() == p)
                .ok_or_else(|| bad("missing per-player var"))?;
            st.vars[g + f * p..g + (f + 1) * p].copy_from_slice(vals);
        }
        if s.vars.global.len() != def.globals.len()
            || s.vars.per_player.len() != def.per_player.len()
        {
            return Err(bad("unknown variables"));
        }
        st.phase = def
            .phases
            .iter()
            .position(|ph| ph.name.as_str() == s.phase)
            .ok_or_else(|| bad("unknown phase"))? as u16;
        st.pending_chance = match &s.chance {
            None => None,
            Some(c) => Some(
                def.chance
                    .iter()
                    .position(|x| x.name.as_str() == c)
                    .ok_or_else(|| bad("unknown chance event"))? as u16,
            ),
        };
        if s.last_cell.is_some_and(|c| c >= def.cells)
            || s.last_mover.is_some_and(|m| m >= s.players)
        {
            return Err(bad("last_cell/last_mover out of range"));
        }
        st.last_cell = s.last_cell;
        st.last_mover = s.last_mover;
        st.move_count = s.move_count;
        st.chance_draws = s.chance_draws;
        st.outcome = None;
        if s.terminal {
            st.outcome = Some(match s.winner {
                Some(w) if w < s.players => Outcome::Winner(w),
                Some(_) => return Err(bad("winner out of range")),
                None => Outcome::Draw,
            });
            st.current = 0;
            st.phase = 0;
            st.pending_chance = None;
        } else {
            st.current = s
                .current_player
                .filter(|c| *c < s.players)
                .ok_or_else(|| bad("bad current_player"))?;
        }
        Ok(st)
    }

    /// Parses a state JSON produced by [`Self::to_json`] for this game.
    pub fn from_json(game: &Game, json: &str) -> Result<State, RuleError> {
        let snap: StateSnapshot =
            serde_json::from_str(json).map_err(|e| RuleError::BadState(e.to_string()))?;
        State::restore(game, &snap)
    }
}

impl PartialEq for State {
    fn eq(&self, o: &Self) -> bool {
        self.game.0.hash == o.game.0.hash
            && self.seed == o.seed
            && self.players == o.players
            && self.board == o.board
            && self.vars == o.vars
            && self.current == o.current
            && self.phase == o.phase
            && self.last_mover == o.last_mover
            && self.last_cell == o.last_cell
            && self.move_count == o.move_count
            && self.pending_chance == o.pending_chance
            && self.chance_draws == o.chance_draws
            && self.outcome == o.outcome
    }
}
impl Eq for State {}

impl std::fmt::Debug for State {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.to_json())
    }
}

impl Serialize for State {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        self.snapshot().serialize(s)
    }
}

/// Stable JSON shape of a state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StateSnapshot {
    pub game: String,
    pub spec_hash: String,
    pub seed: u64,
    pub players: u8,
    /// Seat to move; `null` when terminal.
    pub current_player: Option<u8>,
    pub phase: String,
    /// Id of the pending chance event, if any.
    pub chance: Option<String>,
    pub board: BoardView,
    pub vars: VarsView,
    pub move_count: u32,
    pub last_cell: Option<u32>,
    pub last_mover: Option<u8>,
    pub chance_draws: u64,
    pub terminal: bool,
    pub winner: Option<u8>,
    /// Per-seat returns; `null` until terminal.
    pub returns: Option<Vec<i64>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardView {
    pub rows: u32,
    pub cols: u32,
    /// Row-major cells (`index = row * cols + col`); `null` = empty.
    pub cells: Vec<Option<CellView>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CellView {
    pub piece: String,
    pub owner: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VarsView {
    pub global: BTreeMap<String, i64>,
    pub per_player: BTreeMap<String, Vec<i64>>,
}
