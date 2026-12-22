//! Duels between bots on one game, with Wilson 95% intervals (reference only, not deterministic
//! when a time budget is used).
//!
//! ```text
//! cargo run --release -p gm-bot --example duel -- <game> <preset|-> <bot A> <bot B> <games> [seed] [A.json] [B.json]
//! ```
//!
//! Bots: `random`, `mcts:N`, `guided:N[:C]` (N simulations), `mcts@MS`, `guided@MS` (MS
//! milliseconds per move). Seats alternate and each pair of games starts with the same two random
//! moves. Optional `bot.json` paths replace the built-in
//! heuristic of `guided` bot A and B (B defaults to the same file as A). A draw counts as half a point in the score.

use std::time::{Duration, Instant};

use gm_bot::rng::derive;
use gm_bot::stats::wilson;
use gm_bot::{Bot, BotFile, GuidedBot, Heuristic, MctsBot, MctsConfig, RandomBot};
use gm_core::builtin::builtin_spec;
use gm_core::{Game, Move, Outcome, State, Variant};
use rayon::prelude::*;

#[derive(Clone, Copy)]
enum Limit {
    Sims(u32),
    Millis(u64),
}

#[derive(Clone, Copy)]
struct Player {
    /// `None` = random bot.
    limit: Option<Limit>,
    guided: bool,
    exploration: Option<f64>,
}

fn parse(s: &str) -> Player {
    let (name, rest) = s.split_at(s.find([':', '@']).unwrap_or(s.len()));
    let mut parts = rest.get(1..).unwrap_or("").split(':');
    let n = parts.next().and_then(|x| x.parse::<u64>().ok());
    Player {
        limit: (name != "random").then(|| {
            let n = n.expect("bot needs N or MS");
            if rest.starts_with('@') {
                Limit::Millis(n)
            } else {
                Limit::Sims(n as u32)
            }
        }),
        guided: name == "guided",
        exploration: parts.next().map(|c| c.parse().expect("exploration")),
    }
}

/// The move and the number of simulations.
fn choose(p: &Player, h: Option<&Heuristic>, seed: u64, state: &State) -> (Move, u32) {
    let Some(limit) = p.limit else {
        return (RandomBot::new(seed).choose(state), 0);
    };
    let exploration = p.exploration;
    let r = match (h.filter(|_| p.guided), limit) {
        (Some(h), limit) => {
            let mut bot = GuidedBot::new(u32::MAX, seed);
            bot.exploration = exploration;
            match limit {
                Limit::Sims(n) => {
                    bot.iterations = n;
                    bot.search_with(h, state)
                }
                Limit::Millis(ms) => bot.search_timed(h, state, Duration::from_millis(ms)),
            }
        }
        (None, limit) => {
            let mut config = MctsConfig::new(u32::MAX, seed);
            config.exploration = exploration.unwrap_or(config.exploration);
            match limit {
                Limit::Sims(n) => {
                    config.iterations = n;
                    MctsBot::new(config).search(state)
                }
                Limit::Millis(ms) => {
                    MctsBot::new(config).search_timed(state, Duration::from_millis(ms))
                }
            }
        }
    };
    (r.best, r.iterations)
}

/// Points of A (2 win, 1 draw, 0 loss), then per bot: simulations and seconds.
type Played = (u32, [u64; 2], [f64; 2]);

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    assert!(
        a.len() >= 5,
        "game preset botA botB games [seed] [A.json] [B.json]"
    );
    let variant = match a[1].as_str() {
        "-" => Variant::default(),
        p => Variant::preset(p),
    };
    let game = Game::from_json(builtin_spec(&a[0]).expect("game id"), &variant).expect("spec");
    let bots = [parse(&a[2]), parse(&a[3])];
    let games: u64 = a[4].parse().expect("games");
    let seed: u64 = a.get(5).map_or(1, |s| s.parse().expect("seed"));
    let load = |path: Option<&String>| match path {
        Some(path) => {
            let text = std::fs::read_to_string(path).expect("bot.json");
            let file: BotFile = serde_json::from_str(&text).expect("bot.json");
            Some(Heuristic::new(&file, &game).expect("bot.json"))
        }
        None => Heuristic::builtin(&game),
    };
    let h = [load(a.get(6)), load(a.get(7).or(a.get(6)))];
    let start = Instant::now();
    let res: Vec<Played> = (0..games)
        .into_par_iter()
        .map(|i| {
            let gs = derive(seed, i);
            let mut s = State::new(&game, gs, 2).expect("two players");
            // Both games of a pair start with the same two random moves, so that deterministic
            // games differ from each other and each bot plays each opening from both seats.
            for ply in 0..2 {
                if !s.is_terminal() && !s.is_chance_node() {
                    let mv = RandomBot::new(derive(seed, 1_000_000 + i / 2 * 2 + ply)).choose(&s);
                    s.apply_in_place(&mv).expect("legal");
                }
            }
            let (mut sims, mut secs) = ([0u64; 2], [0f64; 2]);
            while !s.is_terminal() {
                let mv = match s.sample_chance() {
                    Some(m) => m,
                    None => {
                        let seat = s.current_player().expect("not terminal");
                        let b = (u64::from(seat) + i) as usize % 2;
                        let t = Instant::now();
                        let bot_seed = derive(gs, 1000 + u64::from(seat));
                        let (m, n) = choose(&bots[b], h[b].as_ref(), bot_seed, &s);
                        sims[b] += u64::from(n);
                        secs[b] += t.elapsed().as_secs_f64();
                        m
                    }
                };
                s.apply_in_place(&mv).expect("legal");
            }
            let points = match s.outcome() {
                Some(Outcome::Winner(w)) if (u64::from(w) + i) % 2 == 0 => 2,
                Some(Outcome::Winner(_)) => 0,
                _ => 1,
            };
            (points, sims, secs)
        })
        .collect();
    let count = |p: u32| res.iter().filter(|r| r.0 == p).count();
    let (w, d, l) = (count(2), count(1), count(0));
    // Points of A by the seat it played (even games: seat 0).
    let by_seat = |seat: usize| {
        let points: Vec<u32> = res.iter().skip(seat).step_by(2).map(|r| r.0).collect();
        points.iter().sum::<u32>() as f64 * 50.0 / points.len().max(1) as f64
    };
    let score = w as f64 + d as f64 / 2.0;
    let ci = wilson(score, games, 1.96);
    let us = |b: usize| {
        let n: u64 = res.iter().map(|r| r.1[b]).sum();
        let t: f64 = res.iter().map(|r| r.2[b]).sum();
        if n == 0 { 0.0 } else { t * 1e6 / n as f64 }
    };
    println!(
        "{} {} {} vs {}: W{w} D{d} L{l} score {:.1}% [{:.1}, {:.1}] seat0 {:.0}% seat1 {:.0}% \
         us/sim {:.1} vs {:.1} ({:.0}s)",
        a[0],
        a[1],
        a[2],
        a[3],
        score * 100.0 / games as f64,
        ci[0] * 100.0,
        ci[1] * 100.0,
        by_seat(0),
        by_seat(1),
        us(0),
        us(1),
        start.elapsed().as_secs_f64()
    );
}
