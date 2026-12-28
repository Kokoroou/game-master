//! Expectiminimax. A plain recursion written here is the oracle.

use gm_bot::expectiminimax::value;
use gm_bot::mcts::REWARD_SCALE;
use gm_bot::sim::{BotSpec, SeriesConfig, run_series};
use gm_bot::{Bot, ExpectiminimaxBot, GuidedBot, Heuristic, RandomBot};
use gm_core::builtin::builtin_spec;
use gm_core::{Game, Outcome, State, Variant};

const GAMBLE: &str = include_str!("fixtures/gamble_race.json");

fn ur() -> Game {
    Game::from_json(
        builtin_spec("royal-game-of-ur").unwrap(),
        &Variant::preset("chuan"),
    )
    .unwrap()
}

/// Decision positions reached by random play.
fn positions(game: &Game, games: u64, step: usize) -> Vec<State> {
    let mut out = Vec::new();
    for seed in 0..games {
        let mut s = State::new(game, seed, 2).unwrap();
        let mut bot = RandomBot::new(seed);
        let mut ply = 0;
        while !s.is_terminal() && ply < 80 {
            if !s.is_chance_node() {
                if ply % step == 0 {
                    out.push(s.clone());
                }
                ply += 1;
            }
            s = s.apply(&bot.choose(&s)).unwrap();
        }
    }
    out
}

const FINE: i64 = 1024;
const WIN: i64 = REWARD_SCALE * FINE;

/// Value from seat 0, `depth` decisions ahead; chance events cost no depth.
fn plain(h: Option<&Heuristic>, s: &State, depth: u32, ply: i64) -> i64 {
    match s.outcome() {
        Some(Outcome::Winner(0)) => return WIN - ply,
        Some(Outcome::Winner(_)) => return ply,
        Some(Outcome::Draw) => return WIN / 2,
        None => {}
    }
    if depth == 0 {
        return h
            .and_then(|h| h.rewards(&mut s.clone()))
            .map_or(WIN / 2, |v| v[0] * FINE);
    }
    if s.is_chance_node() {
        let outs = s.chance_outcomes();
        let total: i64 = outs.iter().map(|(_, w)| i64::from(*w)).sum();
        let sum: i64 = outs
            .iter()
            .map(|(m, w)| i64::from(*w) * plain(h, &s.apply(m).unwrap(), depth, ply + 1))
            .sum();
        return sum / total;
    }
    let values = s
        .legal_moves()
        .into_iter()
        .map(|m| plain(h, &s.apply(&m).unwrap(), depth - 1, ply + 1));
    if s.current_player() == Some(0) {
        values.max().unwrap()
    } else {
        values.min().unwrap()
    }
}

/// Tic-tac-toe where a draw scores like a loss.
fn harsh_draws() -> Game {
    let mut spec: serde_json::Value = serde_json::from_str(builtin_spec("mnk").unwrap()).unwrap();
    spec["scoring"] = serde_json::json!({ "win": 1, "loss": 0, "draw": 0 });
    Game::from_json(&spec.to_string(), &Variant::preset("tictactoe")).unwrap()
}

#[test]
fn takes_a_win_in_one_whatever_a_draw_scores() {
    let g = harsh_draws();
    let mut seen = [0, 0];
    for s in positions(&g, 40, 1) {
        let me = s.current_player().unwrap();
        let wins = |m| s.apply(&m).unwrap().outcome() == Some(Outcome::Winner(me));
        if s.legal_moves().into_iter().any(wins) {
            seen[me as usize] += 1;
            let mv = ExpectiminimaxBot::new(20_000, 1).choose(&s);
            assert!(wins(mv), "{}", s.to_json());
        }
    }
    assert!(seen.iter().all(|n| *n > 0), "{seen:?}");
}

#[test]
fn values_are_weighted_averages_over_chance() {
    let gamble = Game::from_json(GAMBLE, &Variant::default()).unwrap();
    for (game, depth) in [(ur(), 2), (gamble, 4)] {
        let h = Heuristic::builtin(&game);
        for s in positions(&game, 2, 5) {
            assert_eq!(
                value(h.as_ref(), &s, depth),
                plain(h.as_ref(), &s, depth, 0),
                "{}",
                s.to_json()
            );
        }
    }
}

#[test]
fn does_not_read_the_game_seed() {
    let g = ur();
    for s in positions(&g, 2, 9) {
        let mut snapshot = s.snapshot();
        snapshot.seed ^= 0xdead_beef;
        let other = State::restore(&g, &snapshot).unwrap();
        let bot = ExpectiminimaxBot::new(2_000, 1);
        assert_eq!(bot.search(&s), bot.search(&other));
    }
}

#[test]
fn searches_legal_repeatable_moves_within_the_budget() {
    let g = ur();
    for s in positions(&g, 2, 7) {
        let a = ExpectiminimaxBot::new(3_000, 4).search(&s);
        assert!(s.legal_moves().contains(&a.best));
        assert_eq!(a, ExpectiminimaxBot::new(3_000, 4).search(&s));
        assert!(a.iterations <= 3_000, "{a:?}");
    }
}

#[test]
fn beats_the_random_bot_at_ur() {
    let series = SeriesConfig {
        lineup: vec![BotSpec::Expectiminimax { nodes: 500 }, BotSpec::Random],
        games: 40,
        seed: 7,
        rotate_seats: true,
        max_decisions: 2_000,
    };
    let games = run_series(&ur(), &series).unwrap();
    let wins = games
        .iter()
        .filter(|g| g.winner == Some(g.seat_of[0]))
        .count();
    assert!(wins >= 34, "{wins}");
}

#[test]
fn more_players_fall_back_to_the_guided_search() {
    let g = Game::from_json(GAMBLE, &Variant::default()).unwrap();
    let s = State::new(&g, 0, 3).unwrap();
    assert_eq!(
        ExpectiminimaxBot::new(60, 5).search(&s),
        GuidedBot::new(60, 5).search(&s)
    );
}

#[test]
fn spec_parses_and_round_trips() {
    let spec = BotSpec::parse("expectiminimax:500").unwrap();
    assert_eq!(spec.label(), "expectiminimax:500");
    for bad in ["expectiminimax", "expectiminimax:x", "expectiminimax:5:1"] {
        assert!(BotSpec::parse(bad).is_err(), "{bad}");
    }
}
