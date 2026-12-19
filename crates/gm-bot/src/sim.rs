//! Batch games between bots.
//!
//! Game `i` of a series uses the game seed `rng::derive(seed, i)`; the bot in seat `s` gets the
//! seed `rng::derive(game_seed, 1000 + s)`. Games are independent and results are collected in
//! index order, so a series gives the same results whatever the number of threads (rayon is used
//! on native when the `parallel` feature is on, which is the default).

use gm_core::{Game, Move, Outcome, RuleError, State};
use serde::{Deserialize, Serialize};

use crate::rng::derive;
use crate::{Bot, Level, MctsBot, MctsConfig, RandomBot};

/// Serializable bot description (bots are built per game from a derived seed).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BotSpec {
    Random,
    Mcts { iterations: u32, exploration: f64 },
}

impl BotSpec {
    pub fn build(&self, seed: u64) -> Box<dyn Bot> {
        match *self {
            BotSpec::Random => Box::new(RandomBot::new(seed)),
            BotSpec::Mcts {
                iterations,
                exploration,
            } => Box::new(MctsBot::new(MctsConfig {
                exploration,
                ..MctsConfig::new(iterations, seed)
            })),
        }
    }

    /// Parses `random`, `easy`, `medium`, `hard`, `mcts:<iterations>` or
    /// `mcts:<iterations>:<exploration>`.
    pub fn parse(s: &str) -> Result<BotSpec, String> {
        let s = s.trim();
        if let Some(l) = Level::parse(s) {
            return Ok(l.spec());
        }
        let mut parts = s.split(':');
        if parts.next() != Some("mcts") {
            return Err(format!(
                "unknown bot `{s}` (random|easy|medium|hard|mcts:N[:C])"
            ));
        }
        let iterations = parts
            .next()
            .ok_or("mcts:<iterations>")?
            .parse::<u32>()
            .map_err(|e| e.to_string())?;
        let exploration = match parts.next() {
            Some(c) => c.parse::<f64>().map_err(|e| e.to_string())?,
            None => MctsConfig::DEFAULT_EXPLORATION,
        };
        if parts.next().is_some() || !exploration.is_finite() || exploration < 0.0 {
            return Err(format!("bad bot `{s}`"));
        }
        Ok(BotSpec::Mcts {
            iterations,
            exploration,
        })
    }

    /// Short label, e.g. `random`, `mcts:1000`.
    pub fn label(&self) -> String {
        match *self {
            BotSpec::Random => "random".into(),
            BotSpec::Mcts {
                iterations,
                exploration,
            } if exploration == MctsConfig::DEFAULT_EXPLORATION => format!("mcts:{iterations}"),
            BotSpec::Mcts {
                iterations,
                exploration,
            } => format!("mcts:{iterations}:{exploration}"),
        }
    }
}

/// Outcome of one simulated game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameSummary {
    pub index: u64,
    pub seed: u64,
    /// `seat_of[b]` = seat played by lineup entry `b`.
    pub seat_of: Vec<u8>,
    /// Winning seat; `None` for a draw or a truncated game.
    pub winner: Option<u8>,
    pub returns: Vec<i64>,
    /// Player decisions (chance outcomes not counted).
    pub decisions: u32,
    pub chance_moves: u32,
    /// The game hit `max_decisions` before ending.
    pub truncated: bool,
}

impl GameSummary {
    /// Lineup entry sitting in `seat`.
    pub fn bot_in_seat(&self, seat: u8) -> usize {
        self.seat_of
            .iter()
            .position(|&s| s == seat)
            .expect("seat in range")
    }
}

/// A finished (or truncated) game.
#[derive(Debug, Clone)]
pub struct PlayedGame {
    pub state: State,
    /// All moves, chance outcomes included (a `GameRecord` can be built when not truncated).
    pub moves: Vec<Move>,
    pub decisions: u32,
    pub chance_moves: u32,
    pub truncated: bool,
}

/// Plays one game; `bots[s]` plays seat `s`. Chance nodes follow the game seed. Stops after
/// `max_decisions` player decisions (`truncated`).
pub fn play_game(
    game: &Game,
    seed: u64,
    bots: &mut [Box<dyn Bot>],
    max_decisions: u32,
) -> Result<PlayedGame, RuleError> {
    let players = u8::try_from(bots.len()).map_err(|_| RuleError::BadPlayerCount {
        players: u8::MAX,
        min: game.player_range().0,
        max: game.player_range().1,
    })?;
    let mut state = State::new(game, seed, players)?;
    let mut moves = Vec::new();
    let (mut decisions, mut chance_moves) = (0, 0);
    let mut truncated = false;
    while !state.is_terminal() {
        let mv = if state.is_chance_node() {
            chance_moves += 1;
            state.sample_chance().expect("chance node")
        } else {
            if decisions >= max_decisions {
                truncated = true;
                break;
            }
            decisions += 1;
            let seat = state.current_player().expect("not terminal");
            bots[seat as usize].choose(&state)
        };
        state.apply_in_place(&mv)?;
        moves.push(mv);
    }
    Ok(PlayedGame {
        state,
        moves,
        decisions,
        chance_moves,
        truncated,
    })
}

/// A series of games between a fixed lineup of bots.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SeriesConfig {
    /// One bot per seat; its length is the number of players.
    pub lineup: Vec<BotSpec>,
    pub games: u64,
    pub seed: u64,
    /// Rotate seats: in game `i`, lineup entry `b` sits in seat `(b + i) % players`.
    pub rotate_seats: bool,
    pub max_decisions: u32,
}

/// Runs one game of a series (exposed so callers can stream or parallelise differently).
pub fn run_one(game: &Game, cfg: &SeriesConfig, index: u64) -> Result<GameSummary, RuleError> {
    let players = cfg.lineup.len();
    let seed = derive(cfg.seed, index);
    let shift = if cfg.rotate_seats {
        (index % players as u64) as usize
    } else {
        0
    };
    let seat_of: Vec<u8> = (0..players)
        .map(|b| ((b + shift) % players) as u8)
        .collect();
    let mut bots: Vec<Box<dyn Bot>> = (0..players)
        .map(|seat| {
            let b = seat_of
                .iter()
                .position(|&s| s as usize == seat)
                .expect("permutation");
            cfg.lineup[b].build(derive(seed, 1000 + seat as u64))
        })
        .collect();
    let g = play_game(game, seed, &mut bots, cfg.max_decisions)?;
    let state = g.state;
    let winner = match state.outcome() {
        Some(Outcome::Winner(w)) => Some(w),
        _ => None,
    };
    Ok(GameSummary {
        index,
        seed,
        seat_of,
        winner,
        returns: state.returns(),
        decisions: g.decisions,
        chance_moves: g.chance_moves,
        truncated: g.truncated,
    })
}

/// Runs `cfg.games` games; results are in game-index order and independent of thread count.
pub fn run_series(game: &Game, cfg: &SeriesConfig) -> Result<Vec<GameSummary>, RuleError> {
    #[cfg(all(feature = "parallel", not(target_arch = "wasm32")))]
    {
        use rayon::prelude::*;
        (0..cfg.games)
            .into_par_iter()
            .map(|i| run_one(game, cfg, i))
            .collect()
    }
    #[cfg(not(all(feature = "parallel", not(target_arch = "wasm32"))))]
    {
        (0..cfg.games).map(|i| run_one(game, cfg, i)).collect()
    }
}
