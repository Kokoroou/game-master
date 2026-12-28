//! Retrograde analysis. A plain search written here is the oracle in games that cannot repeat a
//! position, and Bouton's theorem the one for Nim.

use std::collections::BTreeMap;

use gm_bot::retro::{Verdict, solve};
use gm_bot::theory::Theory;
use gm_bot::{Bot, BotSpec, GuidedBot, Level, RandomBot, RetroBot};
use gm_core::builtin::builtin_spec;
use gm_core::{Game, Outcome, State, Variant};

fn game(id: &str, preset: &str) -> Game {
    Game::from_json(builtin_spec(id).unwrap(), &Variant::preset(preset)).unwrap()
}

/// Positions reached by random play.
fn positions(game: &Game, games: u64) -> Vec<State> {
    let mut out = Vec::new();
    for seed in 0..games {
        let mut s = State::new(game, seed, 2).unwrap();
        let mut bot = RandomBot::new(seed);
        while !s.is_terminal() {
            out.push(s.clone());
            s = s.apply(&bot.choose(&s)).unwrap();
        }
    }
    out
}

/// Perfect play of an acyclic game by plain recursion: the winner takes the shortest way, the
/// loser the longest.
fn oracle(s: &State, memo: &mut BTreeMap<Vec<u8>, Verdict>) -> Verdict {
    match s.outcome() {
        Some(Outcome::Winner(w)) => return Some((w, 0)),
        Some(Outcome::Draw) => return None,
        None => {}
    }
    let key = s.identity(false);
    if let Some(v) = memo.get(&key) {
        return *v;
    }
    let me = s.current_player().unwrap();
    let children: Vec<Verdict> = s
        .legal_moves()
        .iter()
        .map(|m| oracle(&s.apply(m).unwrap(), memo))
        .collect();
    let mine = children.iter().flatten().filter(|c| c.0 == me).map(|c| c.1);
    let verdict = if let Some(plies) = mine.min() {
        Some((me, plies + 1))
    } else if children.iter().any(Option::is_none) {
        None
    } else {
        let longest = children.iter().flatten().map(|c| c.1).max().unwrap();
        Some((1 - me, longest + 1))
    };
    memo.insert(key, verdict);
    verdict
}

#[test]
fn verdicts_are_those_of_perfect_play() {
    for (id, preset) in [("mnk", "tictactoe"), ("nim", "nguoc"), ("nim", "chuan")] {
        let g = game(id, preset);
        let mut memo = BTreeMap::new();
        for s in positions(&g, 4) {
            let solved = solve(&s, 100_000).expect("small game");
            assert_eq!(solved.len(), s.legal_moves().len());
            for (mv, verdict) in solved {
                let after = s.apply(&mv).unwrap();
                assert_eq!(verdict, oracle(&after, &mut memo), "{id} {}", s.to_json());
            }
        }
    }
}

#[test]
fn nim_moves_are_winning_moves_of_the_theory() {
    let g = game("nim", "chuan");
    let theory = Theory::builtin(&g).unwrap();
    for s in positions(&g, 5) {
        let perfect = theory.best_moves(&s).unwrap();
        let me = s.current_player().unwrap();
        let won = solve(&s, 100_000)
            .unwrap()
            .iter()
            .any(|(_, v)| v.is_some_and(|v| v.0 == me));
        if won {
            let mv = RetroBot::new(100_000, 1).choose(&s);
            assert!(perfect.contains(&mv), "{}", s.to_json());
        }
    }
}

#[test]
fn never_loses_tic_tac_toe() {
    let g = game("mnk", "tictactoe");
    for seed in 0..40 {
        let seat = (seed % 2) as usize;
        let mut bots: [Box<dyn Bot>; 2] = [
            Box::new(RetroBot::new(100_000, seed)),
            Box::new(RandomBot::new(seed + 100)),
        ];
        bots.rotate_right(seat);
        let mut s = State::new(&g, seed, 2).unwrap();
        while !s.is_terminal() {
            let p = s.current_player().unwrap() as usize;
            s = s.apply(&bots[p].choose(&s)).unwrap();
        }
        assert!(
            s.returns()[seat] >= s.returns()[1 - seat],
            "{}",
            s.to_json()
        );
    }
}

#[test]
fn too_large_a_game_is_left_to_the_guided_search() {
    let g = game("kalah", "chuan");
    let s = State::new(&g, 0, 2).unwrap();
    assert!(solve(&s, 1_000).is_none());
    assert_eq!(
        RetroBot::new(1_000, 3).choose(&s),
        GuidedBot::new(Level::Hard.iterations(), 3).choose(&s)
    );
}

#[test]
fn chance_and_more_players_are_not_solved() {
    for id in ["ludo", "harvest"] {
        let g = Game::from_json(builtin_spec(id).unwrap(), &Variant::default()).unwrap();
        let mut s = State::new(&g, 5, 2).unwrap();
        while s.is_chance_node() {
            s = s.apply(&s.sample_chance().unwrap()).unwrap();
        }
        assert!(solve(&s, 1_000_000).is_none(), "{id}");
    }
}

#[test]
fn spec_parses_and_round_trips() {
    assert_eq!(BotSpec::parse("retro:500").unwrap().label(), "retro:500");
    for bad in ["retro", "retro:x", "retro:5:1"] {
        assert!(BotSpec::parse(bad).is_err(), "{bad}");
    }
}
