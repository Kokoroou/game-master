//! Property tests over random playouts of m,n,k variants and the dice-race fixture.

mod common;

use common::*;
use gm_core::playout::{bot_rng, random_playout, uniform_index};
use gm_core::{Game, GameRecord, State, Variant, replay};
use proptest::prelude::*;

fn small_mnk() -> impl Strategy<Value = Game> {
    (1i64..=7, 1i64..=7, 1i64..=6).prop_map(|(m, n, k)| mnk(m, n, k))
}

fn dice_race() -> impl Strategy<Value = (Game, u8)> {
    (1i64..=40, 2u8..=4).prop_map(|(t, p)| {
        (
            Game::from_json(DICE_RACE, &Variant::default().with_param("target", t)).unwrap(),
            p,
        )
    })
}

fn any_game() -> impl Strategy<Value = (Game, u8)> {
    prop_oneof![small_mnk().prop_map(|g| (g, 2)), dice_race()]
}

/// Cờ cá ngựa with any combination of rule parameters and 2–4 players.
fn ludo_game() -> impl Strategy<Value = (Game, u8)> {
    (
        (1i64..=4, 0i64..=1, 0i64..=1, 2i64..=4),
        (0i64..=1, 0i64..=1, 0i64..=1, 0i64..=1),
        2u8..=4,
    )
        .prop_map(|((pieces, one, six, limit), (exact, jump, safe, cap), p)| {
            let v = Variant::default()
                .with_param("pieces", pieces)
                .with_param("enter_on_one", one)
                .with_param("bonus_roll_on_six", six)
                .with_param("six_limit", limit)
                .with_param("exact_finish", exact)
                .with_param("no_jump", jump)
                .with_param("safe_cells", safe)
                .with_param("bonus_roll_on_capture", cap);
            (ludo(&v), p)
        })
}

/// Upper bound on moves (chance outcomes included) of one random ludo game.
const LUDO_MAX_MOVES: usize = 50_000;

/// Checks invariants of one state.
fn check_state(s: &State) {
    let legal = s.legal_moves();
    if s.is_terminal() {
        assert!(legal.is_empty(), "terminal state has legal moves");
        assert_eq!(s.current_player(), None);
        assert!(!s.is_chance_node());
        let r = s.returns();
        assert_eq!(r.len(), s.players() as usize);
    } else {
        assert!(!legal.is_empty(), "non-terminal state without legal moves");
        assert!(s.current_player().is_some_and(|p| p < s.players()));
        assert_eq!(s.returns(), vec![0; s.players() as usize]);
    }
    // JSON round trip preserves the state.
    let back = State::from_json(s.game(), &s.to_json()).expect("restore");
    assert_eq!(&back, s);
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(128))]

    #[test]
    fn playout_invariants((game, players) in any_game(), seed in any::<u64>()) {
        let mut s = State::new(&game, seed, players).unwrap();
        let mut rng = bot_rng(seed);
        check_state(&s);
        let mut steps = 0;
        while !s.is_terminal() {
            let legal = s.legal_moves();
            let mv = legal[uniform_index(&mut rng, legal.len())];
            let next = s.apply(&mv);
            prop_assert!(next.is_ok(), "legal move rejected: {mv} -> {:?}", next.err());
            s = next.unwrap();
            check_state(&s);
            steps += 1;
            prop_assert!(steps < 10_000, "game does not terminate");
        }
        // Every state reached was valid; the terminal one has no moves.
        prop_assert!(s.legal_moves().is_empty());
    }

    #[test]
    fn replay_reproduces_result((game, players) in any_game(), seed in any::<u64>()) {
        let (end, moves) = random_playout(&game, seed, players).unwrap();
        let record = GameRecord::new(&end, moves).unwrap();
        let json = serde_json::to_string(&record).unwrap();
        let parsed: GameRecord = serde_json::from_str(&json).unwrap();
        prop_assert_eq!(&parsed, &record);
        let replayed = replay(&game, &parsed).unwrap();
        prop_assert_eq!(replayed, end);
    }

    #[test]
    fn same_seed_same_game((game, players) in any_game(), seed in any::<u64>()) {
        let a = random_playout(&game, seed, players).unwrap();
        let b = random_playout(&game, seed, players).unwrap();
        prop_assert_eq!(a.1, b.1);
        prop_assert_eq!(a.0, b.0);
    }

    #[test]
    fn illegal_moves_never_change_state(game in small_mnk(), seed in any::<u64>(), cell in -3i64..60) {
        let (end, moves) = random_playout(&game, seed, 2).unwrap();
        // Replay half the game, then try an arbitrary cell.
        let mut s = State::new(&game, seed, 2).unwrap();
        for mv in &moves[..moves.len() / 2] {
            s = s.apply(mv).unwrap();
        }
        let before = s.clone();
        let mv = place(cell);
        let legal = s.legal_moves().contains(&mv);
        match s.apply(&mv) {
            Ok(_) => prop_assert!(legal),
            Err(_) => prop_assert!(!legal),
        }
        prop_assert_eq!(s, before);
        let _ = end;
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(64))]

    #[test]
    fn ludo_playouts_terminate_with_valid_states((game, players) in ludo_game(), seed in any::<u64>()) {
        let mut s = State::new(&game, seed, players).unwrap();
        let mut rng = bot_rng(seed);
        let mut steps = 0usize;
        while !s.is_terminal() {
            let legal = s.legal_moves();
            prop_assert!(!legal.is_empty());
            let mv = if s.is_chance_node() {
                s.sample_chance().unwrap()
            } else {
                legal[uniform_index(&mut rng, legal.len())]
            };
            prop_assert!(legal.contains(&mv));
            s = s.apply(&mv).unwrap();
            if steps % 97 == 0 {
                check_state(&s);
                // Every horse is in reserve or on its own path.
                for p in s.snapshot().pieces {
                    prop_assert!(p.progress >= -1 && p.progress <= 56);
                    prop_assert_eq!(p.cell.is_some(), p.progress >= 0);
                }
            }
            steps += 1;
            prop_assert!(steps < LUDO_MAX_MOVES, "game does not terminate");
        }
        check_state(&s);
        let r = s.returns();
        prop_assert_eq!(r.iter().sum::<i64>(), 1, "exactly one winner");
    }

    #[test]
    fn ludo_replay_and_same_seed((game, players) in ludo_game(), seed in any::<u64>()) {
        let (end, moves) = random_playout(&game, seed, players).unwrap();
        prop_assert!(moves.len() < LUDO_MAX_MOVES);
        let again = random_playout(&game, seed, players).unwrap();
        prop_assert_eq!(&again.1, &moves);
        prop_assert_eq!(&again.0, &end);
        let record = GameRecord::new(&end, moves).unwrap();
        let parsed: GameRecord = serde_json::from_str(&serde_json::to_string(&record).unwrap()).unwrap();
        prop_assert_eq!(replay(&game, &parsed).unwrap(), end);
    }
}

#[test]
fn tampered_record_is_rejected() {
    let game = mnk(3, 3, 3);
    let (end, moves) = random_playout(&game, 7, 2).unwrap();
    let mut rec = GameRecord::new(&end, moves).unwrap();

    let mut wrong_result = rec.clone();
    wrong_result.result.winner = match rec.result.winner {
        Some(0) => Some(1),
        _ => Some(0),
    };
    assert!(matches!(
        replay(&game, &wrong_result),
        Err(gm_core::ReplayError::Result { .. })
    ));

    let mut truncated = rec.clone();
    truncated.moves.pop();
    assert!(replay(&game, &truncated).is_err());

    rec.spec_hash = "0".repeat(64);
    assert!(matches!(
        replay(&game, &rec),
        Err(gm_core::ReplayError::SpecHash { .. })
    ));
}
