//! Alquerque, Fanorona, Fox and Geese, Bagh-chal and Tafl (`games/{alquerque,fanorona,
//! fox-and-geese,bagh-chal,tafl}`): games added with a spec only (ADR 0016). As in
//! `data_only_reference.rs`, every spec is played in lockstep with an independent implementation
//! written here from the prose rules: same legal moves, board and result at every step, and the
//! same perft counts.

use gm_core::notation::{EncodeOptions, decode, encode};
use gm_core::playout::{bot_rng, random_playout, uniform_index};
use gm_core::reftest::RefSuite;
use gm_core::state::CellView;
use gm_core::{Game, GameRecord, Move, Outcome, RuleSpec, State, Variant, replay};
use proptest::prelude::*;

const ALQUERQUE: &str = include_str!("../../../games/alquerque/spec.json");
const FANORONA: &str = include_str!("../../../games/fanorona/spec.json");
const GEESE: &str = include_str!("../../../games/fox-and-geese/spec.json");
const BAGH_CHAL: &str = include_str!("../../../games/bagh-chal/spec.json");
const TAFL: &str = include_str!("../../../games/tafl/spec.json");
const ALL: [(&str, &str); 5] = [
    ("alquerque", ALQUERQUE),
    ("fanorona", FANORONA),
    ("fox-and-geese", GEESE),
    ("bagh-chal", BAGH_CHAL),
    ("tafl", TAFL),
];

fn game(spec: &str) -> Game {
    Game::from_json(spec, &Variant::default()).unwrap()
}

fn mv(action: &str, from: i64, dir: i64) -> Move {
    Move::new(action, &[("from", from), ("dir", dir)]).unwrap()
}

fn place(cell: i64) -> Move {
    Move::new("place", &[("cell", cell)]).unwrap()
}

fn slide(from: i64, to: i64) -> Move {
    Move::new("move", &[("from", from), ("to", to)]).unwrap()
}

fn stop() -> Move {
    Move::new("stop", &[]).unwrap()
}

fn arg(m: &Move, name: &str) -> i64 {
    m.args
        .get(gm_core::Name::intern(name).unwrap())
        .expect("argument")
}

/// The board as letters: the first letter of the piece, upper case for seat 0; `.` empty.
fn letters(s: &State) -> String {
    (0..s.game().cell_count())
        .map(|c| match (s.cell_owner(c), s.cell_piece(c)) {
            (Some(o), Some(p)) => {
                let ch = p.chars().next().unwrap();
                if o == 0 { ch.to_ascii_uppercase() } else { ch }
            }
            _ => '.',
        })
        .collect()
}

/// A hand-built position in the letters of [`letters`] (spaces are ignored).
fn position(g: &Game, current: u8, rows: &str) -> State {
    let mut snap = State::new(g, 0, 2).unwrap().snapshot();
    let pieces = [
        "man", "goose", "fox", "goat", "tiger", "attacker", "defender", "king",
    ];
    // `g` is a goose or a goat, depending on the game.
    let goat = snap.vars.global.contains_key("hand");
    let text: Vec<char> = rows.chars().filter(|c| !c.is_whitespace()).collect();
    assert_eq!(text.len(), snap.board.cells.len());
    snap.current_player = Some(current);
    snap.board.cells = text
        .iter()
        .map(|c| {
            let name = pieces
                .iter()
                .find(|p| p.starts_with(c.to_ascii_lowercase()) && (**p != "goose" || !goat))?;
            Some(CellView {
                piece: (*name).into(),
                owner: u8::from(c.is_lowercase()),
            })
        })
        .collect();
    snap.history.clear();
    State::restore(g, &snap).unwrap()
}

fn with_var(g: &Game, s: &State, name: &str, value: i64) -> State {
    let mut snap = s.snapshot();
    *snap.vars.global.get_mut(name).unwrap() = value;
    State::restore(g, &snap).unwrap()
}

fn winner(s: &State) -> Option<u8> {
    match s.outcome() {
        Some(Outcome::Winner(w)) => Some(w),
        _ => None,
    }
}

// ---------------------------------------------------------------------------------------------
// Reference suites
// ---------------------------------------------------------------------------------------------

#[test]
fn reference_suites_pass() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../games");
    for (id, spec) in ALL {
        let path = root.join(id).join(format!("{id}.ref.json"));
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
    fn turn(&self) -> u8;
    fn moves(&self) -> Vec<Move>;
    fn play(&self, m: &Move) -> Self;
    fn board(&self) -> String;
    /// Draws by repetition or by the quiet limit are not modelled.
    fn winner(&self) -> Option<u8>;
}

fn sorted(v: Vec<Move>) -> Vec<String> {
    let mut v: Vec<String> = v.into_iter().map(|m| m.to_string()).collect();
    v.sort();
    v
}

/// A draw is allowed only at a third repetition or at the quiet limit.
fn hit_a_limit(s: &State, quiet: i64) -> bool {
    let snap = s.snapshot();
    let last = snap.history.last();
    let seen = snap.history.iter().filter(|k| Some(*k) == last).count();
    snap.vars.global["quiet"] >= quiet || seen >= 3
}

/// Plays at most `plies` random moves in lockstep; returns the winner, if any.
fn lockstep<M: Model>(start: State, model: M, seed: u64, quiet: i64, plies: u32) -> Option<u8> {
    let mut rng = bot_rng(seed);
    let (mut s, mut m) = (start, model);
    for _ in 0..plies {
        assert_eq!(letters(&s), m.board(), "seed {seed}");
        if s.is_terminal() {
            assert_eq!(winner(&s), m.winner(), "seed {seed}");
            assert!(
                m.winner().is_some() || hit_a_limit(&s, quiet),
                "seed {seed}"
            );
            return m.winner();
        }
        assert_eq!(m.winner(), None, "seed {seed}: only the model is over");
        assert_eq!(s.current_player(), Some(m.turn()), "seed {seed}");
        let legal = s.legal_moves();
        assert_eq!(sorted(legal.clone()), sorted(m.moves()), "seed {seed}");
        let pick = &legal[uniform_index(&mut rng, legal.len())];
        s = s.apply(pick).unwrap();
        m = m.play(pick);
    }
    None
}

/// Lockstep from the opening; returns how many games each seat won.
fn many<M: Model>(g: &Game, model: &M, seeds: u64, quiet: i64) -> [u64; 2] {
    let mut wins = [0; 2];
    for seed in 0..seeds {
        let s = State::new(g, seed, 2).unwrap();
        if let Some(w) = lockstep(s, model.clone(), seed, quiet, u32::MAX) {
            wins[w as usize] += 1;
        }
    }
    wins
}

fn same_perft<M: Model>(g: &Game, m: &M, depths: u32) -> Vec<u64> {
    fn engine(s: &State, d: u32) -> u64 {
        if d == 0 {
            return 1;
        }
        let next = s.legal_moves();
        next.iter()
            .map(|m| engine(&s.apply(m).unwrap(), d - 1))
            .sum()
    }
    fn model<M: Model>(m: &M, d: u32) -> u64 {
        if d == 0 {
            return 1;
        }
        if m.winner().is_some() {
            return 0;
        }
        m.moves().iter().map(|x| model(&m.play(x), d - 1)).sum()
    }
    let s = State::new(g, 0, 2).unwrap();
    (1..=depths)
        .map(|d| {
            let n = engine(&s, d);
            assert_eq!(n, model(m, d), "depth {d}");
            n
        })
        .collect()
}

/// Letters on a rectangle of `(row, col)` points.
#[derive(Clone)]
struct Grid {
    rows: i64,
    cols: i64,
    at: Vec<char>,
}

const EIGHT: [(i64, i64); 8] = [
    (0, 1),
    (1, 0),
    (1, 1),
    (1, -1),
    (0, -1),
    (-1, 0),
    (-1, -1),
    (-1, 1),
];

fn owner(c: char) -> Option<u8> {
    (c != '.' && c != ' ').then_some(u8::from(c.is_lowercase()))
}

impl Grid {
    fn new(rows: i64, cols: i64, text: &str) -> Grid {
        let at: Vec<char> = text.chars().collect();
        assert_eq!(at.len() as i64, rows * cols);
        Grid { rows, cols, at }
    }
    fn get(&self, r: i64, c: i64) -> Option<char> {
        ((0..self.rows).contains(&r) && (0..self.cols).contains(&c))
            .then(|| self.at[(r * self.cols + c) as usize])
    }
    fn rc(&self, cell: i64) -> (i64, i64) {
        (cell / self.cols, cell % self.cols)
    }
    fn men(&self, seat: u8) -> Vec<i64> {
        (0..self.at.len() as i64)
            .filter(|c| owner(self.at[*c as usize]) == Some(seat))
            .collect()
    }
    /// The board without the marks for places that are not part of it.
    fn text(&self) -> String {
        self.at
            .iter()
            .map(|c| if *c == ' ' { '.' } else { *c })
            .collect()
    }
    /// `k` steps from `cell` on the alquerque lines: diagonals leave only even points.
    fn line(&self, cell: i64, dir: i64, k: i64) -> Option<i64> {
        let ((r, c), (dr, dc)) = (self.rc(cell), EIGHT[dir as usize]);
        if dr * dc != 0 && (r + c) % 2 != 0 {
            return None;
        }
        self.get(r + dr * k, c + dc * k)?;
        Some((r + dr * k) * self.cols + c + dc * k)
    }
    fn on(&self, cell: Option<i64>) -> Option<char> {
        cell.map(|c| self.at[c as usize])
    }
}

/// Alquerque.
#[derive(Clone)]
struct Alquerque {
    b: Grid,
    turn: u8,
    chain: Option<i64>,
}

impl Alquerque {
    fn new() -> Alquerque {
        let b = Grid::new(5, 5, "MMMMMMMMMMMM.mmmmmmmmmmmm");
        Alquerque {
            b,
            turn: 0,
            chain: None,
        }
    }
    fn jumps(&self, from: i64) -> Vec<Move> {
        (0..8)
            .filter(|&d| {
                self.b.on(self.b.line(from, d, 1)).and_then(owner) == Some(1 - self.turn)
                    && self.b.on(self.b.line(from, d, 2)) == Some('.')
            })
            .map(|d| mv("jump", from, d))
            .collect()
    }
}

impl Model for Alquerque {
    fn turn(&self) -> u8 {
        self.turn
    }
    fn moves(&self) -> Vec<Move> {
        if let Some(c) = self.chain {
            return self.jumps(c);
        }
        let men = self.b.men(self.turn);
        let jumps: Vec<Move> = men.iter().flat_map(|&c| self.jumps(c)).collect();
        if !jumps.is_empty() {
            return jumps;
        }
        men.iter()
            .flat_map(|&c| (0..8).map(move |d| (c, d)))
            .filter(|&(c, d)| self.b.on(self.b.line(c, d, 1)) == Some('.'))
            .map(|(c, d)| mv("step", c, d))
            .collect()
    }
    fn play(&self, m: &Move) -> Alquerque {
        let (from, dir) = (arg(m, "from"), arg(m, "dir"));
        let jump = m.action.as_str() == "jump";
        let to = self.b.line(from, dir, if jump { 2 } else { 1 }).unwrap();
        let mut s = self.clone();
        s.b.at.swap(from as usize, to as usize);
        s.chain = None;
        if jump {
            s.b.at[self.b.line(from, dir, 1).unwrap() as usize] = '.';
            if !s.jumps(to).is_empty() {
                s.chain = Some(to);
                return s;
            }
        }
        s.turn = 1 - s.turn;
        s
    }
    fn board(&self) -> String {
        self.b.text()
    }
    fn winner(&self) -> Option<u8> {
        self.moves().is_empty().then_some(1 - self.turn)
    }
}

/// Fanorona.
#[derive(Clone)]
struct Fanorona {
    b: Grid,
    turn: u8,
    /// The capturing piece, its last direction and the points it has stood on this turn.
    chain: Option<(i64, i64, Vec<i64>)>,
}

impl Fanorona {
    fn new() -> Fanorona {
        let text = "mmmmmmmmmmmmmmmmmmmMmM.mMmMMMMMMMMMMMMMMMMMMM";
        // Middle row, left to right: black, white, black, white, empty, black, white, black, white.
        let b = Grid::new(5, 9, text);
        Fanorona {
            b,
            turn: 0,
            chain: None,
        }
    }
    /// The opposing pieces in a row starting `k` steps from `from` and going on in that sense.
    fn row(&self, from: i64, dir: i64, start: i64) -> Vec<i64> {
        (0..9)
            .map(|k| self.b.line(from, dir, start + start.signum() * k))
            .take_while(|c| self.b.on(*c).and_then(owner) == Some(1 - self.turn))
            .flatten()
            .collect()
    }
    fn captures(&self, from: i64, last: Option<i64>, seen: &[i64]) -> Vec<Move> {
        let mut out = Vec::new();
        for d in (0..8).filter(|d| Some(*d) != last) {
            let to = self.b.line(from, d, 1);
            if self.b.on(to) != Some('.') || seen.contains(&to.unwrap()) {
                continue;
            }
            if !self.row(from, d, 2).is_empty() {
                out.push(mv("approach", from, d));
            }
            if !self.row(from, d, -1).is_empty() {
                out.push(mv("withdraw", from, d));
            }
        }
        out
    }
}

impl Model for Fanorona {
    fn turn(&self) -> u8 {
        self.turn
    }
    fn moves(&self) -> Vec<Move> {
        if let Some((c, last, seen)) = &self.chain {
            let mut out = self.captures(*c, Some(*last), seen);
            out.push(stop());
            return out;
        }
        let men = self.b.men(self.turn);
        let takes: Vec<Move> = men
            .iter()
            .flat_map(|&c| self.captures(c, None, &[]))
            .collect();
        if !takes.is_empty() {
            return takes;
        }
        men.iter()
            .flat_map(|&c| (0..8).map(move |d| (c, d)))
            .filter(|&(c, d)| self.b.on(self.b.line(c, d, 1)) == Some('.'))
            .map(|(c, d)| mv("step", c, d))
            .collect()
    }
    fn play(&self, m: &Move) -> Fanorona {
        let mut s = self.clone();
        s.chain = None;
        s.turn = 1 - self.turn;
        if m.action.as_str() == "stop" {
            return s;
        }
        let (from, dir) = (arg(m, "from"), arg(m, "dir"));
        let to = self.b.line(from, dir, 1).unwrap();
        let taken = match m.action.as_str() {
            "approach" => self.row(from, dir, 2),
            "withdraw" => self.row(from, dir, -1),
            _ => vec![],
        };
        s.b.at.swap(from as usize, to as usize);
        for c in &taken {
            s.b.at[*c as usize] = '.';
        }
        if !taken.is_empty() {
            let mut seen = self.chain.clone().map_or(vec![from], |c| c.2);
            seen.push(to);
            let same = Fanorona {
                turn: self.turn,
                ..s.clone()
            };
            if !same.captures(to, Some(dir), &seen).is_empty() {
                return Fanorona {
                    chain: Some((to, dir, seen)),
                    ..same
                };
            }
        }
        s
    }
    fn board(&self) -> String {
        self.b.text()
    }
    fn winner(&self) -> Option<u8> {
        self.moves()
            .is_empty()
            .then_some(1 - self.turn)
            .or_else(|| (0..2).find(|seat| self.b.men(1 - seat).is_empty()))
    }
}

/// Fox and Geese: a cross of 33 points; blanks are places outside it.
#[derive(Clone)]
struct Geese {
    b: Grid,
    fox_turn: bool,
    chain: bool,
}

const FOUR: [(i64, i64); 4] = [(0, 1), (1, 0), (0, -1), (-1, 0)];

impl Geese {
    fn new() -> Geese {
        let text = "  GGG    GGG  GGGGGGG...f..........  ...    ...  ";
        let b = Grid::new(7, 7, text);
        Geese {
            b,
            fox_turn: false,
            chain: false,
        }
    }
    fn to(&self, from: i64, d: i64, k: i64) -> Option<char> {
        let ((r, c), (dr, dc)) = (self.b.rc(from), FOUR[d as usize]);
        self.b.get(r + k * dr, c + k * dc)
    }
    fn fox(&self) -> i64 {
        self.b.men(1)[0]
    }
    fn jumps(&self) -> Vec<Move> {
        let f = self.fox();
        (0..4)
            .filter(|&d| self.to(f, d, 1) == Some('G') && self.to(f, d, 2) == Some('.'))
            .map(|d| mv("jump", f, d))
            .collect()
    }
}

impl Model for Geese {
    fn turn(&self) -> u8 {
        self.fox_turn as u8
    }
    fn moves(&self) -> Vec<Move> {
        let mut out = if self.fox_turn { self.jumps() } else { vec![] };
        if self.chain {
            out.push(stop());
            return out;
        }
        let dirs = if self.fox_turn { 0..4 } else { 0..3 };
        for from in self.b.men(self.turn()) {
            for d in dirs.clone() {
                if self.to(from, d, 1) == Some('.') {
                    out.push(mv("step", from, d));
                }
            }
        }
        out
    }
    fn play(&self, m: &Move) -> Geese {
        let mut s = self.clone();
        (s.chain, s.fox_turn) = (false, !self.fox_turn);
        if m.action.as_str() == "stop" {
            return s;
        }
        let from = arg(m, "from");
        let (dr, dc) = FOUR[arg(m, "dir") as usize];
        let one = dr * 7 + dc;
        if m.action.as_str() == "jump" {
            s.b.at[(from + one) as usize] = '.';
            s.b.at.swap(from as usize, (from + 2 * one) as usize);
            if !s.jumps().is_empty() {
                (s.chain, s.fox_turn) = (true, true);
            }
        } else {
            s.b.at.swap(from as usize, (from + one) as usize);
        }
        s
    }
    fn board(&self) -> String {
        self.b.text()
    }
    fn winner(&self) -> Option<u8> {
        if self.b.men(0).len() < 4 {
            return Some(1);
        }
        self.moves().is_empty().then_some(1 - self.turn())
    }
}

/// Bagh-chal.
#[derive(Clone)]
struct BaghChal {
    b: Grid,
    turn: u8,
    hand: u32,
    eaten: u32,
}

impl BaghChal {
    fn new() -> BaghChal {
        let b = Grid::new(5, 5, "t...t...............t...t");
        BaghChal {
            b,
            turn: 0,
            hand: 20,
            eaten: 0,
        }
    }
}

impl Model for BaghChal {
    fn turn(&self) -> u8 {
        self.turn
    }
    fn moves(&self) -> Vec<Move> {
        if self.turn == 0 && self.hand > 0 {
            return (0..25)
                .filter(|c| self.b.at[*c as usize] == '.')
                .map(place)
                .collect();
        }
        let mut out = Vec::new();
        for from in self.b.men(self.turn) {
            for d in 0..8 {
                match self.b.on(self.b.line(from, d, 1)) {
                    Some('.') => out.push(mv("step", from, d)),
                    Some('G')
                        if self.turn == 1 && self.b.on(self.b.line(from, d, 2)) == Some('.') =>
                    {
                        out.push(mv("jump", from, d));
                    }
                    _ => {}
                }
            }
        }
        out
    }
    fn play(&self, m: &Move) -> BaghChal {
        let mut s = self.clone();
        s.turn = 1 - self.turn;
        if m.action.as_str() == "place" {
            s.b.at[arg(m, "cell") as usize] = 'G';
            s.hand -= 1;
            return s;
        }
        let (from, dir) = (arg(m, "from"), arg(m, "dir"));
        let next = self.b.line(from, dir, 1).unwrap() as usize;
        let mut to = next;
        if m.action.as_str() == "jump" {
            s.b.at[next] = '.';
            s.eaten += 1;
            to = self.b.line(from, dir, 2).unwrap() as usize;
        }
        s.b.at.swap(from as usize, to);
        s
    }
    fn board(&self) -> String {
        self.b.text()
    }
    fn winner(&self) -> Option<u8> {
        if self.eaten >= 5 {
            return Some(1);
        }
        self.moves().is_empty().then_some(1 - self.turn)
    }
}

/// Tafl on 11×11: `A` attackers, `d` defenders, `k` the king.
#[derive(Clone)]
struct Tafl {
    b: Grid,
    turn: u8,
    /// The square the last move ended on.
    last: Option<(i64, i64)>,
}

const THRONE: (i64, i64) = (5, 5);

fn corner((r, c): (i64, i64)) -> bool {
    r % 10 == 0 && c % 10 == 0
}

impl Tafl {
    fn new() -> Tafl {
        let rows = [
            "...AAAAA...",
            ".....A.....",
            "...........",
            "A....d....A",
            "A...ddd...A",
            "AA.ddkdd.AA",
            "A...ddd...A",
            "A....d....A",
            "...........",
            ".....A.....",
            "...AAAAA...",
        ];
        Tafl::from(&rows.concat(), 0)
    }
    fn from(text: &str, turn: u8) -> Tafl {
        let b = Grid::new(11, 11, text);
        Tafl {
            b,
            turn,
            last: None,
        }
    }
    fn king(&self) -> (i64, i64) {
        self.b
            .rc(self.b.at.iter().position(|c| *c == 'k').unwrap() as i64)
    }
    fn king_is_taken(&self) -> bool {
        let (r, c) = self.king();
        let sides = FOUR.map(|(dr, dc)| (r + dr, c + dc));
        self.last.is_some_and(|l| sides.contains(&l))
            && sides.iter().all(|&(r, c)| match self.b.get(r, c) {
                Some('A') => true,
                Some('.') => (r, c) == THRONE,
                _ => false,
            })
    }
    /// No defender or king can walk to the edge around the attackers.
    fn is_surrounded(&self) -> bool {
        let mut seen = [false; 121];
        let mut todo = self.b.men(1);
        while let Some(x) = todo.pop() {
            if std::mem::replace(&mut seen[x as usize], true) {
                continue;
            }
            let (r, c) = self.b.rc(x);
            if r % 10 == 0 || c % 10 == 0 {
                return false;
            }
            for (dr, dc) in FOUR {
                if self.b.get(r + dr, c + dc) != Some('A') {
                    todo.push((r + dr) * 11 + c + dc);
                }
            }
        }
        true
    }
}

impl Model for Tafl {
    fn turn(&self) -> u8 {
        self.turn
    }
    fn moves(&self) -> Vec<Move> {
        let mut out = Vec::new();
        for from in self.b.men(self.turn) {
            let (r, c) = self.b.rc(from);
            let king = self.b.at[from as usize] == 'k';
            for (dr, dc) in FOUR {
                let mut k = 1;
                while self.b.get(r + dr * k, c + dc * k) == Some('.') {
                    let to = (r + dr * k, c + dc * k);
                    if king || !(corner(to) || to == THRONE) {
                        out.push(slide(from, to.0 * 11 + to.1));
                    }
                    k += 1;
                }
            }
        }
        out
    }
    fn play(&self, m: &Move) -> Tafl {
        let (from, to) = (arg(m, "from"), arg(m, "to"));
        let mut s = self.clone();
        s.b.at.swap(from as usize, to as usize);
        let (r, c) = self.b.rc(to);
        let after = s.b.clone();
        for (dr, dc) in FOUR {
            let Some(victim) = after.get(r + dr, c + dc) else {
                continue;
            };
            if owner(victim) != Some(1 - self.turn) || victim == 'k' {
                continue;
            }
            let far = (r + 2 * dr, c + 2 * dc);
            let hostile = after.get(far.0, far.1).is_some_and(|x| {
                owner(x) == Some(self.turn) || corner(far) || (far == THRONE && x == '.')
            });
            if hostile {
                s.b.at[((r + dr) * 11 + c + dc) as usize] = '.';
            }
        }
        (s.turn, s.last) = (1 - self.turn, Some((r, c)));
        s
    }
    fn board(&self) -> String {
        self.b.text()
    }
    fn winner(&self) -> Option<u8> {
        if corner(self.king()) {
            return Some(1);
        }
        if self.turn == 1 && self.last.is_some() && (self.king_is_taken() || self.is_surrounded()) {
            return Some(0);
        }
        self.moves().is_empty().then_some(1 - self.turn)
    }
}

#[test]
fn alquerque_agrees_with_an_independent_implementation() {
    let g = game(ALQUERQUE);
    let wins = many(&g, &Alquerque::new(), 150, 60);
    assert!(wins[0] > 20 && wins[1] > 20, "{wins:?}");
    assert_eq!(same_perft(&g, &Alquerque::new(), 5)[0], 4);
}

#[test]
fn fanorona_agrees_with_an_independent_implementation() {
    let g = game(FANORONA);
    let wins = many(&g, &Fanorona::new(), 150, 60);
    assert!(wins[0] > 20 && wins[1] > 20, "{wins:?}");
    assert_eq!(same_perft(&g, &Fanorona::new(), 4)[0], 5);
}

#[test]
fn fox_and_geese_agrees_with_an_independent_implementation() {
    let g = game(GEESE);
    let wins = many(&g, &Geese::new(), 80, 60);
    assert!(wins[1] > 10, "{wins:?}");
    same_perft(&g, &Geese::new(), 5);
}

#[test]
fn bagh_chal_agrees_with_an_independent_implementation() {
    let g = game(BAGH_CHAL);
    let wins = many(&g, &BaghChal::new(), 300, 100);
    assert!(wins[0] > 0 && wins[1] > 100, "{wins:?}");
    assert_eq!(same_perft(&g, &BaghChal::new(), 3)[0], 21);
}

#[test]
fn tafl_agrees_with_an_independent_implementation() {
    let g = game(TAFL);
    many(&g, &Tafl::new(), 25, 100);
    assert_eq!(same_perft(&g, &Tafl::new(), 2)[0], 116);
}

/// Random openings of Tafl almost never end in a capture of the king or in a full encirclement,
/// so this test starts from random crowded positions.
#[test]
fn tafl_endings_agree_from_random_positions() {
    let g = game(TAFL);
    let mut wins = [0; 2];
    for seed in 0..1000 {
        let mut rng = bot_rng(seed);
        let mut pick = |n: usize| uniform_index(&mut rng, n);
        let mut at = vec!['.'; 121];
        let king = (2 + pick(7)) * 11 + 2 + pick(7);
        at[king] = 'k';
        // A loose ring around the king, then a few pieces anywhere.
        for r in -2i64..=2 {
            for c in -2i64..=2 {
                let x = king as i64 + 11 * r + c;
                let ring = r.abs() + c.abs() == 2 || (r == 0 && c.abs() == 1);
                if ring && pick(10) < 8 {
                    at[x as usize] = 'A';
                }
            }
        }
        for ch in ['A', 'A', 'A', 'A', 'A', 'A', 'd', 'd'] {
            let x = pick(121);
            if at[x] == '.' {
                at[x] = ch;
            }
        }
        for x in [0, 10, 110, 120] {
            at[x] = '.';
        }
        if at[60] != 'k' {
            at[60] = '.';
        }
        let text: String = at.iter().collect();
        let model = Tafl::from(&text, 0);
        // Positions already over before the first move cannot arise in play.
        let over = model.is_surrounded() || model.moves().is_empty() || {
            let (r, c) = model.king();
            FOUR.iter()
                .all(|(dr, dc)| model.b.get(r + dr, c + dc) == Some('A'))
        };
        if over {
            continue;
        }
        if let Some(w) = lockstep(position(&g, 0, &text), model, seed, 100, 12) {
            wins[w as usize] += 1;
        }
    }
    assert!(wins[0] >= 10 && wins[1] >= 10, "{wins:?}");
}

// ---------------------------------------------------------------------------------------------
// Hand-built positions
// ---------------------------------------------------------------------------------------------

#[test]
fn alquerque_must_capture_and_must_go_on() {
    let g = game(ALQUERQUE);
    // The man on (0,0) takes (1,1), then from (2,2) may choose (3,3) or (2,3); (4,0) must wait.
    let s = position(&g, 0, "M.... .m... ...m. ...m. M....");
    assert_eq!(s.legal_moves(), [mv("jump", 0, 2)]);
    let s = s.apply(&mv("jump", 0, 2)).unwrap();
    assert_eq!(s.current_player(), Some(0));
    assert_eq!(
        sorted(s.legal_moves()),
        sorted(vec![mv("jump", 12, 0), mv("jump", 12, 2)])
    );
    let s = s.apply(&mv("jump", 12, 2)).unwrap();
    assert_eq!(letters(&s), ".............m......M...M");
    assert_eq!(s.current_player(), Some(1));
}

#[test]
fn alquerque_odd_points_have_no_diagonals_and_no_moves_loses() {
    let g = game(ALQUERQUE);
    // (1,2) is odd: the man on it cannot jump the one on (2,3).
    let s = position(&g, 0, "..... ..M.. ...m. ..... .....");
    assert_eq!(s.legal_moves().len(), 4);
    assert!(s.apply(&mv("jump", 7, 2)).is_err());
    // The white man in the corner loses its last way out: every line is blocked two deep.
    let s = position(&g, 0, "mMM.. MM... M..M. ..... .....");
    let s = s.apply(&mv("step", 13, 4)).unwrap();
    assert_eq!(winner(&s), Some(0));
}

#[test]
fn fanorona_takes_the_whole_row_by_approach_or_withdrawal() {
    let g = game(FANORONA);
    let s = position(
        &g,
        0,
        ".........  .........  .mM.mm.mm  .........  .........",
    );
    let to_right = [mv("approach", 20, 0), mv("withdraw", 20, 0)];
    assert_eq!(sorted(s.legal_moves()), sorted(to_right.to_vec()));
    let a = s.apply(&to_right[0]).unwrap();
    assert_eq!(&letters(&a)[18..27], ".m.M...mm", "the gap ends the row");
    let w = s.apply(&to_right[1]).unwrap();
    assert_eq!(&letters(&w)[18..27], "...Mmm.mm");
    assert_eq!((a.current_player(), w.current_player()), (Some(1), Some(1)));
}

#[test]
fn fanorona_chain_never_revisits_or_repeats_a_direction() {
    let g = game(FANORONA);
    // (2,0) goes right and takes (2,2). From (2,1), going on right would take (2,4)? No: the
    // piece must turn. Up takes (0,1); back left would withdraw from (2,2), already gone.
    let s = position(
        &g,
        0,
        ".m.......  .........  M.m.m....  .........  ........m",
    );
    let s = s.apply(&mv("approach", 18, 0)).unwrap();
    assert_eq!(s.current_player(), Some(0));
    assert_eq!(
        sorted(s.legal_moves()),
        sorted(vec![mv("approach", 19, 5), stop()])
    );
    let done = s.apply(&stop()).unwrap();
    assert_eq!(done.current_player(), Some(1));

    // Withdrawing from (2,0) back onto the starting point is not offered.
    let s = position(
        &g,
        0,
        "m........  .........  .Mm.m....  .........  ........m",
    );
    let first = s.apply(&mv("withdraw", 19, 4)).unwrap();
    assert!(
        first
            .legal_moves()
            .iter()
            .all(|m| *m != mv("approach", 18, 0))
    );
}

#[test]
fn fox_and_geese_endings() {
    let g = game(GEESE);
    // Fourth goose shuts the fox in at the tip of the lower arm.
    let s = position(
        &g,
        0,
        ".......  .......  .......  .......  ..G.G..  ..GGG..  ..GfG..",
    );
    assert!(!s.is_terminal());
    // (5,3) blocks above but the jump to (4,3) is open; a goose steps there.
    let s = s.apply(&mv("step", 30, 0)).unwrap();
    assert_eq!(winner(&s), Some(0));

    // Eating down to three geese wins for the fox; the jump is optional before that.
    let s = position(
        &g,
        1,
        "..G....  ....G..  ...G...  ...f...  .......  ..G....  .......",
    );
    assert_eq!(s.legal_moves().len(), 4);
    let s = s.apply(&mv("jump", 24, 3)).unwrap();
    assert_eq!(winner(&s), Some(1));
}

#[test]
fn bagh_chal_endings() {
    let g = game(BAGH_CHAL);
    let s = position(&g, 1, "tG..t ..... ..... ..... t...t");
    let four = with_var(&g, &s, "captured", 4);
    let end = four.apply(&mv("jump", 0, 0)).unwrap();
    assert_eq!(winner(&end), Some(1));
    // Goats may not move while any is still in hand.
    let s = position(&g, 0, "tG..t ..... ..... ..... t...t");
    assert!(s.legal_moves().iter().all(|m| m.action.as_str() == "place"));
    // All in: the last goat traps the four tigers.
    let s = position(&g, 0, "ttGGG ttGGG GGGGG GGGGG GGGG.");
    let s = with_var(&g, &s, "hand", 0);
    let end = s.apply(&mv("step", 23, 0)).unwrap();
    assert_eq!(winner(&end), Some(0));
}

fn tafl_board(rows: [&str; 11]) -> String {
    rows.concat()
}

#[test]
fn tafl_captures_against_men_corners_and_the_empty_throne() {
    let g = game(TAFL);
    let rows = tafl_board([
        ".d..A......",
        "...........",
        "...........",
        ".....k.....",
        "...........",
        ".......d..A",
        "...........",
        "...A.......",
        "...d.......",
        "...........",
        "...A.......",
    ]);
    // Against the corner (0,0).
    let s = position(&g, 0, &rows).apply(&slide(4, 2)).unwrap();
    assert_eq!(s.cell_owner(1), None);
    // Between two attackers.
    let s = position(&g, 0, &rows).apply(&slide(113, 102)).unwrap();
    assert_eq!(s.cell_owner(91), None);
    // (5,7) is two squares from the throne: nothing hostile behind it.
    let s = position(&g, 0, &rows).apply(&slide(65, 63)).unwrap();
    assert_eq!(s.cell_owner(62), Some(1));
    // Next to the empty throne it falls; with the king at home it does not.
    let near = rows.replacen("...d..A", "..d...A", 1);
    let near = near.replacen("d......A", "d.....A.", 0);
    let s = position(&g, 0, &near).apply(&slide(65, 62)).unwrap();
    assert_eq!(s.cell_owner(61), None);
}

#[test]
fn tafl_walking_between_two_enemies_is_safe() {
    let g = game(TAFL);
    let rows = tafl_board([
        "...........",
        "...........",
        "..A.A......",
        ".....k.....",
        "...........",
        "...........",
        "...........",
        "...d.......",
        "...........",
        "..........A",
        "...........",
    ]);
    let s = position(&g, 1, &rows).apply(&slide(80, 25)).unwrap();
    assert_eq!(s.cell_owner(25), Some(1));
    let s = s.apply(&slide(109, 98)).unwrap();
    assert_eq!(
        s.cell_owner(25),
        Some(1),
        "only the piece that moves captures"
    );
}

#[test]
fn tafl_king_needs_four_attackers_or_three_and_the_throne() {
    let g = game(TAFL);
    let open = tafl_board([
        "...........",
        "..A........",
        ".AkA.......",
        "...........",
        "..A........",
        "...........",
        "...........",
        "...........",
        "......d....",
        "...........",
        "...........",
    ]);
    let s = position(&g, 0, &open).apply(&slide(46, 35)).unwrap();
    assert_eq!(winner(&s), Some(0));
    let throne = tafl_board([
        "...........",
        "...........",
        "...........",
        ".....A.....",
        "....Ak.A...",
        "...........",
        "...........",
        "...........",
        "......d....",
        "...........",
        "...........",
    ]);
    let s = position(&g, 0, &throne).apply(&slide(51, 50)).unwrap();
    assert_eq!(winner(&s), Some(0));
    // On the edge three attackers are not enough.
    let edge = tafl_board([
        "....Ak.A...",
        ".....A.....",
        "...........",
        "...........",
        "...........",
        "...........",
        "...........",
        "...........",
        "......d....",
        "...........",
        "...........",
    ]);
    let s = position(&g, 0, &edge).apply(&slide(7, 6)).unwrap();
    assert!(!s.is_terminal());
}

/// The scratch variables of a spec must not hide a repeated position.
#[test]
fn a_third_repetition_draws() {
    let shuffles: [(&str, &str, u8, [Move; 4]); 5] = [
        (
            ALQUERQUE,
            "M.... ..... ..... ..... ....m",
            0,
            [
                mv("step", 0, 0),
                mv("step", 24, 4),
                mv("step", 1, 4),
                mv("step", 23, 0),
            ],
        ),
        (
            FANORONA,
            "M........ ......... ......... ......... ........m",
            0,
            [
                mv("step", 0, 0),
                mv("step", 44, 4),
                mv("step", 1, 4),
                mv("step", 43, 0),
            ],
        ),
        (
            GEESE,
            ".GG....  .......  G.....G  .......  .......  .......  ....f..",
            0,
            [
                mv("step", 14, 0),
                mv("step", 46, 3),
                mv("step", 15, 2),
                mv("step", 39, 1),
            ],
        ),
        (
            BAGH_CHAL,
            "G.... ..... ..... ..... ....t",
            0,
            [
                mv("step", 0, 0),
                mv("step", 24, 4),
                mv("step", 1, 4),
                mv("step", 23, 0),
            ],
        ),
        (
            TAFL,
            ".A......... ........... ........... ........... ........... .....k..... \
             ........... ........... ........... ........... ...........",
            0,
            [slide(1, 2), slide(60, 61), slide(2, 1), slide(61, 60)],
        ),
    ];
    for (n, (spec, rows, turn, cycle)) in shuffles.into_iter().enumerate() {
        let g = game(spec);
        let mut s = position(&g, turn, rows);
        if n == 3 {
            s = with_var(&g, &s, "hand", 0);
        }
        let start = letters(&s);
        let mut played = 0;
        while !s.is_terminal() {
            s = s.apply(&cycle[played % 4]).unwrap();
            played += 1;
            assert!(played <= 12, "game {n}: no draw by repetition");
        }
        assert_eq!(s.outcome(), Some(Outcome::Draw), "game {n}");
        assert!(letters(&s) == start || played % 4 != 0);
    }
}

// ---------------------------------------------------------------------------------------------
// Invariants over random playouts
// ---------------------------------------------------------------------------------------------

proptest! {
    #![proptest_config(ProptestConfig::with_cases(20))]

    /// Every random game ends, stays serialisable and survives GMN, whatever the quiet limit.
    #[test]
    fn random_games_terminate_and_round_trip(which in 0usize..5, quiet in 10i64..=60, seed in any::<u64>()) {
        let spec: RuleSpec = serde_json::from_str(ALL[which].1).unwrap();
        let v = Variant::default().with_param("quiet_limit", quiet);
        let g = Game::new(&spec, &v).unwrap();
        let mut s = State::new(&g, seed, 2).unwrap();
        let mut rng = bot_rng(seed);
        let mut moves = Vec::new();
        while !s.is_terminal() {
            prop_assert_eq!(&State::from_json(&g, &s.to_json()).unwrap(), &s);
            let legal = s.legal_moves();
            prop_assert!(!legal.is_empty());
            let m = legal[uniform_index(&mut rng, legal.len())];
            s = s.apply(&m).unwrap();
            moves.push(m);
            prop_assert!(moves.len() < 5000);
        }
        let record = GameRecord::new(&s, moves).unwrap();
        prop_assert_eq!(&replay(&g, &record).unwrap(), &s);
        let text = encode(&spec, &record, &EncodeOptions::default()).unwrap();
        prop_assert_eq!(decode(&spec, &text).unwrap().record().unwrap(), record);
    }
}

#[test]
fn random_playouts_are_deterministic() {
    for (_, text) in ALL {
        let g = game(text);
        let a = random_playout(&g, 7, 2).unwrap();
        assert_eq!(a, random_playout(&g, 7, 2).unwrap());
    }
}
