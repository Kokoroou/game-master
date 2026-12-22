//! In các ván do engine native chơi (JSON Lines) để test Python so sánh từng nước. Không cần Python.
//!
//! ```text
//! cargo run --release -p gm-py --example native_games > native.jsonl
//! ```

use gm_bot::rng::derive;
use gm_bot::sim::{BotSpec, play_game};
use gm_core::builtin::{BUILTIN, builtin_spec};
use gm_core::playout::random_playout;
use gm_core::{Game, Move, State, Variant};
use serde_json::{Value, json};

/// `bots` rỗng: ván ngẫu nhiên của `gm simulate`. `options`: số nước hợp lệ trước mỗi nước đi.
fn print(game: &Game, bots: &[String], state: &State, moves: &[Move]) {
    let mut at = State::new(game, state.seed(), state.players()).unwrap();
    let mut options = Vec::new();
    for mv in moves {
        options.push(at.legal_moves().len());
        at = at.apply(mv).unwrap();
    }
    let parse = |s: String| serde_json::from_str::<Value>(&s).unwrap();
    println!(
        "{}",
        json!({
            "game": game.id(),
            "params": game.params(),
            "spec_hash": game.spec_hash(),
            "seed": state.seed(),
            "players": state.players(),
            "bots": bots,
            "moves": moves.iter().map(|m| parse(m.to_json())).collect::<Vec<_>>(),
            "options": options,
            "final": parse(state.to_json()),
        })
    );
}

const MAX_DECISIONS: u32 = 40;

fn main() {
    for (_, spec) in BUILTIN {
        let game = Game::from_json(spec, &Variant::default()).unwrap();
        let (min, max) = game.player_range();
        for players in min..=max {
            // Seed lớn hơn 2^53 để bắt lỗi mất chính xác khi qua JSON hoặc số thực.
            for seed in [1, u64::MAX - 1] {
                let (state, moves) = random_playout(&game, seed, players).unwrap();
                print(&game, &[], &state, &moves);
            }
            bots(&game, &vec!["guided:15"; players as usize], 7);
        }
    }
    let ttt = Variant::preset("tictactoe");
    let ttt = Game::from_json(builtin_spec("mnk").unwrap(), &ttt).unwrap();
    bots(&ttt, &["medium", "easy"], 3);
    let kalah = Game::from_json(builtin_spec("kalah").unwrap(), &Variant::default()).unwrap();
    bots(&kalah, &["easy", "mcts:50:0.7"], 4);
}

fn bots(game: &Game, names: &[&str], seed: u64) {
    let names: Vec<String> = names.iter().map(|s| s.to_string()).collect();
    let mut bots: Vec<_> = (0..)
        .zip(&names)
        .map(|(seat, b)| {
            let spec = BotSpec::parse_for(b, game).unwrap();
            spec.build(derive(seed, 1000 + seat))
        })
        .collect();
    let g = play_game(game, seed, &mut bots, MAX_DECISIONS).unwrap();
    print(game, &names, &g.state, &g.moves);
}
