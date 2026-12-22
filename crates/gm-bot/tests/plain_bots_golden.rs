//! Golden games of the plain MCTS bot on the games without a `bot.json`.
//!
//! The fixture was written by the code that predates heuristic bots, so this test proves that
//! caro, ludo and harvest bots still pick exactly the same moves.

use gm_bot::sim::{BotSpec, play_game};
use gm_bot::{Bot, Level};
use gm_core::builtin::builtin_spec;
use gm_core::{Game, Variant};

const GOLDEN: &str = include_str!("fixtures/plain_bots.golden.txt");

fn line(id: &str, variant: Variant, players: u8, seed: u64, bot: BotSpec) -> String {
    let game = Game::from_json(builtin_spec(id).unwrap(), &variant).unwrap();
    let mut bots: Vec<Box<dyn Bot>> = (0..players)
        .map(|s| bot.build(seed * 10 + u64::from(s)))
        .collect();
    let g = play_game(&game, seed, &mut bots, 40).unwrap();
    let moves: Vec<String> = g
        .moves
        .iter()
        .map(|m| {
            let args: Vec<String> = m.args.iter().map(|(_, v)| v.to_string()).collect();
            format!("{}:{}", m.action, args.join("/"))
        })
        .collect();
    format!(
        "{id} p{players} s{seed} {} {}",
        bot.label(),
        moves.join(" ")
    )
}

fn all() -> String {
    let mut out = Vec::new();
    for seed in 1..=2 {
        for bot in [Level::Easy.spec(), Level::Random.spec()] {
            out.push(line("mnk", Variant::preset("tictactoe"), 2, seed, bot));
            let nine = Variant::default().with_param("m", 9).with_param("n", 9);
            out.push(line("mnk", nine, 2, seed, bot));
            out.push(line("ludo", Variant::default(), 4, seed, bot));
            out.push(line("harvest", Variant::default(), 3, seed, bot));
        }
    }
    out.push(line(
        "mnk",
        Variant::preset("tictactoe"),
        2,
        3,
        Level::Medium.spec(),
    ));
    out.join("\n") + "\n"
}

#[test]
fn bots_without_heuristic_are_unchanged() {
    assert_eq!(all(), GOLDEN);
}

/// Prints the fixture (`cargo test ... -- --ignored --nocapture print_golden`).
#[test]
#[ignore]
fn print_golden() {
    std::fs::write(std::env::var("GOLDEN_OUT").expect("GOLDEN_OUT"), all()).unwrap();
}
