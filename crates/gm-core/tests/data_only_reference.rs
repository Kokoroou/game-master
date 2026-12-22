//! Cờ gánh, Oware, Breakthrough and Fox and Hounds (`games/{co-ganh,oware,breakthrough,
//! fox-and-hounds}`): games added with a spec only (ADR 0012). Besides the reference suites and
//! hand-built positions, every spec is played in lockstep with an independent implementation
//! written here from the prose rules: same legal moves, board, scores and result at every step,
//! and the same perft counts.

use gm_core::diff::{SpecDiff, apply_diff};
use gm_core::notation::{EncodeOptions, decode, encode};
use gm_core::playout::{bot_rng, random_playout, uniform_index};
use gm_core::reftest::RefSuite;
use gm_core::state::CellView;
use gm_core::{Game, GameRecord, Move, Outcome, RuleSpec, State, Variant, replay};
use proptest::prelude::*;

const CO_GANH: &str = include_str!("../../../games/co-ganh/spec.json");
const OWARE: &str = include_str!("../../../games/oware/spec.json");
const BREAKTHROUGH: &str = include_str!("../../../games/breakthrough/spec.json");
const BREAKTHROUGH_6: &str =
    include_str!("../../../games/breakthrough/variants/breakthrough-6x6.json");
const FOX: &str = include_str!("../../../games/fox-and-hounds/spec.json");

fn game(spec: &str, v: &Variant) -> Game {
    Game::from_json(spec, v).unwrap()
}

fn breakthrough_6() -> RuleSpec {
    let base: RuleSpec = serde_json::from_str(BREAKTHROUGH).unwrap();
    apply_diff(&base, &SpecDiff::from_json(BREAKTHROUGH_6).unwrap()).unwrap()
}

fn step(from: i64, dir: i64) -> Move {
    Move::new("move", &[("from", from), ("dir", dir)]).unwrap()
}

fn sow(pit: i64) -> Move {
    Move::new("sow", &[("pit", pit)]).unwrap()
}

/// Owner of every cell, `None` when empty.
fn owners(s: &State) -> Vec<Option<u8>> {
    (0..s.game().cell_count())
        .map(|c| s.cell_owner(c))
        .collect()
}

fn count(s: &State, owner: u8) -> usize {
    owners(s).iter().filter(|o| **o == Some(owner)).count()
}

/// A position with one kind of piece: `x` = seat 0, `o` = seat 1, anything else empty.
fn position(g: &Game, current: u8, piece: &str, rows: &[&str]) -> State {
    let mut snap = State::new(g, 0, 2).unwrap().snapshot();
    snap.current_player = Some(current);
    let text: Vec<char> = rows.concat().chars().collect();
    assert_eq!(text.len(), snap.board.cells.len());
    snap.board.cells = text
        .iter()
        .map(|c| match c {
            'x' => Some(0),
            'o' => Some(1),
            _ => None,
        })
        .map(|o| {
            o.map(|owner| CellView {
                piece: piece.into(),
                owner,
            })
        })
        .collect();
    snap.history.clear();
    State::restore(g, &snap).unwrap()
}

fn picture(s: &State, cols: usize) -> Vec<String> {
    owners(s)
        .chunks(cols)
        .map(|r| {
            r.iter()
                .map(|o| match o {
                    Some(0) => 'x',
                    Some(_) => 'o',
                    None => '.',
                })
                .collect()
        })
        .collect()
}

// ---------------------------------------------------------------------------------------------
// Reference suites
// ---------------------------------------------------------------------------------------------

/// Every `games/<id>/<id>.ref.json` (suite of a base game) passes on `games/<id>/spec.json`.
#[test]
fn base_game_reference_suites_pass() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    for (id, spec) in [
        ("co-ganh", CO_GANH),
        ("oware", OWARE),
        ("breakthrough", BREAKTHROUGH),
        ("fox-and-hounds", FOX),
    ] {
        let path = root.join("games").join(id).join(format!("{id}.ref.json"));
        let suite = RefSuite::from_json(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert_eq!((suite.variant.as_str(), suite.base.as_str()), (id, id));
        assert!(
            suite.cases.len() >= 5,
            "{id}: write the key rule situations"
        );
        let r = suite.run(&serde_json::from_str(spec).unwrap());
        assert!(r.ok(), "{id}: {:?}", r.failed);
    }
}

// ---------------------------------------------------------------------------------------------
// Independent implementations
// ---------------------------------------------------------------------------------------------

/// A game written directly in Rust, compared with the engine running the spec.
trait Model: Clone {
    fn moves(&self) -> Vec<Move>;
    fn play(&self, m: &Move) -> Self;
    /// Panics unless `s` shows the same position.
    fn check(&self, s: &State);
    /// `Some(None)` = draw. Limits on the number of moves are not modelled.
    fn result(&self) -> Option<Option<u8>>;
}

fn sorted(mut v: Vec<Move>) -> Vec<String> {
    let mut v: Vec<String> = v.drain(..).map(|m| m.to_string()).collect();
    v.sort();
    v
}

fn arg(m: &Move, name: &str) -> i64 {
    m.args
        .get(gm_core::Name::intern(name).unwrap())
        .expect("argument")
}

/// Plays random games in lockstep; `limited` accepts a draw the model does not know about.
fn lockstep<M: Model>(g: &Game, start: &M, seeds: u64, limited: impl Fn(&State) -> bool) {
    for seed in 0..seeds {
        let mut rng = bot_rng(seed);
        let (mut s, mut m) = (State::new(g, seed, 2).unwrap(), start.clone());
        loop {
            m.check(&s);
            if s.is_terminal() {
                let got = match s.outcome().unwrap() {
                    Outcome::Winner(w) => Some(w),
                    _ => None,
                };
                if m.result() != Some(got) {
                    assert!(limited(&s), "seed {seed}: {got:?} vs {:?}", m.result());
                }
                break;
            }
            assert_eq!(m.result(), None, "seed {seed}: only the model is over");
            let legal = s.legal_moves();
            assert_eq!(sorted(legal.clone()), sorted(m.moves()), "seed {seed}");
            let mv = legal[uniform_index(&mut rng, legal.len())];
            s = s.apply(&mv).unwrap();
            m = m.play(&mv);
        }
    }
}

fn perft(s: &State, depth: u32) -> u64 {
    if depth == 0 {
        return 1;
    }
    s.legal_moves()
        .iter()
        .map(|m| perft(&s.apply(m).unwrap(), depth - 1))
        .sum()
}

fn model_perft<M: Model>(m: &M, depth: u32) -> u64 {
    if depth == 0 {
        return 1;
    }
    if m.result().is_some() {
        return 0;
    }
    m.moves()
        .iter()
        .map(|mv| model_perft(&m.play(mv), depth - 1))
        .sum()
}

fn same_perft<M: Model>(g: &Game, m: &M, depths: u32) -> Vec<u64> {
    let s = State::new(g, 0, 2).unwrap();
    (1..=depths)
        .map(|d| {
            let n = perft(&s, d);
            assert_eq!(n, model_perft(m, d), "depth {d}");
            n
        })
        .collect()
}

/// Cờ gánh on a 5×5 array of `(row, col)` points.
#[derive(Clone)]
struct CoGanh {
    at: [[Option<u8>; 5]; 5],
    turn: u8,
    must_open: bool,
    /// Points the player to move has to enter (empty = free choice).
    open: Vec<(i64, i64)>,
}

const LINES: [(i64, i64); 4] = [(0, 1), (1, 0), (1, 1), (1, -1)];

impl CoGanh {
    fn new(must_open: bool) -> CoGanh {
        let mut at = [[None; 5]; 5];
        at[0] = [Some(0); 5];
        at[4] = [Some(1); 5];
        for i in [0, 4] {
            at[1][i] = Some(0);
            at[3][i] = Some(1);
        }
        at[2][4] = Some(0);
        at[2][0] = Some(1);
        CoGanh {
            at,
            turn: 0,
            must_open,
            open: Vec::new(),
        }
    }

    /// The point one step from `p`, if a line joins them.
    fn link(p: (i64, i64), (dr, dc): (i64, i64)) -> Option<(i64, i64)> {
        let q = (p.0 + dr, p.1 + dc);
        let diagonal = dr != 0 && dc != 0;
        let inside = (0..5).contains(&q.0) && (0..5).contains(&q.1);
        (inside && !(diagonal && (p.0 + p.1) % 2 == 1)).then_some(q)
    }

    fn around(p: (i64, i64)) -> Vec<(i64, i64)> {
        LINES
            .iter()
            .flat_map(|&(r, c)| [(r, c), (-r, -c)])
            .filter_map(|d| Self::link(p, d))
            .collect()
    }

    fn get(&self, p: (i64, i64)) -> Option<u8> {
        self.at[p.0 as usize][p.1 as usize]
    }

    fn points() -> impl Iterator<Item = (i64, i64)> {
        (0..25).map(|i| (i / 5, i % 5))
    }

    /// Pairs of `owner`'s pieces with `p` exactly between them on a line.
    fn pairs(&self, p: (i64, i64), owner: u8) -> Vec<[(i64, i64); 2]> {
        LINES
            .iter()
            .filter_map(|&(r, c)| Some([Self::link(p, (r, c))?, Self::link(p, (-r, -c))?]))
            .filter(|pair| pair.iter().all(|&q| self.get(q) == Some(owner)))
            .collect()
    }

    fn gaps(&self, owner: u8) -> Vec<(i64, i64)> {
        Self::points()
            .filter(|&p| self.get(p).is_none() && !self.pairs(p, owner).is_empty())
            .collect()
    }

    fn dir(n: i64) -> (i64, i64) {
        let (r, c) = LINES[(n % 4) as usize];
        if n < 4 { (r, c) } else { (-r, -c) }
    }
}

impl Model for CoGanh {
    fn moves(&self) -> Vec<Move> {
        let mut out = Vec::new();
        for p in Self::points().filter(|&p| self.get(p) == Some(self.turn)) {
            for d in 0..8 {
                if let Some(q) = Self::link(p, Self::dir(d))
                    && self.get(q).is_none()
                    && (self.open.is_empty() || self.open.contains(&q))
                {
                    out.push(step(p.0 * 5 + p.1, d));
                }
            }
        }
        out
    }

    fn play(&self, m: &Move) -> CoGanh {
        let (from, me) = (arg(m, "from"), self.turn);
        let from = (from / 5, from % 5);
        let to = Self::link(from, Self::dir(arg(m, "dir"))).unwrap();
        let before = self.gaps(me);
        let mut s = self.clone();
        s.at[from.0 as usize][from.1 as usize] = None;
        s.at[to.0 as usize][to.1 as usize] = Some(me);
        for q in s.pairs(to, 1 - me).concat() {
            s.at[q.0 as usize][q.1 as usize] = Some(me);
        }
        // Groups of the opponent without an empty neighbour (depth-first search).
        let frozen = s.clone();
        let mut seen = std::collections::BTreeSet::new();
        for p in Self::points() {
            if frozen.get(p) != Some(1 - me) || !seen.insert(p) {
                continue;
            }
            let (mut group, mut stack, mut alive) = (vec![p], vec![p], false);
            while let Some(x) = stack.pop() {
                for q in Self::around(x) {
                    match frozen.get(q) {
                        None => alive = true,
                        Some(o) if o != me && seen.insert(q) => {
                            group.push(q);
                            stack.push(q);
                        }
                        _ => {}
                    }
                }
            }
            if !alive {
                for q in group {
                    s.at[q.0 as usize][q.1 as usize] = Some(me);
                }
            }
        }
        s.turn = 1 - me;
        let mut open = s.gaps(me);
        open.retain(|p| {
            s.must_open
                && !before.contains(p)
                && Self::around(*p).iter().any(|&q| s.get(q) == Some(1 - me))
        });
        s.open = open;
        s
    }

    fn check(&self, s: &State) {
        assert_eq!(owners(s), self.at.concat());
        if s.is_terminal() {
            return;
        }
        let snap = s.snapshot();
        assert_eq!(s.current_player(), Some(self.turn));
        let open: Vec<(i64, i64)> = Self::points()
            .filter(|p| snap.vars.arrays["open"][(p.0 * 5 + p.1) as usize] == 1)
            .collect();
        assert_eq!(open, self.open);
        assert_eq!(snap.phase == "forced", !self.open.is_empty());
    }

    fn result(&self) -> Option<Option<u8>> {
        let left = self.at.concat().contains(&Some(self.turn));
        (!left).then_some(Some(1 - self.turn))
    }
}

/// Oware with each side stored as its own row, house 0 first in sowing order.
#[derive(Clone)]
struct Oware {
    rows: [[i64; 6]; 2],
    won: [i64; 2],
    turn: usize,
    slam: bool,
    quiet: i64,
    over: bool,
}

impl Oware {
    fn new(slam: bool) -> Oware {
        Oware {
            rows: [[4; 6]; 2],
            won: [0; 2],
            turn: 0,
            slam,
            quiet: 0,
            over: false,
        }
    }
}

impl Model for Oware {
    fn moves(&self) -> Vec<Move> {
        let (mine, theirs) = (self.rows[self.turn], self.rows[1 - self.turn]);
        let hungry = theirs.iter().all(|&n| n == 0);
        (0..6)
            .filter(|&i| mine[i] > 0 && !(hungry && mine[i] <= 5 - i as i64))
            .map(|i| sow(i as i64))
            .collect()
    }

    fn play(&self, m: &Move) -> Oware {
        let mut s = self.clone();
        let (me, start) = (self.turn, arg(m, "pit") as usize);
        let mut hand = std::mem::take(&mut s.rows[me][start]);
        let (mut row, mut i) = (me, start);
        while hand > 0 {
            i += 1;
            if i == 6 {
                (row, i) = (1 - row, 0);
            }
            if (row, i) != (me, start) {
                s.rows[row][i] += 1;
                hand -= 1;
            }
        }
        let mut gain = 0;
        if row != me {
            let mut taken = s.rows[row];
            for n in taken[..=i].iter_mut().rev() {
                if *n != 2 && *n != 3 {
                    break;
                }
                gain += std::mem::take(n);
            }
            if gain > 0 && !s.slam && taken == [0; 6] {
                gain = 0;
            } else {
                s.rows[row] = taken;
            }
        }
        s.won[me] += gain;
        s.quiet = if gain > 0 { 0 } else { s.quiet + 1 };
        s.turn = 1 - me;
        if s.won[me] > 24 {
            s.over = true;
        } else if s.moves().is_empty() || s.quiet == 100 {
            for p in 0..2 {
                s.won[p] += std::mem::take(&mut s.rows[p]).iter().sum::<i64>();
            }
            s.over = true;
        }
        s
    }

    fn check(&self, s: &State) {
        let vars = s.snapshot().vars;
        assert_eq!(vars.arrays["board"], self.rows.concat());
        assert_eq!(vars.per_player["score"], self.won);
        assert_eq!(vars.global["quiet"], self.quiet);
    }

    fn result(&self) -> Option<Option<u8>> {
        self.over.then(|| match self.won[0].cmp(&self.won[1]) {
            std::cmp::Ordering::Greater => Some(0),
            std::cmp::Ordering::Less => Some(1),
            std::cmp::Ordering::Equal => None,
        })
    }
}

/// Breakthrough as two sorted sets of `(row, col)`.
#[derive(Clone)]
struct Breakthrough {
    n: i64,
    men: [std::collections::BTreeSet<(i64, i64)>; 2],
    turn: usize,
}

impl Breakthrough {
    fn new(n: i64) -> Breakthrough {
        let rows = |a: i64, b: i64| (0..n).flat_map(|c| [(a, c), (b, c)]).collect();
        Breakthrough {
            n,
            men: [rows(0, 1), rows(n - 1, n - 2)],
            turn: 0,
        }
    }

    /// Row and column change of a direction number.
    fn delta(dir: i64) -> (i64, i64) {
        match dir {
            0 => (1, -1),
            1 => (1, 0),
            2 => (1, 1),
            3 => (-1, 1),
            4 => (-1, 0),
            5 => (-1, -1),
            _ => unreachable!(),
        }
    }
}

impl Model for Breakthrough {
    fn moves(&self) -> Vec<Move> {
        let mut out = Vec::new();
        for &(r, c) in &self.men[self.turn] {
            for dir in 0..6 {
                let (dr, dc) = Self::delta(dir);
                let to = (r + dr, c + dc);
                let forward = (dr == 1) == (self.turn == 0);
                let inside = (0..self.n).contains(&to.0) && (0..self.n).contains(&to.1);
                let blocked = self.men[self.turn].contains(&to)
                    || (dc == 0 && self.men[1 - self.turn].contains(&to));
                if forward && inside && !blocked {
                    out.push(step(r * self.n + c, dir));
                }
            }
        }
        out
    }

    fn play(&self, m: &Move) -> Breakthrough {
        let mut s = self.clone();
        let from = arg(m, "from");
        let from = (from / self.n, from % self.n);
        let (dr, dc) = Self::delta(arg(m, "dir"));
        let to = (from.0 + dr, from.1 + dc);
        assert!(s.men[self.turn].remove(&from));
        s.men[self.turn].insert(to);
        s.men[1 - self.turn].remove(&to);
        s.turn = 1 - self.turn;
        s
    }

    fn check(&self, s: &State) {
        for (i, o) in owners(s).into_iter().enumerate() {
            let p = (i as i64 / self.n, i as i64 % self.n);
            let want = (0..2u8).find(|&w| self.men[w as usize].contains(&p));
            assert_eq!(o, want, "cell {i}");
        }
    }

    fn result(&self) -> Option<Option<u8>> {
        let goal = [self.n - 1, 0];
        (0..2)
            .find(|&w| self.men[w].iter().any(|p| p.0 == goal[w]) || self.men[1 - w].is_empty())
            .map(|w| Some(w as u8))
    }
}

/// Fox and Hounds: one fox and four hounds as cell numbers.
#[derive(Clone)]
struct Fox {
    fox: i64,
    hounds: Vec<i64>,
    fox_to_move: bool,
}

impl Fox {
    fn targets(&self, from: i64, dirs: std::ops::Range<i64>) -> Vec<(i64, i64)> {
        let (r, c) = (from / 8, from % 8);
        dirs.map(|d| (d, [(1, 1), (1, -1), (-1, -1), (-1, 1)][d as usize]))
            .map(|(d, (dr, dc))| (d, r + dr, c + dc))
            .filter(|&(_, r, c)| (0..8).contains(&r) && (0..8).contains(&c))
            .map(|(d, r, c)| (d, r * 8 + c))
            .filter(|(_, to)| *to != self.fox && !self.hounds.contains(to))
            .collect()
    }
}

impl Model for Fox {
    fn moves(&self) -> Vec<Move> {
        let (men, dirs) = if self.fox_to_move {
            (vec![self.fox], 0..4)
        } else {
            (self.hounds.clone(), 0..2)
        };
        men.into_iter()
            .flat_map(|f| {
                self.targets(f, dirs.clone())
                    .into_iter()
                    .map(move |(d, _)| step(f, d))
            })
            .collect()
    }

    fn play(&self, m: &Move) -> Fox {
        let (from, dir) = (arg(m, "from"), arg(m, "dir"));
        let to = self.targets(from, dir..dir + 1)[0].1;
        let mut s = self.clone();
        if self.fox_to_move {
            assert_eq!(from, s.fox);
            s.fox = to;
        } else {
            *s.hounds.iter_mut().find(|h| **h == from).unwrap() = to;
        }
        s.fox_to_move = !self.fox_to_move;
        s
    }

    fn check(&self, s: &State) {
        for c in 0..64i64 {
            let want = if c == self.fox {
                Some((0, "fox"))
            } else {
                self.hounds.contains(&c).then_some((1, "hound"))
            };
            assert_eq!(s.cell_owner(c as u32).zip(s.cell_piece(c as u32)), want);
        }
    }

    fn result(&self) -> Option<Option<u8>> {
        if self.fox < 8 {
            Some(Some(0))
        } else {
            self.moves()
                .is_empty()
                .then_some(Some(self.fox_to_move as u8))
        }
    }
}

fn fox_start(cell: i64) -> Fox {
    Fox {
        fox: cell,
        hounds: vec![1, 3, 5, 7],
        fox_to_move: true,
    }
}

fn hit_a_limit(s: &State) -> bool {
    let snap = s.snapshot();
    let last = snap.history.last();
    let seen = snap.history.iter().filter(|k| Some(*k) == last).count();
    snap.move_count >= 400 || snap.vars.global["quiet"] >= 100 || seen >= 3
}

#[test]
fn co_ganh_agrees_with_an_independent_implementation() {
    let g = game(CO_GANH, &Variant::default());
    lockstep(&g, &CoGanh::new(true), 60, hit_a_limit);
    same_perft(&g, &CoGanh::new(true), 4);
    let g = game(CO_GANH, &Variant::preset("khong-mo"));
    lockstep(&g, &CoGanh::new(false), 30, hit_a_limit);
}

#[test]
fn oware_agrees_with_an_independent_implementation() {
    let g = game(OWARE, &Variant::default());
    lockstep(&g, &Oware::new(false), 300, |_| false);
    assert_eq!(same_perft(&g, &Oware::new(false), 5)[..2], [6, 36]);
    let g = game(OWARE, &Variant::preset("an-sach"));
    lockstep(&g, &Oware::new(true), 300, |_| false);
}

#[test]
fn breakthrough_agrees_with_an_independent_implementation() {
    let g = game(BREAKTHROUGH, &Variant::default());
    lockstep(&g, &Breakthrough::new(8), 60, |_| false);
    // Front row: 6 inner men with three moves, 2 on the edge with two.
    assert_eq!(same_perft(&g, &Breakthrough::new(8), 3)[..2], [22, 22 * 22]);
    let g = Game::new(&breakthrough_6(), &Variant::default()).unwrap();
    lockstep(&g, &Breakthrough::new(6), 60, |_| false);
    assert_eq!(same_perft(&g, &Breakthrough::new(6), 3)[0], 16);
}

#[test]
fn fox_and_hounds_agrees_with_an_independent_implementation() {
    for (start, cell) in [(0, 56), (1, 58), (2, 60), (3, 62)] {
        let g = game(FOX, &Variant::default().with_param("fox_start", start));
        lockstep(&g, &fox_start(cell), 60, |_| false);
        same_perft(&g, &fox_start(cell), 5);
    }
}

// ---------------------------------------------------------------------------------------------
// Hand-built positions
// ---------------------------------------------------------------------------------------------

#[test]
fn co_ganh_carries_along_all_four_lines_at_once() {
    let g = game(CO_GANH, &Variant::default());
    // x goes from (1,2) to the centre; three lines carry, the vertical one now has a gap.
    let s = position(&g, 0, "man", &[".....", ".oxo.", ".o.o.", ".ooo.", "....."]);
    let s = s.apply(&step(7, 1)).unwrap();
    assert_eq!(
        picture(&s, 5),
        [".....", ".x.x.", ".xxx.", ".xox.", "....."]
    );
    assert_eq!(s.snapshot().vars.global["flips"], 6);
}

#[test]
fn co_ganh_diagonals_only_exist_on_even_points() {
    let g = game(CO_GANH, &Variant::default());
    // (2,1) is an odd point: the diagonal pairs around it are not joined to it.
    let s = position(&g, 0, "man", &[".....", "o.o..", "x....", "o.o..", "....."]);
    let s = s.apply(&step(10, 0)).unwrap();
    assert_eq!(count(&s, 1), 4, "nothing carried");
    assert!(s.apply(&step(5, 2)).is_err(), "no diagonal from (1,0)");
}

#[test]
fn co_ganh_traps_a_whole_group_but_never_the_mover() {
    let g = game(CO_GANH, &Variant::default());
    // The corner group {(0,0), (0,1)} loses its last empty neighbour (0,2).
    let rows = ["oo..x", "xxx..", ".....", ".....", "....o"];
    let s = position(&g, 0, "man", &rows);
    let mid = s.apply(&step(4, 4)).unwrap();
    assert_eq!(count(&mid, 1), 3, "(0,2) is still empty");
    let s = position(&g, 0, "man", &["oo.x.", "xxx..", ".....", ".....", "....o"]);
    let s = s.apply(&step(3, 4)).unwrap();
    assert_eq!(
        picture(&s, 5),
        ["xxx..", "xxx..", ".....", ".....", "....o"]
    );
    assert_eq!(s.snapshot().vars.global["flips"], 2);

    // Moving into a surrounded corner does not cost the mover anything.
    let s = position(&g, 0, "man", &[".x...", "oo...", ".o...", ".....", "...x."]);
    let s = s.apply(&step(1, 4)).unwrap();
    assert_eq!(s.cell_owner(0), Some(0));
    assert_eq!((count(&s, 0), count(&s, 1)), (2, 3));
}

#[test]
fn co_ganh_only_a_new_gap_is_compulsory() {
    let g = game(CO_GANH, &Variant::default());
    // x leaves (2,2) between (2,1) and (2,3): o next to it must carry there.
    let rows = [".....", ".....", ".xxx.", "..o..", "o...o"];
    let s = position(&g, 0, "man", &rows);
    let s = s.apply(&step(12, 5)).unwrap();
    let snap = s.snapshot();
    assert_eq!(snap.phase, "forced");
    assert_eq!(snap.vars.arrays["open"][12], 1);
    assert_eq!(s.legal_moves(), [step(17, 5)]);
    let s = s.apply(&step(17, 5)).unwrap();
    assert_eq!((count(&s, 0), count(&s, 1)), (1, 5));

    // The same gap left open by an unrelated x move is optional.
    let rows = ["x....", ".....", ".x.x.", "..o..", "o...o"];
    let s = position(&g, 0, "man", &rows).apply(&step(0, 0)).unwrap();
    assert_eq!(s.snapshot().phase, "main");
    assert!(s.legal_moves().contains(&step(17, 5)) && s.legal_moves().len() > 1);

    // Without the rule nothing is compulsory.
    let g = game(CO_GANH, &Variant::preset("khong-mo"));
    let rows = [".....", ".....", ".xxx.", "..o..", "o...o"];
    let s = position(&g, 0, "man", &rows).apply(&step(12, 5)).unwrap();
    assert_eq!(s.snapshot().phase, "main");
    assert!(s.legal_moves().len() > 1);
}

#[test]
fn co_ganh_taking_the_last_piece_wins_and_repetition_draws() {
    let g = game(CO_GANH, &Variant::default());
    let s = position(&g, 1, "man", &[".....", ".x.x.", ".....", "..o..", "....."]);
    let s = s.apply(&step(17, 5)).unwrap();
    assert_eq!(s.outcome(), None, "(2,2) is not on the line");
    let s = position(&g, 1, "man", &[".....", ".x.x.", "..o..", ".....", "....."]);
    let s = s.apply(&step(12, 5)).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(1)));
    assert_eq!(count(&s, 0), 0);

    let mut s = position(&g, 0, "man", &["x....", ".....", ".....", ".....", "....o"]);
    for round in 0..2 {
        for m in [step(0, 0), step(24, 4), step(1, 4), step(23, 0)] {
            assert_eq!(s.outcome(), None, "round {round}");
            s = s.apply(&m).unwrap();
        }
    }
    assert_eq!(s.outcome(), Some(Outcome::Draw));
}

fn oware(g: &Game, turn: u8, board: [i64; 12], score: [i64; 2]) -> State {
    assert_eq!(board.iter().sum::<i64>() + score.iter().sum::<i64>(), 48);
    let mut snap = State::new(g, 0, 2).unwrap().snapshot();
    snap.current_player = Some(turn);
    snap.vars.arrays.insert("board".into(), board.to_vec());
    snap.vars.per_player.insert("score".into(), score.to_vec());
    State::restore(g, &snap).unwrap()
}

fn seeds(s: &State) -> (Vec<i64>, Vec<i64>) {
    let v = s.snapshot().vars;
    (v.arrays["board"].clone(), v.per_player["score"].clone())
}

#[test]
fn oware_sows_past_the_origin_and_captures_backwards() {
    let g = game(OWARE, &Variant::default());
    // 12 seeds from house 5: one in each other house, the twelfth in house 6.
    let s = oware(&g, 0, [0, 0, 0, 0, 0, 12, 0, 4, 4, 4, 0, 0], [12, 12]);
    let (b, score) = seeds(&s.apply(&sow(5)).unwrap());
    assert_eq!(b, [1, 1, 1, 1, 1, 0, 0, 5, 5, 5, 1, 1]);
    assert_eq!(score, [14, 12], "house 6 went 0 -> 2 and is captured");

    // Houses 8, 7 become 3 and 2; 6 becomes 5 and stops the chain.
    let s = oware(&g, 0, [0, 0, 0, 0, 1, 3, 4, 1, 2, 0, 0, 7], [15, 15]);
    let (b, score) = seeds(&s.apply(&sow(5)).unwrap());
    assert_eq!(b, [0, 0, 0, 0, 1, 0, 5, 0, 0, 0, 0, 7]);
    assert_eq!(score, [20, 15]);

    // A run on the mover's own side is never captured.
    let s = oware(&g, 0, [1, 1, 1, 0, 0, 0, 5, 5, 5, 0, 0, 0], [15, 15]);
    let (b, score) = seeds(&s.apply(&sow(0)).unwrap());
    assert_eq!((b[1], score[0]), (2, 15));
}

#[test]
fn oware_grand_slam_is_legal_but_takes_nothing_by_default() {
    let board = [5, 0, 0, 0, 0, 2, 1, 1, 0, 0, 0, 0];
    let g = game(OWARE, &Variant::default());
    let s = oware(&g, 0, board, [20, 19]).apply(&sow(5)).unwrap();
    assert_eq!(
        seeds(&s),
        (vec![5, 0, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0], vec![20, 19])
    );
    assert_eq!(s.current_player(), Some(1));
    // Captured with `grand_slam` = 1; seat 1 cannot move, seat 0 keeps its own five seeds.
    let g = game(OWARE, &Variant::preset("an-sach"));
    let s = oware(&g, 0, board, [16, 23]).apply(&sow(5)).unwrap();
    assert_eq!(seeds(&s), (vec![0; 12], vec![25, 23]));
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn oware_must_feed_a_starving_opponent() {
    let g = game(OWARE, &Variant::default());
    // Seat 1 has just played its last seed over to seat 0: only houses that reach row 1 are legal.
    let s = oware(&g, 1, [0, 5, 1, 0, 1, 1, 0, 0, 0, 0, 0, 1], [20, 19]);
    let s = s.apply(&sow(5)).unwrap();
    assert_eq!(seeds(&s).0, [1, 5, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0]);
    assert_eq!(s.legal_moves(), [sow(1), sow(5)]);
    // Nothing reaches: the game ends and seat 0 takes the seeds on its side.
    let s = oware(&g, 1, [0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1], [22, 23]);
    let s = s.apply(&sow(5)).unwrap();
    assert_eq!(seeds(&s), (vec![0; 12], vec![25, 23]));
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn oware_ends_at_25_at_24_all_and_at_the_quiet_limit() {
    let g = game(OWARE, &Variant::default());
    let s = oware(&g, 0, [0, 0, 0, 0, 0, 1, 1, 9, 0, 0, 0, 0], [23, 14]);
    let s = s.apply(&sow(5)).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    assert_eq!(seeds(&s).1, [25, 14]);

    let s = oware(&g, 1, [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [22, 24]);
    let s = s.apply(&sow(5)).unwrap();
    assert_eq!(seeds(&s).1, [24, 24]);
    assert_eq!(s.outcome(), Some(Outcome::Draw));

    let g = game(OWARE, &Variant::default().with_param("quiet_limit", 10));
    let mut s = oware(&g, 0, [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0], [23, 23]);
    let mut n = 0;
    while !s.is_terminal() {
        s = s.apply(&s.legal_moves()[0]).unwrap();
        n += 1;
    }
    assert_eq!((n, s.outcome()), (10, Some(Outcome::Draw)));
}

#[test]
fn breakthrough_wins_by_reaching_the_far_row_or_taking_everything() {
    let g = Game::new(&breakthrough_6(), &Variant::default()).unwrap();
    let rows = ["......", "..o...", "......", "......", "x.x...", ".o.o.."];
    let s = position(&g, 0, "man", &rows);
    // A man blocked straight ahead cannot capture there; diagonals capture.
    assert_eq!(
        sorted(s.legal_moves()),
        sorted(vec![
            step(24, 1),
            step(24, 2),
            step(26, 0),
            step(26, 1),
            step(26, 2)
        ])
    );
    let end = s.apply(&step(24, 1)).unwrap();
    assert_eq!(end.outcome(), Some(Outcome::Winner(0)));
    let up = position(&g, 1, "man", &rows).apply(&step(8, 4)).unwrap();
    assert_eq!(up.outcome(), Some(Outcome::Winner(1)));

    let s = position(
        &g,
        0,
        "man",
        &["......", "......", "..x...", "...o..", "......", "......"],
    );
    let s = s.apply(&step(14, 2)).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    assert_eq!(count(&s, 1), 0);
    // Straight ahead is blocked by an opposing man.
    let s = position(
        &g,
        0,
        "man",
        &["......", "......", "..x...", "..o...", "......", "......"],
    );
    assert_eq!(s.legal_moves(), [step(14, 0), step(14, 2)]);
}

fn fox_position(g: &Game, current: u8, fox: usize, hounds: [usize; 4]) -> State {
    let mut snap = State::new(g, 0, 2).unwrap().snapshot();
    snap.current_player = Some(current);
    snap.board.cells = vec![None; 64];
    let view = |piece: &str, owner| {
        Some(CellView {
            piece: piece.into(),
            owner,
        })
    };
    snap.board.cells[fox] = view("fox", 0);
    for h in hounds {
        snap.board.cells[h] = view("hound", 1);
    }
    State::restore(g, &snap).unwrap()
}

#[test]
fn fox_and_hounds_every_way_to_win() {
    let g = game(FOX, &Variant::default());
    // The fox reaches the top row.
    let s = fox_position(&g, 0, 10, [33, 35, 37, 39]);
    let s = s.apply(&step(10, 2)).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    // The fox in the corner (56) is shut in by a hound on its only neighbour.
    let s = fox_position(&g, 1, 56, [40, 42, 44, 46]);
    let s = s.apply(&step(40, 0)).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(1)));
    // Hounds that have run out of moves lose.
    let s = fox_position(&g, 0, 33, [56, 58, 60, 62]);
    let s = s.apply(&step(33, 0)).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    // Hounds never go back, whoever asks.
    let s = fox_position(&g, 1, 56, [10, 12, 14, 3]);
    assert!(s.apply(&step(10, 2)).is_err() && s.apply(&step(10, 3)).is_err());
}

// ---------------------------------------------------------------------------------------------
// Invariants over random playouts
// ---------------------------------------------------------------------------------------------

/// Plays a random game, checking `inv` and the JSON round trip on every state, then replays it
/// and round-trips it through GMN.
fn playout(spec: &RuleSpec, v: &Variant, seed: u64, max: usize, inv: impl Fn(&State)) -> State {
    let g = Game::new(spec, v).unwrap();
    let mut s = State::new(&g, seed, 2).unwrap();
    let mut rng = bot_rng(seed);
    let mut moves = Vec::new();
    loop {
        inv(&s);
        assert_eq!(State::from_json(&g, &s.to_json()).unwrap(), s);
        let legal = s.legal_moves();
        if s.is_terminal() {
            assert!(legal.is_empty());
            break;
        }
        assert!(!legal.is_empty(), "non-terminal state without moves");
        let mv = legal[uniform_index(&mut rng, legal.len())];
        s = s.apply(&mv).unwrap();
        moves.push(mv);
        assert!(moves.len() <= max, "game does not terminate");
    }
    let record = GameRecord::new(&s, moves).unwrap();
    assert_eq!(replay(&g, &record).unwrap(), s);
    let text = encode(spec, &record, &EncodeOptions::default()).unwrap();
    assert_eq!(decode(spec, &text).unwrap().record().unwrap(), record);
    s
}

fn spec(text: &str) -> RuleSpec {
    serde_json::from_str(text).unwrap()
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(24))]

    #[test]
    fn co_ganh_terminates_and_keeps_sixteen_pieces(must_open in 0i64..=1, seed in any::<u64>()) {
        let v = Variant::default().with_param("must_open", must_open);
        playout(&spec(CO_GANH), &v, seed, 400, |s| {
            assert_eq!(count(s, 0) + count(s, 1), 16);
            // Trapped groups change colour, so the player to move is never stuck.
            assert!(s.is_terminal() || !s.legal_moves().is_empty());
        });
    }

    #[test]
    fn oware_terminates_and_keeps_every_seed(slam in 0i64..=1, limit in 10i64..=100, seed in any::<u64>()) {
        let v = Variant::default().with_param("grand_slam", slam).with_param("quiet_limit", limit);
        let end = playout(&spec(OWARE), &v, seed, 25 * limit as usize, |s| {
            let (b, score) = seeds(s);
            assert_eq!(b.iter().sum::<i64>() + score.iter().sum::<i64>(), 48);
            assert!(b.iter().all(|&n| n >= 0));
        });
        let score = seeds(&end).1;
        let want = match score[0].cmp(&score[1]) {
            std::cmp::Ordering::Greater => Outcome::Winner(0),
            std::cmp::Ordering::Less => Outcome::Winner(1),
            std::cmp::Ordering::Equal => Outcome::Draw,
        };
        prop_assert_eq!(end.outcome(), Some(want));
    }

    #[test]
    fn breakthrough_terminates_without_draws(small in any::<bool>(), seed in any::<u64>()) {
        let (s, men, max) = if small { (breakthrough_6(), 12, 24 * 4) } else { (spec(BREAKTHROUGH), 16, 32 * 6) };
        let end = playout(&s, &Variant::default(), seed, max, |s| {
            assert!(count(s, 0) <= men && count(s, 1) <= men);
        });
        prop_assert!(matches!(end.outcome(), Some(Outcome::Winner(_))));
    }

    #[test]
    fn fox_and_hounds_terminates_without_draws(start in 0i64..=3, seed in any::<u64>()) {
        let v = Variant::default().with_param("fox_start", start);
        // At most 28 hound moves, one more fox move than hound moves.
        let end = playout(&spec(FOX), &v, seed, 57, |s| {
            assert_eq!((count(s, 0), count(s, 1)), (1, 4));
        });
        prop_assert!(matches!(end.outcome(), Some(Outcome::Winner(_))));
    }
}

#[test]
fn random_playouts_are_deterministic() {
    for text in [CO_GANH, OWARE, BREAKTHROUGH, FOX] {
        let g = game(text, &Variant::default());
        for seed in 0..3 {
            let a = random_playout(&g, seed, 2).unwrap();
            assert_eq!(a, random_playout(&g, seed, 2).unwrap());
        }
    }
}
