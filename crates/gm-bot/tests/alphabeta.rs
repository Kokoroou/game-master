//! Greedy (1 ply) and alpha-beta bots. A plain minimax written here is the oracle of alpha-beta.

use gm_bot::heuristic::BUILTIN_BOTS;
use gm_bot::mcts::REWARD_SCALE;
use gm_bot::{AlphaBetaBot, Bot, BotSpec, GreedyBot, GuidedBot, Heuristic, RandomBot};
use gm_core::builtin::builtin_spec;
use gm_core::{Game, State, Variant};

fn game(id: &str, v: &Variant) -> Game {
    Game::from_json(builtin_spec(id).unwrap(), v).unwrap()
}

/// Positions reached by random play, `games` games, every `step` plies.
fn positions(game: &Game, games: u64, step: usize) -> Vec<State> {
    let mut out = Vec::new();
    for seed in 0..games {
        let mut s = State::new(game, seed, 2).unwrap();
        let mut bot = RandomBot::new(seed);
        let mut ply = 0;
        while !s.is_terminal() && ply < 60 {
            if ply % step == 0 && !s.is_chance_node() {
                out.push(s.clone());
            }
            s = s.apply(&bot.choose(&s)).unwrap();
            ply += 1;
        }
    }
    out
}

/// Value from seat 0, searching every line to `depth`.
fn minimax(h: Option<&Heuristic>, s: &State, depth: u32, ply: i64) -> i64 {
    if s.is_terminal() {
        let r = s.returns();
        return match r[0].cmp(&r[1]) {
            std::cmp::Ordering::Greater => 2 * REWARD_SCALE - ply,
            std::cmp::Ordering::Less => ply - REWARD_SCALE,
            std::cmp::Ordering::Equal => REWARD_SCALE / 2,
        };
    }
    if depth == 0 {
        return h
            .and_then(|h| h.rewards(&mut s.clone()))
            .map_or(REWARD_SCALE / 2, |v| v[0]);
    }
    let values = s
        .legal_moves()
        .into_iter()
        .map(|m| minimax(h, &s.apply(&m).unwrap(), depth - 1, ply + 1));
    if s.current_player() == Some(0) {
        values.max().unwrap()
    } else {
        values.min().unwrap()
    }
}

#[test]
fn alpha_beta_values_are_minimax_values() {
    // Games with extra turns (kalah, draughts) check that the side to move is read from the
    // state, not alternated.
    for (id, depth) in [("kalah", 3), ("draughts", 3), ("reversi", 2), ("nim", 4)] {
        let g = game(id, &Variant::default());
        let h = Heuristic::builtin(&g);
        for s in positions(&g, 3, 7) {
            assert_eq!(
                gm_bot::alphabeta::value(h.as_ref(), &s, depth),
                minimax(h.as_ref(), &s, depth, 0),
                "{id} {}",
                s.to_json()
            );
        }
    }
}

#[test]
fn alpha_beta_solves_tic_tac_toe() {
    let g = game("mnk", &Variant::preset("tictactoe"));
    for s in positions(&g, 6, 2) {
        let best = minimax(None, &s, 9, 0);
        let mv = AlphaBetaBot::new(1_000_000, 3).choose(&s);
        let after = minimax(None, &s.apply(&mv).unwrap(), 9, 1);
        // Same outcome class as perfect play (quickness of a win aside).
        let class = |v: i64| (v > REWARD_SCALE, v < 0);
        assert_eq!(class(after), class(best), "{}", s.to_json());
    }
}

#[test]
fn both_bots_play_legal_repeatable_moves_in_every_heuristic_game() {
    for (id, _) in BUILTIN_BOTS {
        let g = game(id, &Variant::default());
        for s in positions(&g, 1, 11) {
            let legal = s.legal_moves();
            let a = AlphaBetaBot::new(200, 4).search(&s);
            assert!(legal.contains(&a.best), "{id}");
            assert_eq!(a, AlphaBetaBot::new(200, 4).search(&s), "{id}");
            let b = GreedyBot::new(4).choose(&s);
            assert!(legal.contains(&b), "{id}");
            assert_eq!(b, GreedyBot::new(4).choose(&s), "{id}");
        }
    }
}

#[test]
fn the_budget_bounds_the_positions_searched() {
    let g = game("breakthrough", &Variant::default());
    let s = State::new(&g, 0, 2).unwrap();
    let moves = s.legal_moves().len() as u32;
    // One ply is always finished, so there is a move even with no budget.
    let small = AlphaBetaBot::new(1, 0).search(&s);
    assert_eq!(small.iterations, moves);
    let big = AlphaBetaBot::new(3_000, 0).search(&s);
    assert!(big.iterations > moves && big.iterations <= 3_000, "{big:?}");
}

#[test]
fn greedy_takes_an_immediate_win() {
    let g = game("mnk", &Variant::preset("tictactoe"));
    let mut seen = 0;
    for s in positions(&g, 30, 1) {
        let wins = |m| {
            let next = s.apply(&m).unwrap();
            next.is_terminal() && next.returns()[s.current_player().unwrap() as usize] > 0
        };
        if s.legal_moves().into_iter().any(wins) {
            seen += 1;
            assert!(wins(GreedyBot::new(1).choose(&s)));
        }
    }
    assert!(seen > 0);
}

#[test]
fn greedy_picks_the_best_scored_child() {
    let g = game("kalah", &Variant::default());
    let h = Heuristic::builtin(&g).unwrap();
    for s in positions(&g, 2, 5) {
        let me = s.current_player().unwrap();
        let score = |m| {
            let next = s.apply(&m).unwrap();
            let v = minimax(Some(&h), &next, 0, 0);
            if me == 0 { v } else { REWARD_SCALE - v }
        };
        if s.legal_moves()
            .into_iter()
            .any(|m| s.apply(&m).unwrap().is_terminal())
        {
            continue;
        }
        let best = s.legal_moves().into_iter().map(score).max().unwrap();
        // The two seats' rewards sum to the scale up to integer rounding.
        assert!(score(GreedyBot::new(2).choose(&s)) >= best - 1);
    }
}

/// Outside two-player games without chance, alpha-beta is the guided search.
#[test]
fn alpha_beta_falls_back_with_chance_or_more_players() {
    for (id, players) in [("ludo", 2), ("harvest", 3)] {
        let g = game(id, &Variant::default());
        let mut s = State::new(&g, 5, players).unwrap();
        while s.is_chance_node() {
            s = s.apply(&s.sample_chance().unwrap()).unwrap();
        }
        assert_eq!(
            AlphaBetaBot::new(60, 5).search(&s),
            GuidedBot::new(60, 5).search(&s),
            "{id}"
        );
        assert!(s.legal_moves().contains(&GreedyBot::new(5).choose(&s)));
    }
}

#[test]
fn specs_parse_and_round_trip() {
    for text in ["greedy", "alphabeta:500"] {
        assert_eq!(BotSpec::parse(text).unwrap().label(), text);
    }
    for bad in ["greedy:1", "alphabeta", "alphabeta:x", "alphabeta:5:1"] {
        assert!(BotSpec::parse(bad).is_err(), "{bad}");
    }
}
