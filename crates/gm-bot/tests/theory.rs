use std::collections::BTreeMap;

use gm_bot::theory::Theory;
use gm_bot::{BotSpec, Level};
use gm_core::{Game, State, Variant, new_game};

const SPEC: &str = include_str!("../../../games/nim/spec.json");

fn nim(heaps: [i64; 5], misere: i64) -> Game {
    let mut variant = Variant::default();
    for (i, h) in heaps.iter().enumerate() {
        variant.params.insert(format!("heap{}", i + 1), *h);
    }
    variant.params.insert("misere".into(), misere);
    Game::from_json(SPEC, &variant).unwrap()
}

/// Exhaustive solution: does the player to move win?
fn wins(state: &State, memo: &mut BTreeMap<String, bool>) -> bool {
    let key = format!("{:?}{:?}", state.current_player(), state.snapshot());
    if let Some(w) = memo.get(&key) {
        return *w;
    }
    let me = state.current_player().unwrap() as usize;
    let w = state.legal_moves().iter().any(|mv| {
        let next = state.apply(mv).unwrap();
        if next.is_terminal() {
            next.returns()[me] > 0
        } else {
            !wins(&next, memo)
        }
    });
    memo.insert(key, w);
    w
}

/// From every position reachable with these heaps, every move the theory picks in a won position
/// is a winning move according to the exhaustive solution.
#[test]
fn theory_agrees_with_exhaustive_search() {
    for misere in [0, 1] {
        for heaps in [
            [2, 3, 4, 0, 0],
            [1, 1, 1, 0, 0],
            [3, 3, 0, 0, 0],
            [1, 2, 2, 1, 0],
        ] {
            let game = nim(heaps, misere);
            let theory = Theory::builtin(&game).unwrap();
            let mut memo = BTreeMap::new();
            let mut stack = vec![new_game(&game, 1, 2).unwrap()];
            while let Some(s) = stack.pop() {
                let best = theory.best_moves(&s).expect("nim rules");
                if wins(&s, &mut memo) {
                    for mv in &best {
                        let next = s.apply(mv).unwrap();
                        let me = s.current_player().unwrap() as usize;
                        let good = if next.is_terminal() {
                            next.returns()[me] > 0
                        } else {
                            !wins(&next, &mut memo)
                        };
                        assert!(good, "misere {misere} heaps {heaps:?}: {mv:?}");
                    }
                }
                for mv in s.legal_moves() {
                    let next = s.apply(&mv).unwrap();
                    if !next.is_terminal() {
                        stack.push(next);
                    }
                }
            }
        }
    }
}

#[test]
fn hard_nim_is_the_theory_bot_and_it_wins_a_won_game() {
    // 3 ^ 5 ^ 7 = 1: the first player wins with perfect play.
    let game = nim([3, 5, 7, 0, 0], 0);
    assert_eq!(Level::Hard.spec_for(&game).label(), "theory");
    assert_eq!(Level::Medium.spec_for(&game).label(), "mcts:1000");
    assert_eq!(BotSpec::parse("theory").unwrap(), BotSpec::Theory);
    for seed in 0..50 {
        let mut s = new_game(&game, seed, 2).unwrap();
        let mut bots = [BotSpec::Theory.build(seed), BotSpec::Random.build(seed + 1)];
        while !s.is_terminal() {
            let mv = bots[s.current_player().unwrap() as usize].choose(&s);
            s = s.apply(&mv).unwrap();
        }
        assert_eq!(s.returns()[0], 1, "seed {seed}");
    }
}

#[test]
fn a_game_without_theory_has_none() {
    let spec = include_str!("../../../games/mnk/spec.json");
    let game = Game::from_json(spec, &Variant::preset("tictactoe")).unwrap();
    assert!(Theory::builtin(&game).is_none());
}
