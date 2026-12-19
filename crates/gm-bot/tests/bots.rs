//! Bots on caro/tic-tac-toe and on a toy chance game with 2–4 players.

use gm_bot::sim::{BotSpec, SeriesConfig, run_one, run_series};
use gm_bot::{Bot, Level, MctsBot, MctsConfig, RandomBot, ReportConfig, balance_report};
use gm_core::{Game, Move, State, Variant};

const MNK: &str = include_str!("../../../games/mnk/spec.json");
const GAMBLE: &str = include_str!("fixtures/gamble_race.json");

fn tictactoe() -> Game {
    Game::from_json(MNK, &Variant::preset("tictactoe")).unwrap()
}

fn gamble(target: i64) -> Game {
    Game::from_json(GAMBLE, &Variant::default().with_param("target", target)).unwrap()
}

fn mcts(iterations: u32) -> BotSpec {
    BotSpec::Mcts {
        iterations,
        exploration: MctsConfig::DEFAULT_EXPLORATION,
    }
}

fn series(lineup: Vec<BotSpec>, games: u64, seed: u64) -> SeriesConfig {
    SeriesConfig {
        lineup,
        games,
        seed,
        rotate_seats: true,
        max_decisions: 1_000,
    }
}

fn place(game: &Game, s: &State, r: u32, c: u32) -> State {
    let (_, cols) = game.grid_size();
    s.apply(&Move::new("place", &[("cell", (r * cols + c) as i64)]).unwrap())
        .unwrap()
}

#[test]
fn mcts_takes_the_win_and_blocks() {
    let g = tictactoe();
    let mut bot = MctsBot::new(MctsConfig::new(400, 3));
    // X: (0,0) (0,1); O: (1,1) (2,2). X to move wins at (0,2).
    let mut s = State::new(&g, 0, 2).unwrap();
    for (r, c) in [(0, 0), (1, 1), (0, 1), (2, 2)] {
        s = place(&g, &s, r, c);
    }
    assert_eq!(bot.choose(&s).arg("cell"), Some(2));
    // X: (0,0) (2,1); O: (1,1) (0,2)... O threatens (2,0) via the anti-diagonal; X must block.
    let mut s = State::new(&g, 0, 2).unwrap();
    for (r, c) in [(0, 0), (1, 1), (2, 1), (0, 2)] {
        s = place(&g, &s, r, c);
    }
    assert_eq!(bot.choose(&s).arg("cell"), Some(6));
}

#[test]
fn search_reports_stats_and_is_deterministic() {
    let g = tictactoe();
    let s = State::new(&g, 0, 2).unwrap();
    let bot = MctsBot::new(MctsConfig::new(300, 11));
    let a = bot.search(&s);
    let b = bot.search(&s);
    assert_eq!(a, b);
    assert_eq!(a.iterations, 300);
    assert_eq!(a.moves.len(), 9);
    assert_eq!(a.moves.iter().map(|m| m.visits).sum::<u32>(), 300);
    assert_eq!(a.best, a.moves[0].mv);
    assert!(a.moves.windows(2).all(|w| w[0].visits >= w[1].visits));
    // A different seed may explore differently but still searches.
    let c = MctsBot::new(MctsConfig::new(300, 12)).search(&s);
    assert_eq!(c.iterations, 300);
}

#[test]
fn same_seed_same_move_sequence() {
    let g = gamble(10);
    let cfg = series(vec![mcts(60), BotSpec::Random, BotSpec::Random], 1, 5);
    let play = || {
        let mut bots: Vec<Box<dyn Bot>> = cfg.lineup.iter().map(|b| b.build(99)).collect();
        gm_bot::play_game(&g, 42, &mut bots, 500).unwrap().moves
    };
    let first = play();
    assert!(first.len() > 5);
    assert_eq!(first, play());
    let t = tictactoe();
    let ttt = || {
        let mut bots = vec![Level::Easy.bot(1), Level::Medium.bot(2)];
        gm_bot::play_game(&t, 0, &mut bots, 100).unwrap().moves
    };
    assert_eq!(ttt(), ttt());
}

#[test]
fn random_bot_is_legal_and_seeded() {
    let g = tictactoe();
    let s = State::new(&g, 0, 2).unwrap();
    let mut a = RandomBot::new(1);
    let m = a.choose(&s);
    assert!(s.legal_moves().contains(&m));
    assert_eq!(m, RandomBot::new(1).choose(&s));
    let picks: std::collections::BTreeSet<_> = (0..64)
        .map(|seed| RandomBot::new(seed).choose(&s).arg("cell"))
        .collect();
    assert!(picks.len() > 5);
}

#[test]
fn mcts_beats_random_at_tictactoe() {
    let g = tictactoe();
    let res = run_series(&g, &series(vec![mcts(300), BotSpec::Random], 60, 1)).unwrap();
    let lost = res
        .iter()
        .filter(|r| r.winner.is_some_and(|w| w != r.seat_of[0]))
        .count();
    let won = res
        .iter()
        .filter(|r| r.winner == Some(r.seat_of[0]))
        .count();
    assert!(lost <= 3, "MCTS lost {lost}/60");
    assert!(won >= 40, "MCTS won only {won}/60");
}

#[test]
fn hard_never_loses_tictactoe() {
    let g = tictactoe();
    let res = run_series(
        &g,
        &series(vec![Level::Hard.spec(), BotSpec::Random], 50, 2),
    )
    .unwrap();
    for r in &res {
        assert!(
            r.winner.is_none_or(|w| w == r.seat_of[0]),
            "Hard lost game {}",
            r.index
        );
    }
    // Hard vs Hard should be a draw (perfect play), checked on a few games.
    let res = run_series(
        &g,
        &series(vec![Level::Hard.spec(), Level::Hard.spec()], 4, 3),
    )
    .unwrap();
    assert!(res.iter().all(|r| r.winner.is_none()), "{res:?}");
}

#[test]
fn mcts_prefers_gamble_with_chance_nodes() {
    let g = gamble(12);
    for players in [2u8, 3, 4] {
        let s = State::new(&g, 0, players).unwrap();
        let r = MctsBot::new(MctsConfig::new(600, 1)).search(&s);
        assert_eq!(r.best.action.as_str(), "gamble", "{players} players: {r:?}");
    }
}

#[test]
fn mcts_beats_random_with_three_and_four_players() {
    let g = gamble(12);
    for players in [3usize, 4] {
        let mut lineup = vec![BotSpec::Random; players];
        lineup[0] = mcts(200);
        let res = run_series(&g, &series(lineup, 60, 7)).unwrap();
        let won = res
            .iter()
            .filter(|r| r.winner == Some(r.seat_of[0]))
            .count();
        // Fair share is 1/3 or 1/4 (20 or 15 games of 60).
        assert!(won >= 36, "{players} players: MCTS won {won}/60");
        assert!(res.iter().all(|r| !r.truncated && r.chance_moves > 0));
    }
}

#[test]
fn series_independent_of_threads_and_order() {
    let g = gamble(10);
    let cfg = series(vec![mcts(30), BotSpec::Random, BotSpec::Random], 24, 9);
    let pool = |n| {
        rayon::ThreadPoolBuilder::new()
            .num_threads(n)
            .build()
            .unwrap()
    };
    let one = pool(1).install(|| run_series(&g, &cfg).unwrap());
    let four = pool(4).install(|| run_series(&g, &cfg).unwrap());
    assert_eq!(one, four);
    // Each game is reproducible alone.
    assert_eq!(run_one(&g, &cfg, 17).unwrap(), one[17]);
    // Seats rotate.
    assert_eq!(one[1].seat_of, vec![1, 2, 0]);
}

#[test]
fn truncation_is_reported() {
    let g = gamble(1000);
    let mut cfg = series(vec![BotSpec::Random, BotSpec::Random], 3, 1);
    cfg.max_decisions = 20;
    let res = run_series(&g, &cfg).unwrap();
    assert!(
        res.iter()
            .all(|r| r.truncated && r.winner.is_none() && r.decisions == 20)
    );
}

#[test]
fn report_is_deterministic_and_sane() {
    let g = tictactoe();
    let mut cfg = ReportConfig::new(2, 400, 1);
    cfg.skill_games = 20;
    let a = balance_report(&g, &cfg).unwrap();
    let b = balance_report(&g, &cfg).unwrap();
    assert_eq!(a.to_json_pretty(), b.to_json_pretty());
    // Random tic-tac-toe: seat 0 wins ~58%, seat 1 ~29%, draws ~13%.
    let fpa = &a.first_player_advantage;
    assert!(fpa.seats[0].wins.ci95[0] > 0.5, "{fpa:?}");
    assert!(fpa.seats[1].wins.ci95[1] < 0.4);
    assert!(fpa.first_seat_edge > 0.0);
    assert!(a.game_length.decisions.min >= 5 && a.game_length.decisions.max <= 9);
    assert_eq!(a.termination.truncated.count, 0.0);
    assert!(a.skill_vs_luck.wins.rate > 0.6);
    assert!(a.skill_vs_luck.elo.is_some());
    let md = a.to_markdown();
    assert!(md.contains("Lợi thế người đi trước") && md.contains("Elo"));
    // JSON round-trips.
    let back: gm_bot::BalanceReport = serde_json::from_str(&a.to_json_pretty()).unwrap();
    assert_eq!(back, a);
}

#[test]
fn report_with_chance_and_three_players() {
    let g = gamble(10);
    let mut cfg = ReportConfig::new(3, 200, 4);
    cfg.skill_games = 30;
    cfg.skill_bot = mcts(80);
    let r = balance_report(&g, &cfg).unwrap();
    assert_eq!(r.first_player_advantage.seats.len(), 3);
    assert!(r.game_length.chance_moves_mean > 0.0);
    assert!(r.skill_vs_luck.elo.is_none());
    assert!(r.skill_vs_luck.wins.rate > r.skill_vs_luck.fair_share);
}

#[test]
fn bot_spec_parse_and_levels() {
    assert_eq!(BotSpec::parse("random").unwrap(), BotSpec::Random);
    assert_eq!(BotSpec::parse("hard").unwrap(), Level::Hard.spec());
    assert_eq!(BotSpec::parse("mcts:50").unwrap(), mcts(50));
    assert_eq!(
        BotSpec::parse("mcts:50:0.5").unwrap(),
        BotSpec::Mcts {
            iterations: 50,
            exploration: 0.5
        }
    );
    assert!(BotSpec::parse("mcts").is_err() && BotSpec::parse("foo").is_err());
    assert_eq!(mcts(50).label(), "mcts:50");
    let its: Vec<u32> = Level::ALL.iter().map(|l| l.iterations()).collect();
    assert!(its.windows(2).all(|w| w[0] < w[1]));
    assert_eq!(Level::parse("medium"), Some(Level::Medium));
}

/// Heavier check: Hard never loses in 200 games and draws itself (run with `--ignored`).
#[test]
#[ignore]
fn hard_tictactoe_long() {
    let g = tictactoe();
    let res = run_series(
        &g,
        &series(vec![Level::Hard.spec(), BotSpec::Random], 200, 20),
    )
    .unwrap();
    assert!(
        res.iter()
            .all(|r| r.winner.is_none_or(|w| w == r.seat_of[0]))
    );
    let res = run_series(
        &g,
        &series(vec![Level::Hard.spec(), Level::Medium.spec()], 40, 21),
    )
    .unwrap();
    assert!(
        res.iter()
            .all(|r| r.winner.is_none_or(|w| w == r.seat_of[0]))
    );
}
