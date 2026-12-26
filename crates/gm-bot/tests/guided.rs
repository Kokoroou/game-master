//! Heuristic bots (`games/<id>/bot.json`): loading, determinism and small tactical checks.

use std::collections::BTreeMap;

use gm_bot::sim::BotSpec;
use gm_bot::{Bot, BotFile, GuidedBot, Heuristic, Level, MctsBot, MctsConfig, RandomBot};
use gm_bot::{heuristic::BUILTIN_BOTS, mcts::REWARD_SCALE};
use gm_core::builtin::{BUILTIN, builtin_spec};
use gm_core::{Game, Move, Outcome, State, Variant};
use serde_json::Value;

fn game(id: &str, variant: &Variant) -> Game {
    Game::from_json(builtin_spec(id).unwrap(), variant).unwrap()
}

fn mv(action: &str, args: &[(&str, i64)]) -> Move {
    Move::new(action, args).unwrap()
}

/// Positions met in random games (before a decision), at most `limit` that satisfy `want`.
fn positions(g: &Game, limit: usize, want: impl Fn(&State) -> bool) -> Vec<State> {
    let mut out = Vec::new();
    for seed in 0..400 {
        let mut s = State::new(g, seed, 2).unwrap();
        while !s.is_terminal() {
            if want(&s) {
                out.push(s.clone());
                break;
            }
            s = s.apply(&RandomBot::new(seed).choose(&s)).unwrap();
        }
        if out.len() == limit {
            break;
        }
    }
    out
}

/// Positions one move before a win in random games, where some other move does not win.
fn last_decisions(g: &Game, limit: usize) -> Vec<State> {
    let mut out = Vec::new();
    for seed in 0..100 {
        let mut s = State::new(g, seed, 2).unwrap();
        loop {
            let next = s.apply(&RandomBot::new(seed).choose(&s)).unwrap();
            if next.is_terminal() {
                break;
            }
            s = next;
        }
        let legal = s.legal_moves();
        let n = legal.iter().filter(|m| wins(&s, m)).count();
        if n > 0 && n < legal.len() {
            out.push(s);
        }
        if out.len() == limit {
            break;
        }
    }
    out
}

fn wins(s: &State, m: &Move) -> bool {
    let me = s.current_player().unwrap();
    s.apply(m).unwrap().outcome() == Some(Outcome::Winner(me))
}

/// A position built by editing the JSON of a fresh game.
fn edited(g: &Game, edit: impl Fn(&mut Value)) -> State {
    let mut v: Value = serde_json::from_str(&State::new(g, 0, 2).unwrap().to_json()).unwrap();
    edit(&mut v);
    State::from_json(g, &v.to_string()).unwrap()
}

#[test]
fn every_bot_file_loads_for_every_preset_and_parameter_bound() {
    assert_eq!(BUILTIN_BOTS.len(), 16);
    for (id, json) in BUILTIN_BOTS {
        let file: BotFile = serde_json::from_str(json).unwrap();
        assert_eq!(file.game, *id);
        let base = game(id, &Variant::default());
        let mut variants: Vec<Variant> = base
            .spec()
            .parameters
            .iter()
            .flat_map(|p| [p.min, p.max].map(|v| Variant::default().with_param(&p.name, v)))
            .collect();
        let spec: gm_core::RuleSpec = serde_json::from_str(builtin_spec(id).unwrap()).unwrap();
        variants.extend(spec.presets.keys().map(|p| Variant::preset(p)));
        variants.push(Variant::default());
        for v in variants {
            let g = game(id, &v);
            let h = Heuristic::new(&file, &g).unwrap_or_else(|e| panic!("{id} {v:?}: {e}"));
            let mut s = State::new(&g, 3, 2).unwrap();
            let mut plies = 0;
            while !s.is_terminal() && plies < 60 {
                let before = s.to_json();
                let r = h.rewards(&mut s).unwrap_or_else(|| panic!("{id} {v:?}"));
                assert!(r.iter().all(|&x| 0 < x && x < REWARD_SCALE), "{r:?}");
                // Two players: one's lead is the other's deficit.
                assert!((r[0] + r[1] - REWARD_SCALE).abs() <= 1, "{r:?}");
                assert_eq!(s.to_json(), before);
                s = s.apply(&RandomBot::new(1).choose(&s)).unwrap();
                plies += 1;
            }
        }
    }
}

#[test]
fn levels_use_the_heuristic_only_where_there_is_one() {
    for (id, _) in BUILTIN {
        let g = game(id, &Variant::default());
        let has = BUILTIN_BOTS.iter().any(|(b, _)| b == id);
        assert_eq!(Heuristic::builtin(&g).is_some(), has, "{id}");
        let easy = BotSpec::parse_for("easy", &g).unwrap();
        if has {
            assert_eq!(easy.label(), "guided:100", "{id}");
        } else {
            assert_eq!(easy, Level::Easy.spec(), "{id}");
        }
        assert_eq!(BotSpec::parse_for("mcts:9", &g).unwrap().label(), "mcts:9");
        assert_eq!(BotSpec::parse_for("random", &g).unwrap(), BotSpec::Random);
    }
}

#[test]
fn guided_without_heuristic_is_plain_mcts() {
    for id in ["mnk", "ludo", "harvest"] {
        let g = game(id, &Variant::default());
        for s in positions(&g, 3, |s| s.move_count() >= 6 && !s.is_chance_node()) {
            let plain = MctsBot::new(MctsConfig::new(60, 5)).search(&s);
            assert_eq!(GuidedBot::new(60, 5).search(&s), plain, "{id}");
        }
    }
}

/// A spec that reuses a built-in id with other variables must not break the bot.
#[test]
fn heuristic_that_does_not_fit_falls_back_to_mcts() {
    let spec = builtin_spec("mnk").unwrap();
    let mut v: Value = serde_json::from_str(spec).unwrap();
    v["id"] = "kalah".into();
    let g = Game::from_json(&v.to_string(), &Variant::preset("tictactoe")).unwrap();
    assert!(Heuristic::builtin(&g).is_none());
    assert_eq!(Level::Easy.spec_for(&g), Level::Easy.spec());
    let s = State::new(&g, 0, 2).unwrap();
    assert_eq!(
        GuidedBot::new(50, 1).search(&s),
        MctsBot::new(MctsConfig::new(50, 1)).search(&s)
    );
}

#[test]
fn guided_spec_parses_and_round_trips() {
    for text in ["guided:300", "guided:300:0.5"] {
        let b = BotSpec::parse(text).unwrap();
        assert_eq!(b.label(), text);
        let json = serde_json::to_string(&b).unwrap();
        assert_eq!(serde_json::from_str::<BotSpec>(&json).unwrap(), b);
    }
    for bad in ["guided", "guided:x", "guided:5:-1", "guided:5:1:1"] {
        assert!(BotSpec::parse(bad).is_err(), "{bad}");
    }
}

#[test]
fn search_is_deterministic_and_legal() {
    for (id, _) in BUILTIN_BOTS {
        let g = game(id, &Variant::default());
        for s in positions(&g, 4, |s| {
            s.move_count() >= 7 && !s.is_chance_node() && s.legal_moves().len() > 1
        }) {
            let a = GuidedBot::new(80, 9).search(&s);
            assert_eq!(a, GuidedBot::new(80, 9).search(&s), "{id}");
            assert_eq!(a.best, a.moves[0].mv);
            assert_eq!(a.moves.len(), s.legal_moves().len());
            assert!(s.legal_moves().contains(&a.best), "{id}");
        }
    }
}

#[test]
fn takes_an_immediate_win() {
    let mut total = 0;
    for (id, _) in BUILTIN_BOTS {
        // Dots and Boxes only ends with the last edge, and in Cờ Mill the winning move is a
        // capture for which any man will do: no choice to test (see the tests below).
        if ["dots-and-boxes", "nine-mens-morris"].contains(id) {
            continue;
        }
        let g = game(id, &Variant::default());
        let found = last_decisions(&g, 6);
        total += found.len();
        for s in found {
            let m = Level::Easy.spec_for(&g).build(1).choose(&s);
            assert!(wins(&s, &m), "{id}: {m} in {}", s.to_json());
        }
    }
    assert!(total >= 10, "{total} positions");
}

/// Exact solver of 3×3 Dots and Boxes: best margin (boxes won minus lost from here on) of the
/// player to move when the edges of `mask` are drawn.
struct Dots {
    memo: BTreeMap<u32, i32>,
}

impl Dots {
    fn boxes() -> [u32; 9] {
        std::array::from_fn(|b| {
            let left = 12 + b + b / 3;
            1 << b | 1 << (b + 3) | 1 << left | 1 << (left + 1)
        })
    }

    fn mask(s: &State) -> u32 {
        let v: Value = serde_json::from_str(&s.to_json()).unwrap();
        (0..24)
            .filter(|&i| v["vars"]["arrays"]["edges"][i] != 0)
            .fold(0, |m, i| m | 1 << i)
    }

    /// Margin after drawing `edge`, for the player who draws it.
    fn after(&mut self, mask: u32, edge: u32) -> i32 {
        let next = mask | 1 << edge;
        let closed = Self::boxes()
            .iter()
            .filter(|&&b| b & (1 << edge) != 0 && next & b == b)
            .count() as i32;
        let rest = self.best(next);
        if closed > 0 { closed + rest } else { -rest }
    }

    fn best(&mut self, mask: u32) -> i32 {
        if mask == (1 << 24) - 1 {
            return 0;
        }
        if let Some(&v) = self.memo.get(&mask) {
            return v;
        }
        let v = (0..24)
            .filter(|e| mask & (1 << e) == 0)
            .map(|e| self.after(mask, e))
            .max()
            .unwrap();
        self.memo.insert(mask, v);
        v
    }

    /// Some box has exactly three sides.
    fn open_box(mask: u32) -> bool {
        Self::boxes().iter().any(|b| (mask & b).count_ones() == 3)
    }
}

/// With a safe move left, the bot rarely gives a box away unless that is a perfect sacrifice
/// (checked with the exact solver). Plain MCTS does it in about half of such positions.
#[test]
fn dots_and_boxes_gives_no_third_side_while_a_safe_move_exists() {
    let g = game("dots-and-boxes", &Variant::default());
    let edge = |m: &Move| m.arg("edge").unwrap() as u32;
    let mut solver = Dots {
        memo: BTreeMap::new(),
    };
    let (mut total, mut bad_gifts) = (0, 0);
    for plies in [11, 12, 13] {
        let found = positions(&g, 12, |s| {
            let mask = Dots::mask(s);
            s.move_count() == plies
                && !Dots::open_box(mask)
                && s.legal_moves()
                    .iter()
                    .any(|m| !Dots::open_box(mask | 1 << edge(m)))
        });
        for s in found {
            let mask = Dots::mask(&s);
            let e = edge(&GuidedBot::new(400, 2).search(&s).best);
            total += 1;
            if Dots::open_box(mask | 1 << e) && solver.after(mask, e) < solver.best(mask) {
                bad_gifts += 1;
            }
        }
    }
    assert!(total >= 20, "{total} positions");
    assert!(bad_gifts * 6 <= total, "{bad_gifts} of {total} positions");
}

#[test]
fn dots_and_boxes_closes_an_open_box() {
    let g = game("dots-and-boxes", &Variant::default());
    let mut s = State::new(&g, 0, 2).unwrap();
    for e in [0, 3, 12] {
        s = s.apply(&mv("draw", &[("edge", e)])).unwrap();
    }
    let m = Level::Easy.spec_for(&g).build(1).choose(&s);
    assert_eq!(m.arg("edge"), Some(13));
}

#[test]
fn reversi_takes_a_corner() {
    let g = game("reversi", &Variant::default());
    let corner = |m: &Move| [0, 7, 56, 63].contains(&m.arg("cell").unwrap_or(-1));
    let found = positions(&g, 12, |s| {
        let legal = s.legal_moves();
        s.move_count() < 40 && legal.iter().any(corner) && !legal.iter().all(corner)
    });
    assert_eq!(found.len(), 12);
    let took = found
        .iter()
        .filter(|s| corner(&Level::Easy.spec_for(&g).build(3).choose(s)))
        .count();
    // Another move is now and then better (for example when the corner cannot be lost).
    assert!(took >= 10, "took the corner in {took}/12 positions");
}

#[test]
fn nine_mens_morris_closes_a_mill_and_blocks_one() {
    let g = game("nine-mens-morris", &Variant::default());
    let play = |cells: &[i64]| {
        let mut s = State::new(&g, 0, 2).unwrap();
        for &c in cells {
            s = s.apply(&mv("place", &[("cell", c)])).unwrap();
        }
        s
    };
    let easy = Level::Easy.spec_for(&g);
    // White holds 0 and 1 and moves: 2 closes the mill.
    let m = easy.build(1).choose(&play(&[0, 16, 1, 13]));
    assert_eq!(m, mv("place", &[("cell", 2)]));
    // Black moves and must stop the same mill.
    let m = easy.build(1).choose(&play(&[0, 16, 1]));
    assert_eq!(m, mv("place", &[("cell", 2)]));
}

#[test]
fn kalah_takes_the_big_capture() {
    let g = game("kalah", &Variant::default());
    // Seat 0: pit 0 (one seed) ends in empty pit 1, opposite pit 11 with ten seeds.
    let s = edited(&g, |v| {
        v["vars"]["arrays"]["board"] =
            serde_json::json!([1, 0, 0, 0, 3, 3, 10, 2, 2, 2, 2, 10, 3, 10]);
    });
    let m = Level::Medium.spec_for(&g).build(1).choose(&s);
    let after = |m: &Move| {
        let v: Value = serde_json::from_str(&s.apply(m).unwrap().to_json()).unwrap();
        v["vars"]["arrays"]["board"][6].as_i64().unwrap()
    };
    assert_eq!(m.arg("pit"), Some(0), "store after: {}", after(&m));
    assert_eq!(after(&m), 21);
}

#[test]
fn o_an_quan_takes_the_quan() {
    let g = game("o-an-quan", &Variant::default());
    // Seat 0 sows one dan from cell 3 to 4; cell 5 is empty and the quan cell 6 holds six dan.
    let s = edited(&g, |v| {
        v["vars"]["arrays"]["cells"] = serde_json::json!([5, 2, 0, 1, 0, 0, 6, 3, 3, 3, 3, 3]);
    });
    let m = Level::Easy.spec_for(&g).build(1).choose(&s);
    assert_eq!(m, mv("sow", &[("cell", 2), ("dir", 1)]));
}

#[test]
fn draughts_does_not_step_into_a_free_capture() {
    let g = game("draughts", &Variant::default());
    let men = |s: &State, p: u8| (0..64).filter(|&c| s.cell_owner(c) == Some(p)).count();
    // After the bot's quiet move the opponent must not win a man for nothing: play the forced
    // captures out greedily for both sides and compare.
    let hangs = |s: &State, m: &Move| {
        let me = s.current_player().unwrap();
        let (own, opp) = (men(s, me), men(s, 1 - me));
        let mut t = s.apply(m).unwrap();
        while !t.is_terminal() {
            match t
                .legal_moves()
                .into_iter()
                .find(|m| m.action.as_str() == "jump")
            {
                Some(j) => t = t.apply(&j).unwrap(),
                None => break,
            }
        }
        own - men(&t, me).min(own) > opp - men(&t, 1 - me).min(opp)
    };
    let found = positions(&g, 12, |s| {
        let legal = s.legal_moves();
        s.move_count() >= 6
            && legal.iter().all(|m| m.action.as_str() == "step")
            && legal.iter().any(|m| hangs(s, m))
            && legal.iter().any(|m| !hangs(s, m))
    });
    assert_eq!(found.len(), 12);
    let bad = found
        .iter()
        .filter(|s| hangs(s, &Level::Easy.spec_for(&g).build(1).choose(s)))
        .count();
    assert!(bad <= 1, "gave a man away in {bad}/12 positions");
}

#[test]
fn breakthrough_captures_a_man_about_to_arrive() {
    let g = game("breakthrough", &Variant::default());
    // Black (seat 0) has a man on row 6; White's men on 56 and 58 can take it.
    let s = edited(&g, |v| {
        let cells = v["board"]["cells"].as_array_mut().unwrap();
        for c in cells.iter_mut() {
            *c = Value::Null;
        }
        for (c, owner) in [(49, 0), (0, 0), (1, 0), (56, 1), (58, 1), (40, 1)] {
            cells[c] = serde_json::json!({"piece": "man", "owner": owner});
        }
        v["current_player"] = 1.into();
    });
    let _ = s.legal_moves();
    for seed in 0..4 {
        let m = Level::Easy.spec_for(&g).build(seed).choose(&s);
        assert_eq!(s.apply(&m).unwrap().cell_owner(49), Some(1), "{m}");
    }
}

#[test]
fn oware_takes_a_capture() {
    let g = game("oware", &Variant::default());
    // Seat 0: pit 5 (three seeds) ends in pit 8 and takes 2 + 2 + 3 seeds.
    let s = edited(&g, |v| {
        v["vars"]["arrays"]["board"] = serde_json::json!([1, 1, 1, 0, 1, 3, 1, 1, 2, 5, 5, 5]);
    });
    let m = Level::Easy.spec_for(&g).build(1).choose(&s);
    assert_eq!(m, mv("sow", &[("pit", 5)]));
}

/// Plays `(from, to)` moves from the start of a Chess or Xiangqi game.
fn line(g: &Game, moves: &[(i64, i64)]) -> State {
    let mut s = State::new(g, 0, 2).unwrap();
    for &(from, to) in moves {
        s = s.apply(&mv("move", &[("from", from), ("to", to)])).unwrap();
    }
    s
}

#[test]
fn chess_takes_a_free_queen_and_stops_a_mate_in_one() {
    let g = game("chess", &Variant::default());
    let easy = Level::Easy.spec_for(&g);
    // 1. e4 e5 2. Qh5 Nc6 3. Qxh7: only the rook on h8 can take the queen.
    let free = line(&g, &[(52, 36), (12, 28), (59, 31), (1, 18), (31, 15)]);
    // 1. e4 e5 2. Bc4 Nc6 3. Qh5: Black must stop Qxf7 mate.
    let mate = line(&g, &[(52, 36), (12, 28), (61, 34), (1, 18), (59, 31)]);
    let mated = |m: &Move| {
        let next = mate.apply(m).unwrap();
        next.legal_moves().iter().any(|r| wins(&next, r))
    };
    assert!(mate.legal_moves().iter().any(mated));
    for seed in 0..4 {
        let m = easy.build(seed).choose(&free);
        assert_eq!(m, mv("move", &[("from", 7), ("to", 15)]));
        let m = easy.build(seed).choose(&mate);
        assert!(!mated(&m), "{m}");
    }
}

#[test]
fn shatranj_and_makruk_take_a_free_rook() {
    // White opens the a-file and gives the rook away for a pawn.
    for (id, moves, take) in [
        (
            "shatranj",
            &[
                (48, 40),
                (9, 17),
                (40, 32),
                (17, 25),
                (32, 25),
                (15, 23),
                (56, 8),
            ][..],
            &[0][..],
        ),
        (
            "makruk",
            &[(40, 32), (17, 25), (32, 25), (23, 31), (56, 16)][..],
            &[0, 1][..],
        ),
    ] {
        let g = game(id, &Variant::default());
        let s = line(&g, moves);
        let to = moves.last().unwrap().1;
        for seed in 0..4 {
            let m = Level::Easy.spec_for(&g).build(seed).choose(&s);
            assert_eq!(m.arg("to"), Some(to), "{id}: {m}");
            assert!(take.contains(&m.arg("from").unwrap()), "{id}: {m}");
        }
    }
}

#[test]
fn xiangqi_retakes_and_stops_a_mate_in_one() {
    let g = game("xiangqi", &Variant::default());
    let easy = Level::Easy.spec_for(&g);
    // A red cannon jumps the black one and takes the horse on 1: the chariot on 0 retakes.
    let retake = line(&g, &[(64, 1)]);
    // Red has a cannon on the middle file; the other one threatens to join it behind the first.
    let mate = line(&g, &[(64, 67), (0, 9), (67, 31), (9, 0), (70, 52), (0, 9)]);
    let red_wins = |s: &State| s.legal_moves().iter().any(|m| wins(s, m));
    assert!(red_wins(&mate));
    let before = line(&g, &[(64, 67), (0, 9), (67, 31), (9, 0), (70, 52)]);
    for seed in 0..4 {
        let m = easy.build(seed).choose(&retake);
        assert_eq!(m, mv("move", &[("from", 0), ("to", 1)]));
        let m = easy.build(seed).choose(&before);
        assert!(!red_wins(&before.apply(&m).unwrap()), "{m}");
    }
}
