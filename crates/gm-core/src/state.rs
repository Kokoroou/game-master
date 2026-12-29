//! Game state and the rule interpreter.

use std::collections::BTreeMap;

use rand_chacha::ChaCha8Rng;
use rand_core::{Rng, SeedableRng};
use serde::{Deserialize, Serialize, Serializer};

use crate::error::RuleError;
use crate::game::*;
use crate::moves::{Args, MAX_ARGS, Move};
use crate::spec::{CmpOp, Landing, MAX_LOOP_ITERATIONS, NoMoves, Special};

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
    /// Global fields, then per-player fields laid out `field * players + seat`, then the
    /// elements of every array field.
    vars: Vec<i64>,
    /// Track piece progress (`-1` = reserve), laid out by kind, then seat, then index.
    tokens: Vec<i32>,
    /// Number of track pieces on each cell (empty when the game has no track pieces).
    occ: Vec<u8>,
    current: u8,
    phase: u16,
    last_mover: Option<u8>,
    last_cell: Option<u32>,
    move_count: u32,
    pending_chance: Option<u16>,
    chance_draws: u64,
    outcome: Option<Outcome>,
    /// Seat of the running `for_each_player` loop (always `None` between moves).
    each: Option<u8>,
    /// Keys of the positions since the start or the last `clear_history`, oldest first
    /// (empty unless the game uses `repetition`).
    history: Vec<u64>,
    /// Intermediate positions collected while [`State::apply_traced`] runs (`None` otherwise).
    /// Boxed so that states cloned by the bots stay one pointer larger, not three.
    #[allow(clippy::box_collection)]
    frames: Option<Box<Vec<State>>>,
}

/// Most positions [`State::apply_traced`] keeps; a longer move stops being recorded.
pub const MAX_TRACE_FRAMES: usize = 512;

fn eval_err(msg: &str) -> RuleError {
    RuleError::Eval(msg.to_string())
}

impl State {
    /// Starts a new game. `seed` drives every chance event of the game.
    pub fn new(game: &Game, seed: u64, players: u8) -> Result<State, RuleError> {
        let mut s = State::blank(game, seed, players)?;
        let def = &game.0;
        for &(c, v) in &def.setup {
            s.board[c as usize] = v;
            s.filled += 1;
        }
        if def.track_history {
            s.history.push(s.position_key());
        }
        s.check_end(false)?;
        Ok(s)
    }

    /// The state before the initial pieces are placed and the end rules are applied: what
    /// [`Self::restore`] overwrites with a snapshot.
    fn blank(game: &Game, seed: u64, players: u8) -> Result<State, RuleError> {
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
        for a in &def.arrays {
            vars.extend_from_slice(&a.init);
        }
        let n_tokens: usize = def
            .tokens
            .iter()
            .map(|t| t.per_player as usize * players as usize)
            .sum();
        Ok(State {
            game: game.clone(),
            seed,
            players,
            board: vec![0; def.cells as usize],
            filled: 0,
            vars,
            tokens: vec![-1; n_tokens],
            occ: if n_tokens > 0 {
                vec![0; def.cells as usize]
            } else {
                Vec::new()
            },
            current: 0,
            phase: 0,
            last_mover: None,
            last_cell: None,
            move_count: 0,
            pending_chance: None,
            chance_draws: 0,
            outcome: None,
            each: None,
            history: Vec::new(),
            frames: None,
        })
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

    /// Index of the pending chance event (in `spec.chance`), if any.
    pub(crate) fn pending_chance_event(&self) -> Option<u16> {
        self.pending_chance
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

    /// Progress of a track piece (`-1` = in reserve); `None` if there is no such piece.
    pub fn piece_progress(&self, kind: &str, owner: u8, index: u32) -> Option<i32> {
        let def = &self.game.0;
        let k = def.tokens.iter().position(|t| t.name.as_str() == kind)?;
        if owner >= self.players || index >= def.tokens[k].per_player {
            return None;
        }
        Some(self.tokens[self.slot(k, owner, index as usize)])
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
        let mut scratch = None;
        for &ai in &def.phases[self.phase as usize].actions {
            let a = &def.actions[ai];
            let mut vals = [0i64; MAX_ARGS];
            if !self.enum_args(a, 0, &mut vals, &mut scratch, f) {
                return;
            }
        }
    }

    /// Enumerates arguments `i..` of `a`, the first `i` being chosen in `vals`. `scratch` is a
    /// reusable copy of the state for trying moves out.
    fn enum_args(
        &self,
        a: &CAction,
        i: usize,
        vals: &mut [i64; MAX_ARGS],
        scratch: &mut Option<Box<State>>,
        f: &mut dyn FnMut(Move) -> bool,
    ) -> bool {
        // The preconditions that became decidable with the last chosen argument.
        let ok = a
            .pre
            .iter()
            .zip(&a.pre_level)
            .all(|(c, &level)| level != i || self.cond(c, &vals[..i]).unwrap_or(false));
        if !ok {
            return true;
        }
        if i == a.args.len() {
            if a.post.is_empty() || self.post_holds_after(a, &vals[..i], scratch) {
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
            IDomain::Reach(from) => {
                for c in self.reach(self.eval(from, &vals[..i]).unwrap_or(-1)) {
                    vals[i] = c as i64;
                    if !self.enum_args(a, i + 1, vals, scratch, f) {
                        return false;
                    }
                }
                return true;
            }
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
            if !self.enum_args(a, i + 1, vals, scratch, f) {
                return false;
            }
            v += 1;
        }
        true
    }

    /// Tries `a` on a copy of the state and checks its postconditions there. An evaluation
    /// error makes the move illegal, as in preconditions.
    #[inline(never)]
    fn post_holds_after(
        &self,
        a: &CAction,
        args: &[i64],
        scratch: &mut Option<Box<State>>,
    ) -> bool {
        let next = match scratch {
            Some(s) => {
                s.reset_to(self);
                s
            }
            None => scratch.insert(Box::new(self.clone_without_history())),
        };
        next.perform(&a.trial, args)
            .and_then(|()| next.post_holds(a, args))
            .unwrap_or(false)
    }

    /// A copy with an empty position history (postconditions cannot read it).
    fn clone_without_history(&self) -> State {
        State {
            game: self.game.clone(),
            board: self.board.clone(),
            vars: self.vars.clone(),
            tokens: self.tokens.clone(),
            occ: self.occ.clone(),
            history: Vec::new(),
            frames: None,
            ..*self
        }
    }

    /// Makes this scratch copy (of the same game) equal to `s` again, history aside.
    fn reset_to(&mut self, s: &State) {
        self.board.copy_from_slice(&s.board);
        self.vars.copy_from_slice(&s.vars);
        self.tokens.copy_from_slice(&s.tokens);
        self.occ.copy_from_slice(&s.occ);
        self.filled = s.filled;
        self.current = s.current;
        self.phase = s.phase;
        self.last_mover = s.last_mover;
        self.last_cell = s.last_cell;
        self.move_count = s.move_count;
        self.pending_chance = s.pending_chance;
        self.chance_draws = s.chance_draws;
        self.outcome = s.outcome;
        self.each = s.each;
    }

    /// Cells the placed piece on `from` can land on by its movement patterns, ascending.
    #[inline(never)]
    fn reach(&self, from: i64) -> Vec<u32> {
        let mut out = Vec::new();
        let Some(&v) = usize::try_from(from).ok().and_then(|c| self.board.get(c)) else {
            return out;
        };
        if v == 0 {
            return out;
        }
        let from = from as u32;
        let owner = (v & 0xff) as u8;
        for p in &self.game.0.moves[(v >> 8) as usize - 1] {
            if p.seat.is_some_and(|s| s != owner) || !self.tagged(p.limits.from_tag, from) {
                continue;
            }
            let lands = |c: u32| {
                let t = self.board[c as usize];
                let ok = match p.landing {
                    Landing::Any => t == 0 || (t & 0xff) as u8 != owner,
                    Landing::Empty => t == 0,
                    Landing::Capture => {
                        t != 0
                            && (t & 0xff) as u8 != owner
                            && p.limits.target.is_none_or(|k| (t >> 8) - 1 == k as u16)
                    }
                };
                ok && self.tagged(p.limits.to_tag, c)
            };
            match &p.shape {
                CShape::Slide { dirs, max, screens } => {
                    // A walk longer than the board goes around in circles (graph boards).
                    let max = (*max).min(self.game.0.cells);
                    for &d in dirs {
                        let (mut c, mut dist, mut passed) = (self.step(from, d), 1, 0);
                        while c != NO_CELL && dist <= max {
                            if passed == *screens && lands(c) {
                                out.push(c);
                            }
                            if self.board[c as usize] != 0 {
                                passed += 1;
                                if passed > *screens {
                                    break;
                                }
                            }
                            c = self.step(c, d);
                            dist += 1;
                        }
                    }
                }
                CShape::Leap { paths, clear } => {
                    for path in paths {
                        if let Some(c) = self.walk(from, path, *clear)
                            && lands(c)
                        {
                            out.push(c);
                        }
                    }
                }
            }
        }
        out.sort_unstable();
        out.dedup();
        out
    }

    /// Follows `path` link by link; `None` past the edge or, with `clear`, when a cell strictly
    /// between the ends is occupied.
    fn walk(&self, from: u32, path: &[usize], clear: bool) -> Option<u32> {
        let mut c = from;
        for (i, &d) in path.iter().enumerate() {
            if clear && i > 0 && self.board[c as usize] != 0 {
                return None;
            }
            c = self.step(c, d);
            if c == NO_CELL {
                return None;
            }
        }
        Some(c)
    }

    fn tagged(&self, tag: Option<usize>, cell: u32) -> bool {
        tag.is_none_or(|t| self.game.0.tags[t].1[cell as usize])
    }

    /// Some piece of `seat` could capture on `cell` by its movement patterns, whoever (if
    /// anyone) stands there. Looks outward from `cell`, so the cost does not grow with the
    /// number of pieces.
    // Kept out of line: inlining it into `cond` slows down games that never use it.
    #[inline(never)]
    fn attacked(&self, cell: u32, seat: u8) -> bool {
        let Some(table) = self.game.0.attacks.get(seat as usize) else {
            return false;
        };
        let there = self.board[cell as usize];
        let fits = |l: &CLimits, src: u32| {
            self.tagged(l.from_tag, src)
                && self.tagged(l.to_tag, cell)
                && l.target
                    .is_none_or(|k| there != 0 && (there >> 8) - 1 == k as u16)
        };
        for l in &table.leaps {
            if let Some(src) = self.walk(cell, &l.back, l.clear)
                && self.board[src as usize] == l.value
                && fits(&l.limits, src)
            {
                return true;
            }
        }
        for s in &table.slides {
            let (mut c, mut dist, mut passed) = (self.step(cell, s.back), 1, 0);
            while c != NO_CELL && dist <= self.game.0.cells {
                let v = self.board[c as usize];
                if v != 0 {
                    if (v & 0xff) as u8 == seat
                        && s.hits.iter().any(|h| {
                            h.value == v
                                && h.screens == passed
                                && dist <= h.max
                                && fits(&h.limits, c)
                        })
                    {
                        return true;
                    }
                    passed += 1;
                    if passed > s.screens {
                        break;
                    }
                }
                c = self.step(c, s.back);
                dist += 1;
            }
        }
        false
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

    /// Like [`Self::apply`], but also returns the positions passed through on the way: one for
    /// every effect that changed a cell, an array element or a track piece (e.g. each seed of a
    /// sowing move), at most [`MAX_TRACE_FRAMES`]. For presentation only: the frames are not
    /// positions of the game, and the returned state equals what `apply` returns.
    pub fn apply_traced(&self, mv: &Move) -> Result<(State, Vec<State>), RuleError> {
        let mut next = self.clone();
        next.frames = Some(Box::default());
        next.apply_in_place(mv)?;
        let frames = next.frames.take().map(|f| *f).unwrap_or_default();
        Ok((next, frames))
    }

    /// Records the current position if a trace is running.
    fn record(&mut self) {
        if let Some(mut frames) = self.frames.take() {
            if frames.len() < MAX_TRACE_FRAMES {
                frames.push(self.clone());
            }
            self.frames = Some(frames);
        }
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
                IDomain::Reach(from) => {
                    let to = self.reach(self.eval(from, &vals[..k])?);
                    u32::try_from(v).is_ok_and(|v| to.binary_search(&v).is_ok())
                }
                IDomain::Range(lo, hi) => {
                    self.eval(lo, &vals[..k])? <= v && v <= self.eval(hi, &vals[..k])?
                }
            };
            if !ok {
                return Err(bad(match dom {
                    IDomain::Reach(_) => format!("the piece cannot move to `{n}` = {v}"),
                    _ => format!("`{n}` = {v} is out of range"),
                }));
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
        if a.post.is_empty() {
            self.perform(&a.effects, args)?;
        } else {
            let mut next = self.clone();
            next.perform(&a.effects, args)?;
            if !next.post_holds(a, args)? {
                return Err(RuleError::Illegal(format!(
                    "postcondition of `{}` failed for {mv}",
                    a.name
                )));
            }
            *self = next;
        }
        self.check_end(true)
    }

    /// Counts a player action and runs its effects.
    fn perform(&mut self, effects: &[IEffect], args: &[i64]) -> Result<(), RuleError> {
        self.last_mover = Some(self.current);
        self.move_count += 1;
        self.run_effects(effects, args)
    }

    /// The postconditions of `a` hold here, right after its effects.
    fn post_holds(&self, a: &CAction, args: &[i64]) -> Result<bool, RuleError> {
        for c in &a.post {
            if !self.cond(c, args)? {
                return Ok(false);
            }
        }
        Ok(true)
    }

    fn end_turn(&mut self) {
        self.current = (self.current + 1) % self.players;
        self.phase = 0;
    }

    /// Key of the current position: board, track pieces, seat to move, phase and the state
    /// fields marked `position` (other variables are not part of a position). FNV-1a over fixed-width little-endian values.
    fn position_key(&self) -> u64 {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        let mut feed = |bytes: &[u8]| {
            for b in bytes {
                h ^= *b as u64;
                h = h.wrapping_mul(0x0000_0100_0000_01b3);
            }
        };
        for v in &self.board {
            feed(&v.to_le_bytes());
        }
        for t in &self.tokens {
            feed(&t.to_le_bytes());
        }
        feed(&[self.current]);
        feed(&self.phase.to_le_bytes());
        let def = &self.game.0;
        for f in &def.position_fields {
            let (at, len) = match *f {
                PosField::Global(i) => (i, 1),
                PosField::PerPlayer(i) => (
                    def.globals.len() + i * self.players as usize,
                    self.players as usize,
                ),
                PosField::Array(a) => (
                    self.arrays_base() + def.arrays[a].offset,
                    def.arrays[a].init.len(),
                ),
            };
            for v in &self.vars[at..at + len] {
                feed(&v.to_le_bytes());
            }
        }
        h
    }

    /// Exact bytes of everything that decides how the game can go on from here, for solvers that
    /// merge equal positions: two states with the same identity (same game and player count) have
    /// the same legal moves and lead to states that again have the same identity. The seed and
    /// the chance draws are left out; `move_count` is included only on request (needed when the
    /// rules read it).
    pub fn identity(&self, with_move_count: bool) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.board.len() * 2 + self.vars.len() * 8 + 16);
        out.extend(self.board.iter().flat_map(|v| v.to_le_bytes()));
        out.extend(self.tokens.iter().flat_map(|v| v.to_le_bytes()));
        out.extend(self.vars.iter().flat_map(|v| v.to_le_bytes()));
        out.push(self.current);
        out.extend(self.phase.to_le_bytes());
        out.extend(self.pending_chance.map_or(0, |c| c + 1).to_le_bytes());
        out.push(match self.outcome {
            None => 0,
            Some(Outcome::Draw) => 1,
            Some(Outcome::Winner(w)) => w + 2,
        });
        out.push(self.last_mover.map_or(0, |p| p + 1));
        out.extend(self.last_cell.map_or(0, |c| c + 1).to_le_bytes());
        if with_move_count {
            out.extend(self.move_count.to_le_bytes());
        }
        out.extend(self.history.iter().flat_map(|k| k.to_le_bytes()));
        out
    }

    /// Applies termination rules (only after a move) and the no-moves rule.
    fn check_end(&mut self, after_move: bool) -> Result<(), RuleError> {
        if after_move
            && self.game.0.track_history
            && self.outcome.is_none()
            && self.pending_chance.is_none()
        {
            let key = self.position_key();
            self.history.push(key);
        }
        if self.outcome.is_none() && self.pending_chance.is_none() {
            let game = self.game.clone();
            let rules: &[_] = if after_move { &game.0.rules } else { &[] };
            for (c, o) in rules {
                if self.cond(c, &[])? {
                    self.finish(*o)?;
                    break;
                }
            }
            if self.outcome.is_none() && game.0.no_moves != NoMoves::Pass && !self.has_player_move()
            {
                self.outcome = Some(match game.0.no_moves {
                    NoMoves::Lose => Outcome::Winner((self.current + 1) % self.players),
                    _ => Outcome::Draw,
                });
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
                    self.board[c] = board_value(*piece, o);
                    self.filled += 1;
                    self.last_cell = Some(c as u32);
                    self.record();
                }
                IEffect::ClearCell(cell) => {
                    let c = self.cell_index(self.eval(cell, args)?)?;
                    if self.board[c] != 0 {
                        self.board[c] = 0;
                        self.filled -= 1;
                        self.record();
                    }
                }
                IEffect::SetVar(v, e) => {
                    let val = self.eval(e, args)?;
                    let i = self.var_index(v, args)?;
                    if self.vars[i] != val {
                        self.vars[i] = val;
                        if i >= self.arrays_base() {
                            self.record();
                        }
                    }
                }
                IEffect::AddVar(v, e) => {
                    let val = self.eval(e, args)?;
                    let i = self.var_index(v, args)?;
                    self.vars[i] = self.vars[i]
                        .checked_add(val)
                        .ok_or_else(|| eval_err("integer overflow"))?;
                    if val != 0 && i >= self.arrays_base() {
                        self.record();
                    }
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
                IEffect::MovePiece(p, to) => {
                    let (k, seat, slot) = self.piece(p, args)?;
                    let to = self.eval(to, args)?;
                    let last = self.path(k, seat).len() as i64 - 1;
                    if to < -1 || to > last {
                        return Err(eval_err("move_piece: progress outside the track"));
                    }
                    self.set_progress(k, seat, slot, to as i32);
                    self.record();
                }
                IEffect::Capture(cell, p) => {
                    let c = self.cell_index(self.eval(cell, args)?)?;
                    let keep = self.seat(*p)?;
                    if self.tokens_at(c) > 0 {
                        let game = self.game.clone();
                        let mut slot = 0;
                        for (k, t) in game.0.tokens.iter().enumerate() {
                            for seat in 0..self.players {
                                let path = &game.0.tracks[t.track][seat as usize];
                                for _ in 0..t.per_player {
                                    let pr = self.tokens[slot];
                                    if seat != keep && pr >= 0 && path[pr as usize] as usize == c {
                                        self.set_progress(k, seat, slot, -1);
                                        self.record();
                                    }
                                    slot += 1;
                                }
                            }
                        }
                    }
                }
                IEffect::If(c, then, otherwise) => {
                    let branch = if self.cond(c, args)? { then } else { otherwise };
                    self.run_effects(branch, args)?;
                }
                IEffect::ForEachPlayer(list) => {
                    for seat in 0..self.players {
                        self.each = Some(seat);
                        let r = self.run_effects(list, args);
                        self.each = None;
                        r?;
                    }
                }
                IEffect::Repeat(times, list) => {
                    let n = self.eval(times, args)?;
                    if n > MAX_LOOP_ITERATIONS {
                        return Err(eval_err("repeat: too many rounds"));
                    }
                    for _ in 0..n.max(0) {
                        if self.outcome.is_some() {
                            break;
                        }
                        self.run_effects(list, args)?;
                    }
                }
                IEffect::ForRange(var, from, to, list) => {
                    let (lo, hi) = (self.eval(from, args)?, self.eval(to, args)?);
                    if hi.saturating_sub(lo) >= MAX_LOOP_ITERATIONS {
                        return Err(eval_err("for_range: too many rounds"));
                    }
                    let mut v = lo;
                    while v <= hi && self.outcome.is_none() {
                        self.vars[*var] = v;
                        self.run_effects(list, args)?;
                        v += 1;
                    }
                }
                IEffect::While(c, max, list) => {
                    let mut round = 0;
                    while round < *max && self.outcome.is_none() && self.cond(c, args)? {
                        self.run_effects(list, args)?;
                        round += 1;
                    }
                }
                IEffect::MoveCell(from, to) => {
                    let f = self.cell_index(self.eval(from, args)?)?;
                    let t = self.cell_index(self.eval(to, args)?)?;
                    if self.board[f] == 0 {
                        return Err(eval_err("move_cell: no placed piece on `from`"));
                    }
                    if f == t || self.board[t] != 0 || self.tokens_at(t) > 0 {
                        return Err(eval_err("move_cell: `to` is not an empty cell"));
                    }
                    self.board[t] = self.board[f];
                    self.board[f] = 0;
                    self.last_cell = Some(t as u32);
                    self.record();
                }
                IEffect::SetOwner(cell, p) => {
                    let c = self.cell_index(self.eval(cell, args)?)?;
                    let o = self.seat(*p)?;
                    if self.board[c] == 0 {
                        return Err(eval_err("set_owner: no placed piece on the cell"));
                    }
                    self.board[c] = (self.board[c] & 0xff00) | o as u16;
                    self.record();
                }
                IEffect::ClearHistory => self.history.clear(),
            }
        }
        Ok(())
    }

    // -----------------------------------------------------------------------------------------
    // Evaluation
    // -----------------------------------------------------------------------------------------

    /// Slot of piece `index` of `seat` in kind `k`.
    fn slot(&self, k: usize, seat: u8, index: usize) -> usize {
        let def = &self.game.0;
        let base: usize = def.tokens[..k]
            .iter()
            .map(|t| t.per_player as usize * self.players as usize)
            .sum();
        base + seat as usize * def.tokens[k].per_player as usize + index
    }

    /// Resolves a piece reference to `(kind, seat, slot)`.
    fn piece(&self, p: &IPiece, args: &[i64]) -> Result<(usize, u8, usize), RuleError> {
        let seat = self.seat(p.owner)?;
        let i = self.eval(&p.index, args)?;
        if i < 0 || i >= self.game.0.tokens[p.kind].per_player as i64 {
            return Err(eval_err("piece index out of range"));
        }
        Ok((p.kind, seat, self.slot(p.kind, seat, i as usize)))
    }

    fn path(&self, k: usize, seat: u8) -> &[u32] {
        let def = &self.game.0;
        &def.tracks[def.tokens[k].track][seat as usize]
    }

    fn tokens_at(&self, c: usize) -> u8 {
        self.occ.get(c).copied().unwrap_or(0)
    }

    fn set_progress(&mut self, k: usize, seat: u8, slot: usize, to: i32) {
        let old = self.tokens[slot];
        if old == to {
            return;
        }
        let path = self.path(k, seat);
        let from_cell = (old >= 0).then(|| path[old as usize] as usize);
        let to_cell = (to >= 0).then(|| path[to as usize] as usize);
        if let Some(c) = from_cell {
            self.occ[c] -= 1;
        }
        if let Some(c) = to_cell {
            self.occ[c] += 1;
        }
        self.tokens[slot] = to;
    }

    /// True if some piece on cell `c` (placed or track piece) has an owner satisfying `f`.
    fn any_owner_at(&self, c: usize, f: impl Fn(u8) -> bool) -> bool {
        let v = self.board[c];
        if v != 0 && f((v & 0xff) as u8) {
            return true;
        }
        if self.tokens_at(c) == 0 {
            return false;
        }
        let def = &self.game.0;
        let mut slot = 0;
        for t in &def.tokens {
            for seat in 0..self.players {
                let path = &def.tracks[t.track][seat as usize];
                for _ in 0..t.per_player {
                    let pr = self.tokens[slot];
                    if pr >= 0 && path[pr as usize] as usize == c && f(seat) {
                        return true;
                    }
                    slot += 1;
                }
            }
        }
        false
    }

    /// Lowest cell with board value `v`, or `-1`.
    #[inline(never)]
    fn find_value(&self, v: u16) -> i64 {
        self.board
            .iter()
            .position(|&b| b == v)
            .map_or(-1, |c| c as i64)
    }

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
            IPlayer::Each => self.each.ok_or_else(|| eval_err("`each` outside a loop")),
            IPlayer::Seat(s) if s < self.players => Ok(s),
            IPlayer::Seat(_) => Err(eval_err("seat not in this game")),
        }
    }

    /// Start of the array region of `vars`.
    fn arrays_base(&self) -> usize {
        let def = &self.game.0;
        def.globals.len() + def.per_player.len() * self.players as usize
    }

    /// Position in `vars` of element `index` of array field `a`.
    fn array_slot(&self, a: usize, index: i64) -> Result<usize, RuleError> {
        let arr = &self.game.0.arrays[a];
        if index < 0 || index >= arr.init.len() as i64 {
            return Err(eval_err("array index out of range"));
        }
        Ok(self.arrays_base() + arr.offset + index as usize)
    }

    fn var_index(&self, v: &IVar, args: &[i64]) -> Result<usize, RuleError> {
        Ok(match v {
            IVar::Global(i) => *i,
            IVar::PerPlayer(f, p) => {
                self.game.0.globals.len() + f * self.players as usize + self.seat(*p)? as usize
            }
            IVar::Array(a, index) => self.array_slot(*a, self.eval(index, args)?)?,
        })
    }

    /// Value of `e` for `seat`. `self` is only borrowed mutably to bind `"each"` during the
    /// evaluation and is unchanged afterwards. `e` must come from this state's game.
    pub fn eval_seat(&mut self, e: &SeatExpr, seat: u8) -> Result<i64, RuleError> {
        if e.game.0.hash != self.game.0.hash {
            return Err(eval_err("the expression belongs to another game"));
        }
        self.each = Some(self.seat(IPlayer::Seat(seat))?);
        let r = self.eval(&e.expr, &[seat as i64]);
        self.each = None;
        r
    }

    fn eval(&self, e: &IExpr, args: &[i64]) -> Result<i64, RuleError> {
        let ov = || eval_err("integer overflow");
        Ok(match e {
            IExpr::Lit(v) => *v,
            IExpr::Arg(i) => args[*i],
            IExpr::Var(v) => self.vars[self.var_index(v, args)?],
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
            IExpr::Min(v) => {
                let mut acc = i64::MAX;
                for x in v {
                    acc = acc.min(self.eval(x, args)?);
                }
                acc
            }
            IExpr::Max(v) => {
                let mut acc = i64::MIN;
                for x in v {
                    acc = acc.max(self.eval(x, args)?);
                }
                acc
            }
            IExpr::Progress(p) => self.tokens[self.piece(p, args)?.2] as i64,
            IExpr::TrackCell(b) => {
                let (k, seat, _) = self.piece(&b.0, args)?;
                let pr = self.eval(&b.1, args)?;
                let path = self.path(k, seat);
                if pr >= 0 && (pr as u64) < path.len() as u64 {
                    path[pr as usize] as i64
                } else {
                    -1
                }
            }
            IExpr::CountPieces {
                kind,
                owner,
                min,
                max,
            } => {
                let seat = self.seat(*owner)?;
                let lo = match min {
                    Some(e) => self.eval(e, args)?,
                    None => i64::MIN,
                };
                let hi = match max {
                    Some(e) => self.eval(e, args)?,
                    None => i64::MAX,
                };
                let start = self.slot(*kind, seat, 0);
                let n = self.game.0.tokens[*kind].per_player as usize;
                self.tokens[start..start + n]
                    .iter()
                    .filter(|&&p| lo <= p as i64 && p as i64 <= hi)
                    .count() as i64
            }
            IExpr::Div(b) => {
                let (a, d) = (self.eval(&b.0, args)?, self.eval(&b.1, args)?);
                if d <= 0 {
                    return Err(eval_err("div: divisor must be positive"));
                }
                a.div_euclid(d)
            }
            IExpr::Mod(b) => {
                let (a, d) = (self.eval(&b.0, args)?, self.eval(&b.1, args)?);
                if d <= 0 {
                    return Err(eval_err("mod: divisor must be positive"));
                }
                a.rem_euclid(d)
            }
            IExpr::Sum(a, b) => {
                let (lo, hi) = (self.eval(&b.0, args)?, self.eval(&b.1, args)?);
                if lo > hi {
                    0
                } else {
                    let (from, to) = (self.array_slot(*a, lo)?, self.array_slot(*a, hi)?);
                    let mut acc = 0i64;
                    for v in &self.vars[from..=to] {
                        acc = acc.checked_add(*v).ok_or_else(ov)?;
                    }
                    acc
                }
            }
            IExpr::Neighbor(b) => {
                let c = self.eval(&b.0, args)?;
                let d = self.dir(self.eval(&b.1, args)?)?;
                let steps = match &b.2 {
                    Some(e) => self.eval(e, args)?,
                    None => 1,
                };
                if c < 0 || c >= self.game.0.cells as i64 {
                    -1
                } else {
                    let (d, n) = if steps < 0 {
                        (self.opposite(d), steps.unsigned_abs())
                    } else {
                        (d, steps as u64)
                    };
                    let mut x = c as u32;
                    // A walk longer than the board revisits a cell or leaves the board.
                    let n = n.min(self.game.0.cells as u64 + 1);
                    let mut i = 0;
                    while i < n && x != NO_CELL {
                        x = self.step(x, d);
                        i += 1;
                    }
                    if x == NO_CELL { -1 } else { x as i64 }
                }
            }
            IExpr::Ray(b) => {
                let (from, dir, slot, c) = &**b;
                let f = self.eval(from, args)?;
                let d = self.dir(self.eval(dir, args)?)?;
                if f < 0 || f >= self.game.0.cells as i64 {
                    return Ok(0);
                }
                let mut buf = [0i64; MAX_BOUND_SLOTS];
                let n = bound_args(&mut buf, args, *slot);
                let mut x = self.step(f as u32, d);
                let mut run = 0i64;
                while x != NO_CELL && run < self.game.0.cells as i64 {
                    buf[*slot] = x as i64;
                    if !self.cond(c, &buf[..n])? {
                        break;
                    }
                    run += 1;
                    x = self.step(x, d);
                }
                run
            }
            IExpr::FindPiece(kind, owner) => {
                self.find_value(board_value(*kind, self.seat(*owner)?))
            }
            IExpr::CountCells(None, None) => self.filled as i64,
            IExpr::CountCells(owner, piece) => {
                let owner = owner.map(|p| self.seat(p)).transpose()?;
                self.board
                    .iter()
                    .filter(|&&v| {
                        v != 0
                            && owner.is_none_or(|o| (v & 0xff) as u8 == o)
                            && piece.is_none_or(|k| (v >> 8) - 1 == k as u16)
                    })
                    .count() as i64
            }
            IExpr::Count(b) => {
                let (slot, from, to, c) = &**b;
                let (lo, hi) = (self.eval(from, args)?, self.eval(to, args)?);
                if hi.saturating_sub(lo) >= MAX_LOOP_ITERATIONS {
                    return Err(eval_err("count: too many values"));
                }
                let mut buf = [0i64; MAX_BOUND_SLOTS];
                let n = bound_args(&mut buf, args, *slot);
                let mut total = 0i64;
                for v in lo..=hi {
                    buf[*slot] = v;
                    if self.cond(c, &buf[..n])? {
                        total += 1;
                    }
                }
                total
            }
        })
    }

    /// Validates a direction number (`0..2D`: forward, then backward of each direction).
    fn dir(&self, d: i64) -> Result<usize, RuleError> {
        let n = self.game.0.dirs.len() as i64 * 2;
        if (0..n).contains(&d) {
            Ok(d as usize)
        } else {
            Err(eval_err("direction number out of range"))
        }
    }

    fn opposite(&self, d: usize) -> usize {
        let n = self.game.0.dirs.len();
        if d < n { d + n } else { d - n }
    }

    /// One link from `cell` along direction number `d` (validated), `NO_CELL` past the edge.
    fn step(&self, cell: u32, d: usize) -> u32 {
        let dirs = &self.game.0.dirs;
        if d < dirs.len() {
            dirs[d].0[cell as usize]
        } else {
            dirs[d - dirs.len()].1[cell as usize]
        }
    }

    /// True if `seat` would have a legal move: of action `action` in the current phase, or of
    /// any action of the first phase.
    fn seat_has_move(&self, seat: u8, action: Option<usize>) -> bool {
        let probe;
        let s: &State = if seat == self.current && (action.is_some() || self.phase == 0) {
            self
        } else {
            let mut c = self.clone();
            c.current = seat;
            if action.is_none() {
                c.phase = 0;
            }
            probe = c;
            &probe
        };
        match action {
            None => s.has_player_move(),
            Some(a) => {
                let mut found = false;
                let mut vals = [0i64; MAX_ARGS];
                s.enum_args(
                    &self.game.0.actions[a],
                    0,
                    &mut vals,
                    &mut None,
                    &mut |_| {
                        found = true;
                        false
                    },
                );
                found
            }
        }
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
                v >= 0
                    && v < self.game.0.cells as i64
                    && self.board[v as usize] == 0
                    && self.tokens_at(v as usize) == 0
            }
            ICond::CellOwner(e, p) => {
                let v = self.eval(e, args)?;
                let p = self.seat(*p)?;
                v >= 0 && v < self.game.0.cells as i64 && self.any_owner_at(v as usize, |o| o == p)
            }
            ICond::CellOpponent(e, p) => {
                let v = self.eval(e, args)?;
                let p = self.seat(*p)?;
                v >= 0 && v < self.game.0.cells as i64 && self.any_owner_at(v as usize, |o| o != p)
            }
            ICond::CellTagged(e, t) => {
                let v = self.eval(e, args)?;
                v >= 0 && v < self.game.0.cells as i64 && self.game.0.tags[*t].1[v as usize]
            }
            ICond::PathClear(p, steps) => {
                let (k, seat, slot) = self.piece(p, args)?;
                let steps = self.eval(steps, args)?;
                let from = self.tokens[slot] as i64;
                let path = self.path(k, seat);
                let dest = from.saturating_add(steps).min(path.len() as i64 - 1);
                let mut q = from + 1;
                while q < dest {
                    if self.tokens_at(path[q as usize] as usize) > 0 {
                        return Ok(false);
                    }
                    q += 1;
                }
                true
            }
            ICond::BoardFull => {
                if self.occ.is_empty() {
                    self.filled == self.game.0.cells
                } else {
                    (0..self.board.len()).all(|c| self.board[c] != 0 || self.occ[c] > 0)
                }
            }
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
            ICond::Adjacent(a, b) => {
                let (a, b) = (self.eval(a, args)?, self.eval(b, args)?);
                let n = self.game.0.cells as i64;
                (0..n).contains(&a)
                    && (0..n).contains(&b)
                    && self.game.0.dirs.iter().any(|(fwd, back)| {
                        fwd[a as usize] == b as u32 || back[a as usize] == b as u32
                    })
            }
            ICond::CellPiece(e, k, p) => {
                let v = self.eval(e, args)?;
                let p = p.map(|p| self.seat(p)).transpose()?;
                if v < 0 || v >= self.game.0.cells as i64 {
                    return Ok(false);
                }
                let b = self.board[v as usize];
                b != 0 && (b >> 8) - 1 == *k as u16 && p.is_none_or(|o| (b & 0xff) as u8 == o)
            }
            ICond::HasMoves(p, a) => {
                let seat = match p {
                    Some(p) => self.seat(*p)?,
                    None => self.current,
                };
                self.seat_has_move(seat, *a)
            }
            ICond::Repetition(n) => {
                let n = self.eval(n, args)?;
                let key = self.position_key();
                self.history.iter().filter(|&&k| k == key).count() as i64 >= n
            }
            ICond::Attacked(e, p) => {
                let v = self.eval(e, args)?;
                let p = self.seat(*p)?;
                v >= 0 && v < self.game.0.cells as i64 && self.attacked(v as u32, p)
            }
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
        let base = self.arrays_base();
        let arrays = def
            .arrays
            .iter()
            .map(|a| {
                let at = base + a.offset;
                (
                    a.name.to_string(),
                    self.vars[at..at + a.init.len()].to_vec(),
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
            vars: VarsView {
                global,
                per_player,
                arrays,
            },
            pieces: self.piece_views(),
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
            history: self.history.iter().map(|k| format!("{k:016x}")).collect(),
        }
    }

    fn piece_views(&self) -> Vec<PieceView> {
        let def = &self.game.0;
        let mut out = Vec::with_capacity(self.tokens.len());
        let mut slot = 0;
        for t in &def.tokens {
            for owner in 0..self.players {
                let path = &def.tracks[t.track][owner as usize];
                for index in 0..t.per_player {
                    let progress = self.tokens[slot];
                    out.push(PieceView {
                        kind: t.name.to_string(),
                        owner,
                        index,
                        progress,
                        cell: (progress >= 0).then(|| path[progress as usize]),
                        finished: progress as i64 == path.len() as i64 - 1,
                    });
                    slot += 1;
                }
            }
        }
        out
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
        let mut st = State::blank(game, s.seed, s.players)?;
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
        if s.pieces.len() != st.tokens.len() {
            return Err(bad("wrong number of pieces"));
        }
        let mut seen = vec![false; st.tokens.len()];
        for pv in &s.pieces {
            let k = def
                .tokens
                .iter()
                .position(|t| t.name.as_str() == pv.kind)
                .ok_or_else(|| bad("unknown piece kind"))?;
            if pv.owner >= s.players || pv.index >= def.tokens[k].per_player {
                return Err(bad("piece owner/index out of range"));
            }
            let slot = st.slot(k, pv.owner, pv.index as usize);
            if std::mem::replace(&mut seen[slot], true) {
                return Err(bad("duplicate piece"));
            }
            let len = st.path(k, pv.owner).len() as i32;
            if pv.progress < -1 || pv.progress >= len {
                return Err(bad("piece progress outside its track"));
            }
            st.set_progress(k, pv.owner, slot, pv.progress);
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
        let base = st.arrays_base();
        for a in &def.arrays {
            let vals = s
                .vars
                .arrays
                .get(a.name.as_str())
                .filter(|v| v.len() == a.init.len())
                .ok_or_else(|| bad("missing or mis-sized array var"))?;
            let at = base + a.offset;
            st.vars[at..at + vals.len()].copy_from_slice(vals);
        }
        if s.vars.global.len() != def.globals.len()
            || s.vars.per_player.len() != def.per_player.len()
            || s.vars.arrays.len() != def.arrays.len()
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
        if !def.track_history && !s.history.is_empty() {
            return Err(bad("this game keeps no position history"));
        }
        st.history = s
            .history
            .iter()
            .map(|h| match u64::from_str_radix(h, 16) {
                Ok(k) if h.len() == 16 => Ok(k),
                _ => Err(bad("history entries are 16 hex digits")),
            })
            .collect::<Result<_, _>>()?;
        if def.track_history && st.history.is_empty() {
            st.history.push(st.position_key());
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
            && self.tokens == o.tokens
            && self.current == o.current
            && self.phase == o.phase
            && self.last_mover == o.last_mover
            && self.last_cell == o.last_cell
            && self.move_count == o.move_count
            && self.pending_chance == o.pending_chance
            && self.chance_draws == o.chance_draws
            && self.outcome == o.outcome
            && self.history == o.history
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
    /// Track pieces ordered by kind, owner, index; omitted when the game has none.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pieces: Vec<PieceView>,
    pub move_count: u32,
    pub last_cell: Option<u32>,
    pub last_mover: Option<u8>,
    pub chance_draws: u64,
    pub terminal: bool,
    pub winner: Option<u8>,
    /// Per-seat returns; `null` until terminal.
    pub returns: Option<Vec<i64>>,
    /// Position keys (16 hex digits each) since the start or the last `clear_history`, oldest
    /// first; only for games that use `repetition`, omitted otherwise.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub history: Vec<String>,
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

/// A track piece. `progress` is the index along its owner's path (`-1` = reserve, `cell`
/// then `null`); `finished` is true on the last index of the path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PieceView {
    pub kind: String,
    pub owner: u8,
    pub index: u32,
    pub progress: i32,
    pub cell: Option<u32>,
    #[serde(default)]
    pub finished: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VarsView {
    pub global: BTreeMap<String, i64>,
    pub per_player: BTreeMap<String, Vec<i64>>,
    /// Array fields (element `i` at position `i`); omitted when the game has none.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub arrays: BTreeMap<String, Vec<i64>>,
}

/// Copies `args` into `buf` and returns the length of the slice that holds slot `slot`.
fn bound_args(buf: &mut [i64; MAX_BOUND_SLOTS], args: &[i64], slot: usize) -> usize {
    let k = args.len().min(MAX_BOUND_SLOTS);
    buf[..k].copy_from_slice(&args[..k]);
    k.max(slot + 1)
}
