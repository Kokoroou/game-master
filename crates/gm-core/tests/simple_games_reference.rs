//! Nim, Congkak, Snakes and Ladders, the Royal Game of Ur and the Game of the Goose: games added
//! with a spec only. Besides the reference suites, random games are played in lockstep with small
//! models written here from the prose rules, for every preset and number of players.

use gm_core::builtin::builtin_spec;
use gm_core::playout::{bot_rng, uniform_index};
use gm_core::reftest::RefSuite;
use gm_core::{Game, Move, Name, Outcome, RuleSpec, State, Variant};

const IDS: [&str; 5] = [
    "nim",
    "congkak",
    "snakes-and-ladders",
    "royal-game-of-ur",
    "game-of-the-goose",
];

/// Far above the longest game seen; a random game that gets here does not end.
const MAX_MOVES: usize = 20_000;

fn arg(m: &Move, name: &str) -> usize {
    let v = m.args.get(Name::intern(name).unwrap()).expect("argument");
    usize::try_from(v).unwrap()
}

fn array(s: &State, name: &str) -> Vec<i64> {
    let snap: serde_json::Value = serde_json::from_str(&s.to_json()).unwrap();
    serde_json::from_value(snap["vars"]["arrays"][name].clone()).unwrap()
}

/// Progress of every track piece, by seat then index.
fn progress(s: &State) -> Vec<Vec<i64>> {
    let snap: serde_json::Value = serde_json::from_str(&s.to_json()).unwrap();
    let mut out = vec![Vec::new(); s.players() as usize];
    for p in snap["pieces"].as_array().unwrap() {
        out[p["owner"].as_u64().unwrap() as usize].push(p["progress"].as_i64().unwrap());
    }
    out
}

fn winner(s: &State) -> Option<Option<usize>> {
    s.outcome().map(|o| match o {
        Outcome::Winner(w) => Some(w as usize),
        Outcome::Draw => None,
    })
}

/// Plays random games of every preset; `check` sees each position with the moves so far.
fn random_games(id: &str, seeds: u64, mut game: impl FnMut(&Game, &[(State, Move)], &State)) {
    let json = builtin_spec(id).unwrap();
    let spec: RuleSpec = serde_json::from_str(json).unwrap();
    for preset in spec.presets.keys() {
        let g = Game::from_json(json, &Variant::preset(preset)).unwrap();
        for players in spec.players.min..=spec.players.max {
            for seed in 0..seeds {
                let mut rng = bot_rng(seed);
                let mut s = State::new(&g, seed, players).unwrap();
                let mut log = Vec::new();
                while !s.is_terminal() {
                    assert!(
                        log.len() < MAX_MOVES,
                        "{id} {preset}: seed {seed} never ends"
                    );
                    let m = s.sample_chance().unwrap_or_else(|| {
                        let legal = s.legal_moves();
                        legal[uniform_index(&mut rng, legal.len())]
                    });
                    let next = s.apply(&m).unwrap();
                    log.push((s, m));
                    s = next;
                }
                game(&g, &log, &s);
            }
        }
    }
}

#[test]
fn reference_suites_pass() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../games");
    for id in IDS {
        let path = root.join(id).join(format!("{id}.ref.json"));
        let suite = RefSuite::from_json(&std::fs::read_to_string(path).unwrap()).unwrap();
        assert_eq!((suite.variant.as_str(), suite.base.as_str()), (id, id));
        let r = suite.run(&serde_json::from_str(builtin_spec(id).unwrap()).unwrap());
        assert!(r.ok(), "{id}: {:?}", r.failed);
    }
}

#[test]
fn nim_matches_the_model() {
    random_games("nim", 30, |g, log, end| {
        let mut heaps = array(&log[0].0, "heaps");
        for (i, (s, m)) in log.iter().enumerate() {
            assert_eq!(array(s, "heaps"), heaps);
            assert_eq!(s.legal_moves().len() as i64, heaps.iter().sum::<i64>());
            assert_eq!(s.current_player(), Some((i % 2) as u8));
            heaps[arg(m, "heap")] -= arg(m, "count") as i64;
        }
        assert!(heaps.iter().all(|&h| h == 0));
        let last = (log.len() + 1) % 2;
        let misere = g.params()["misere"] == 1;
        assert_eq!(
            winner(end),
            Some(Some(if misere { 1 - last } else { last }))
        );
    });
}

/// Congkak on two rows and two stores, one seed at a time.
struct Congkak {
    rows: [Vec<i64>; 2],
    stores: [i64; 2],
    turn: usize,
}

impl Congkak {
    fn play(&mut self, pit: usize) {
        let (me, n) = (self.turn, self.rows[0].len());
        let (mut side, mut at) = (me, pit);
        let mut hand = std::mem::take(&mut self.rows[me][pit]);
        let again = loop {
            // The next place: along the row, then the mover's own store, then the other row.
            at += 1;
            if at == n && side == me {
                self.stores[me] += 1;
                hand -= 1;
                if hand == 0 {
                    break true;
                }
                continue;
            }
            if at >= n {
                (side, at) = (1 - side, 0);
            }
            self.rows[side][at] += 1;
            hand -= 1;
            if hand > 0 {
                continue;
            }
            if self.rows[side][at] > 1 {
                hand = std::mem::take(&mut self.rows[side][at]);
                continue;
            }
            if side == me {
                self.stores[me] += 1 + std::mem::take(&mut self.rows[1 - me][n - 1 - at]);
                self.rows[me][at] = 0;
            }
            break false;
        };
        if !again {
            self.turn = 1 - me;
        }
        if self.rows.iter().any(|r| r.iter().all(|&x| x == 0)) {
            for p in 0..2 {
                self.stores[p] += self.rows[p].iter_mut().map(std::mem::take).sum::<i64>();
            }
        }
    }

    fn board(&self) -> Vec<i64> {
        let side = |p: usize| [self.rows[p].clone(), vec![self.stores[p]]].concat();
        [side(0), side(1)].concat()
    }
}

#[test]
fn congkak_matches_the_model() {
    random_games("congkak", 30, |g, log, end| {
        let (n, seeds) = (g.params()["pits"] as usize, g.params()["seeds"]);
        let mut c = Congkak {
            rows: [vec![seeds; n], vec![seeds; n]],
            stores: [0, 0],
            turn: 0,
        };
        for (s, m) in log {
            assert_eq!(array(s, "board"), c.board());
            assert_eq!(s.current_player(), Some(c.turn as u8));
            c.play(arg(m, "pit"));
        }
        assert_eq!(array(end, "board"), c.board());
        assert_eq!(c.stores[0] + c.stores[1], 2 * n as i64 * seeds);
        let want = match c.stores[0].cmp(&c.stores[1]) {
            std::cmp::Ordering::Greater => Some(0),
            std::cmp::Ordering::Less => Some(1),
            std::cmp::Ordering::Equal => None,
        };
        assert_eq!(winner(end), Some(want));
    });
}

/// Dice of one `roll`: the faces that follow move `i` of the log.
fn faces(log: &[(State, Move)], i: usize, dice: usize) -> Vec<i64> {
    (1..=dice)
        .map(|k| arg(&log[i + k].1, "outcome") as i64 + 1)
        .collect()
}

#[test]
fn snakes_and_ladders_matches_the_model() {
    // Square to square, as drawn on the board.
    let links = [
        [3, 22],
        [8, 30],
        [17, 45],
        [26, 56],
        [40, 59],
        [50, 69],
        [63, 82],
        [72, 91],
        [27, 5],
        [35, 14],
        [48, 12],
        [54, 33],
        [66, 37],
        [79, 44],
        [88, 53],
        [94, 68],
        [98, 61],
    ];
    random_games("snakes-and-ladders", 12, |g, log, end| {
        let players = end.players() as usize;
        let (mut at, mut turn) = (vec![0i64; players], 0);
        for i in (0..log.len()).step_by(2) {
            let (s, m) = &log[i];
            assert_eq!(m.action.as_str(), "roll");
            assert_eq!(s.current_player(), Some(turn as u8));
            assert_eq!(
                progress(s).concat(),
                at.iter().map(|a| a - 1).collect::<Vec<_>>()
            );
            let roll = faces(log, i, 1)[0];
            let mut to = at[turn] + roll;
            if to > 100 {
                to = [100, at[turn], 200 - to][g.params()["overshoot"] as usize];
            }
            at[turn] = links.iter().find(|l| l[0] == to).map_or(to, |l| l[1]);
            if at[turn] == 100 {
                assert_eq!(i + 2, log.len());
                assert_eq!(winner(end), Some(Some(turn)));
            } else if roll != 6 || g.params()["six_again"] == 0 {
                turn = (turn + 1) % players;
            }
        }
    });
}

#[test]
fn goose_matches_the_model() {
    let geese = [5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50, 54, 59];
    random_games("game-of-the-goose", 25, |g, log, end| {
        let players = end.players() as usize;
        let (mut at, mut wait, mut turn) = (vec![0i64; players], vec![0i64; players], 0);
        for i in (0..log.len()).step_by(3) {
            let (s, _) = &log[i];
            assert_eq!(s.current_player(), Some(turn as u8));
            assert_eq!(
                progress(s).concat(),
                at.iter().map(|a| a - 1).collect::<Vec<_>>()
            );
            let mut dice = faces(log, i, 2);
            dice.sort_unstable();
            let sum = dice[0] + dice[1];
            let from = at[turn];
            let mut to = match (from, dice.as_slice()) {
                (0, [3, 6]) => 26,
                (0, [4, 5]) => 53,
                _ => {
                    let (mut to, mut back) = (from, false);
                    loop {
                        to = if back { to - sum } else { to + sum };
                        if to > 63 {
                            (to, back) = (126 - to, true);
                        }
                        if !geese.contains(&to) {
                            break to;
                        }
                    }
                }
            };
            assert!(to > 0);
            to = match to {
                6 => 12,
                42 => 30,
                58 => 0,
                t => t,
            };
            if to > 0
                && let Some(o) = (0..players).find(|&p| p != turn && at[p] == to)
            {
                (at[o], wait[o]) = (from, 0);
            }
            at[turn] = to;
            wait[turn] = match to {
                19 => 1,
                31 | 52 => g.params()["trap_turns"],
                _ => 0,
            };
            if to == 63 {
                assert_eq!(i + 3, log.len());
                assert_eq!(winner(end), Some(Some(turn)));
                continue;
            }
            turn = (turn + 1) % players;
            while wait[turn] > 0 {
                wait[turn] -= 1;
                turn = (turn + 1) % players;
            }
        }
    });
}

#[test]
fn royal_game_of_ur_matches_the_model() {
    random_games("royal-game-of-ur", 12, |g, log, end| {
        let safe = g.params()["safe_center"] == 1;
        // Steps walked by every piece: 0 = waiting, 1..=14 on the board, 15 = home.
        let mut at = vec![vec![0i64; g.params()["pieces"] as usize]; 2];
        let (mut turn, mut roll) = (0usize, None);
        for (s, m) in log {
            let want: Vec<Vec<i64>> = at
                .iter()
                .map(|v| v.iter().map(|x| x - 1).collect())
                .collect();
            assert_eq!(progress(s), want);
            let Some(r) = roll else {
                assert_eq!(s.current_player(), Some(turn as u8));
                if m.action.as_str() == "chance" {
                    roll = Some(arg(m, "outcome") as i64);
                } else {
                    assert_eq!(m.action.as_str(), "roll");
                }
                continue;
            };
            let shared = |x: i64| (5..=12).contains(&x);
            let mut legal = Vec::new();
            for (i, &x) in at[turn].iter().enumerate() {
                let to = x + r;
                let entered = x > 0 || !at[turn][..i].contains(&0);
                let free = to == 15 || !at[turn].contains(&to);
                let guarded = safe && to == 8 && at[1 - turn].contains(&8);
                if r > 0 && to <= 15 && entered && free && !guarded {
                    legal.push(i);
                }
            }
            roll = None;
            if legal.is_empty() {
                assert_eq!(s.legal_moves(), [*m]);
                assert_eq!(m.action.as_str(), "pass");
                turn = 1 - turn;
                continue;
            }
            let got: Vec<usize> = s.legal_moves().iter().map(|m| arg(m, "piece")).collect();
            assert_eq!(got, legal);
            let i = arg(m, "piece");
            let to = at[turn][i] + r;
            at[turn][i] = to;
            if shared(to) {
                for x in at[1 - turn].iter_mut().filter(|x| **x == to) {
                    *x = 0;
                }
            }
            if ![4, 8, 14].contains(&to) {
                turn = 1 - turn;
            }
        }
        let won = at.iter().position(|v| v.iter().all(|&x| x == 15));
        assert_eq!(winner(end), Some(won));
        assert!(won.is_some());
    });
}
