//! Prints a fingerprint of bot decisions and a balance report. CI runs it natively and on
//! wasm32 (WASI, under Node) and requires identical output.
//!
//! ```text
//! cargo run --release -p gm-bot --example determinism > native.txt
//! cargo build --release -p gm-bot --example determinism --target wasm32-wasip1
//! node --no-warnings crates/gm-bot/scripts/run-wasi.mjs target/wasm32-wasip1/release/examples/determinism.wasm > wasm.txt
//! diff native.txt wasm.txt
//! ```

use gm_bot::heuristic::BUILTIN_BOTS;
use gm_bot::sim::{BotSpec, play_game};
use gm_bot::{Bot, Level, MctsBot, MctsConfig, ReportConfig, balance_report};
use gm_core::builtin::builtin_spec;
use gm_core::{Game, State, Variant};

const MNK: &str = include_str!("../../../games/mnk/spec.json");
const GAMBLE: &str = include_str!("../tests/fixtures/gamble_race.json");

fn moves_line(game: &Game, seed: u64, bots: &mut [Box<dyn Bot>]) -> String {
    let g = play_game(game, seed, bots, 500).unwrap();
    let ms: Vec<String> = g.moves.iter().map(|m| m.to_json()).collect();
    format!("{} {:?}", ms.join(","), g.state.returns())
}

fn main() {
    let ttt = Game::from_json(MNK, &Variant::preset("tictactoe")).unwrap();
    let caro = Game::from_json(
        MNK,
        &Variant::default().with_param("m", 9).with_param("n", 9),
    )
    .unwrap();
    let gamble = Game::from_json(GAMBLE, &Variant::default()).unwrap();

    println!(
        "ttt {}",
        moves_line(&ttt, 1, &mut [Level::Medium.bot(1), Level::Easy.bot(2)])
    );
    println!(
        "caro9 {}",
        moves_line(&caro, 2, &mut [Level::Easy.bot(3), Level::Easy.bot(4)])
    );
    let mut bots: Vec<Box<dyn Bot>> = vec![
        BotSpec::Mcts {
            iterations: 300,
            exploration: 1.0,
        }
        .build(5),
        Level::Random.bot(6),
        Level::Easy.bot(7),
    ];
    println!("gamble3 {}", moves_line(&gamble, 3, &mut bots));

    let s = State::new(&caro, 0, 2).unwrap();
    let r = MctsBot::new(MctsConfig::new(2_000, 9)).search(&s);
    println!("search {}", serde_json::to_string(&r).unwrap());

    for (id, _) in BUILTIN_BOTS {
        let game = Game::from_json(builtin_spec(id).unwrap(), &Variant::default()).unwrap();
        let bot = Level::Easy.spec_for(&game);
        println!(
            "{id} {}",
            moves_line(&game, 11, &mut [bot.build(1), bot.build(2)])
        );
        let s = State::new(&game, 0, 2).unwrap();
        let r = Level::Medium.spec_for(&game).search(3, &s);
        println!("{id} search {}", serde_json::to_string(&r).unwrap());
        for text in ["greedy", "alphabeta:2000"] {
            let bot = BotSpec::parse(text).unwrap();
            println!(
                "{id} {text} {}",
                moves_line(&game, 12, &mut [bot.build(1), bot.build(2)])
            );
        }
    }

    for (id, preset, text) in [
        ("royal-game-of-ur", "chuan", "expectiminimax:2000"),
        ("nim", "chuan", "retro:50000"),
    ] {
        let game = Game::from_json(builtin_spec(id).unwrap(), &Variant::preset(preset)).unwrap();
        let bot = BotSpec::parse(text).unwrap();
        println!(
            "{id} {text} {}",
            moves_line(&game, 13, &mut [bot.build(1), bot.build(2)])
        );
    }

    let mut cfg = ReportConfig::new(2, 300, 1);
    cfg.skill_games = 10;
    println!("{}", balance_report(&ttt, &cfg).unwrap().to_json_pretty());
}
