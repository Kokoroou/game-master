//! Chance nodes, per-player variables and phases (dice-race fixture).

mod common;

use common::*;
use gm_core::{Game, Move, Outcome, RuleError, State, Variant};

fn game(target: i64) -> Game {
    Game::from_json(DICE_RACE, &Variant::default().with_param("target", target)).unwrap()
}

fn roll() -> Move {
    Move::new("roll", &[]).unwrap()
}
fn bank() -> Move {
    Move::new("bank", &[]).unwrap()
}
fn outcome(i: i64) -> Move {
    Move::new("chance", &[("outcome", i)]).unwrap()
}

#[test]
fn chance_node_is_explicit() {
    let g = game(10);
    let s = State::new(&g, 1, 3).unwrap();
    assert_eq!(s.legal_moves(), vec![roll()]);
    let s = s.apply(&roll()).unwrap();
    assert!(s.is_chance_node());
    assert_eq!(s.current_player(), Some(0));
    let outs = s.chance_outcomes();
    assert_eq!(outs.len(), 6);
    assert!(outs.iter().all(|(_, w)| *w == 1));
    assert_eq!(
        s.legal_moves(),
        outs.iter().map(|(m, _)| *m).collect::<Vec<_>>()
    );
    // Player moves are not accepted at a chance node, nor bad outcome indices.
    assert!(matches!(s.apply(&bank()), Err(RuleError::UnknownAction(_))));
    assert!(matches!(
        s.apply(&outcome(6)),
        Err(RuleError::BadArgs { .. })
    ));
    let snap = s.snapshot();
    assert_eq!(snap.chance.as_deref(), Some("d6"));
}

#[test]
fn rolled_value_feeds_preconditions_and_scores() {
    let g = game(10);
    let s = State::new(&g, 1, 2).unwrap();
    // Roll a 3 (outcome index 2): `double` is allowed for odd rolls.
    let s = s.apply(&roll()).unwrap().apply(&outcome(2)).unwrap();
    let legal = s.legal_moves();
    assert_eq!(legal.len(), 2);
    let s = s.apply(&Move::new("double", &[]).unwrap()).unwrap();
    assert_eq!(s.snapshot().vars.per_player["score"], vec![6, 0]);
    assert_eq!(s.current_player(), Some(1));
    // Seat 1 rolls a 4: only `bank`.
    let s = s.apply(&roll()).unwrap().apply(&outcome(3)).unwrap();
    assert_eq!(s.legal_moves(), vec![bank()]);
    assert!(s.apply(&Move::new("double", &[]).unwrap()).is_err());
    let s = s.apply(&bank()).unwrap();
    assert_eq!(s.snapshot().vars.per_player["score"], vec![6, 4]);
    // Seat 0 rolls a 5 and doubles: 16 >= 10 wins.
    let s = s.apply(&roll()).unwrap().apply(&outcome(4)).unwrap();
    let s = s.apply(&Move::new("double", &[]).unwrap()).unwrap();
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    assert_eq!(s.returns(), vec![3, -1]);
}

#[test]
fn sampled_chance_follows_seed() {
    let g = game(50);
    let rolls = |seed: u64| {
        let mut s = State::new(&g, seed, 2).unwrap();
        let mut seen = Vec::new();
        for _ in 0..30 {
            s = s.apply(&roll()).unwrap();
            let m = s.sample_chance().unwrap();
            assert_eq!(
                s.sample_chance(),
                Some(m),
                "sampling must not depend on call count"
            );
            seen.push(m.arg("outcome").unwrap());
            s = s.apply(&m).unwrap();
            if s.is_terminal() {
                break;
            }
            s = s.apply(&bank()).unwrap();
            if s.is_terminal() {
                break;
            }
        }
        seen
    };
    assert_eq!(rolls(5), rolls(5));
    assert_ne!(rolls(5), rolls(6));
    // Every face shows up over many draws.
    let mut counts = [0u32; 6];
    for seed in 0..50 {
        for r in rolls(seed) {
            counts[r as usize] += 1;
        }
    }
    assert!(counts.iter().all(|c| *c > 20), "{counts:?}");
}

#[test]
fn weighted_outcomes_respect_zero_weights() {
    let spec = DICE_RACE.replace("\"weight\": 1", "\"weight\": 0");
    let g = Game::from_json(&spec, &Variant::default()).unwrap();
    // The `coin` event is not triggered by any action; just check it compiles with a zero weight.
    assert_eq!(g.id(), "dice-race");
    let all_zero = DICE_RACE
        .replace("\"weight\": 3", "\"weight\": 0")
        .replace("\"weight\": 1", "\"weight\": 0");
    assert!(Game::from_json(&all_zero, &Variant::default()).is_err());
}
