//! Batch games between bots.
//!
//! Game `i` of a series uses the game seed `rng::derive(seed, i)`; the bot in seat `s` gets the
//! seed `rng::derive(game_seed, 1000 + s)`. Games are independent and results are collected in
//! index order, so a series gives the same results whatever the number of threads (rayon is used
//! on native when the `parallel` feature is on, which is the default).

use gm_core::{Game, Move, Outcome, RuleError, State};
use serde::{Deserialize, Serialize};

use crate::rng::derive;
use crate::{
    AlphaBetaBot, Bot, ExpectiminimaxBot, GreedyBot, GuidedBot, Level, MctsBot, MctsConfig,
    RandomBot, RetroBot, SearchResult, TheoryBot,
};

/// Serializable bot description (bots are built per game from a derived seed).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BotSpec {
    Random,
    Mcts {
        iterations: u32,
        exploration: f64,
    },
    /// [`GuidedBot`]: heuristic search, plain MCTS in games without a heuristic.
    Guided {
        iterations: u32,
        /// `None` = the constant of the game's `bot.json`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        exploration: Option<f64>,
    },
    /// [`TheoryBot`]: exact play in games with a `theory.json`, plain MCTS elsewhere.
    Theory,
    /// [`GreedyBot`]: the best position one ply ahead.
    Greedy,
    /// [`AlphaBetaBot`]: `nodes` positions per move; guided search with chance or 3+ players.
    #[serde(rename = "alphabeta")]
    AlphaBeta {
        nodes: u32,
    },
    /// [`ExpectiminimaxBot`]: `nodes` positions per move, chance averaged; guided search with
    /// 3+ players.
    Expectiminimax {
        nodes: u32,
    },
    /// [`RetroBot`]: exact play when at most `positions` positions are reachable, guided search
    /// otherwise.
    Retro {
        positions: u32,
    },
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
            BotSpec::Guided {
                iterations,
                exploration,
            } => Box::new(GuidedBot {
                iterations,
                exploration,
                seed,
            }),
            BotSpec::Theory => Box::new(TheoryBot::new(seed)),
            BotSpec::Greedy => Box::new(GreedyBot::new(seed)),
            BotSpec::AlphaBeta { nodes } => Box::new(AlphaBetaBot::new(nodes, seed)),
            BotSpec::Expectiminimax { nodes } => Box::new(ExpectiminimaxBot::new(nodes, seed)),
            BotSpec::Retro { positions } => Box::new(RetroBot::new(positions, seed)),
        }
    }

    /// The bot's move in `state` (not terminal) with its search statistics; the random bot and
    /// chance nodes report no iterations and no moves.
    pub fn search(&self, seed: u64, state: &State) -> SearchResult {
        match *self {
            BotSpec::Mcts {
                iterations,
                exploration,
            } if !state.is_chance_node() => MctsBot::new(MctsConfig {
                exploration,
                ..MctsConfig::new(iterations, seed)
            })
            .search(state),
            BotSpec::Guided {
                iterations,
                exploration,
            } if !state.is_chance_node() => GuidedBot {
                iterations,
                exploration,
                seed,
            }
            .search(state),
            BotSpec::AlphaBeta { nodes } if !state.is_chance_node() => {
                AlphaBetaBot::new(nodes, seed).search(state)
            }
            BotSpec::Expectiminimax { nodes } if !state.is_chance_node() => {
                ExpectiminimaxBot::new(nodes, seed).search(state)
            }
            _ => SearchResult {
                best: self.build(seed).choose(state),
                player: state.current_player().unwrap_or(0),
                iterations: 0,
                moves: Vec::new(),
            },
        }
    }

    /// Like [`Self::parse`], but a level name (`easy`, `medium`, `hard`) means the bot of that
    /// level for `game` ([`Level::spec_for`]).
    pub fn parse_for(s: &str, game: &Game) -> Result<BotSpec, String> {
        match Level::parse(s.trim()) {
            Some(l) => Ok(l.spec_for(game)),
            None => BotSpec::parse(s),
        }
    }

    /// Parses `random`, `easy`, `medium`, `hard` (plain MCTS levels), `mcts:<iterations>` or
    /// `guided:<iterations>`, the last two with an optional `:<exploration>`, `theory`, `greedy`,
    /// `alphabeta:<positions>`, `expectiminimax:<positions>` or `retro:<positions>`.
    pub fn parse(s: &str) -> Result<BotSpec, String> {
        let s = s.trim();
        if let Some(l) = Level::parse(s) {
            return Ok(l.spec());
        }
        if s == "theory" {
            return Ok(BotSpec::Theory);
        }
        if s == "greedy" {
            return Ok(BotSpec::Greedy);
        }
        if let Some(n) = s.strip_prefix("alphabeta:") {
            let nodes = n.parse::<u32>().map_err(|e| e.to_string())?;
            return Ok(BotSpec::AlphaBeta { nodes });
        }
        if let Some(n) = s.strip_prefix("expectiminimax:") {
            let nodes = n.parse::<u32>().map_err(|e| e.to_string())?;
            return Ok(BotSpec::Expectiminimax { nodes });
        }
        if let Some(n) = s.strip_prefix("retro:") {
            let positions = n.parse::<u32>().map_err(|e| e.to_string())?;
            return Ok(BotSpec::Retro { positions });
        }
        let mut parts = s.split(':');
        let kind = parts.next().unwrap_or_default();
        if kind != "mcts" && kind != "guided" {
            return Err(format!(
                "unknown bot `{s}` (random|easy|medium|hard|theory|greedy|alphabeta:N|expectiminimax:N|retro:N|mcts:N[:C]|guided:N[:C])"
            ));
        }
        let iterations = parts
            .next()
            .ok_or(format!("{kind}:<iterations>"))?
            .parse::<u32>()
            .map_err(|e| e.to_string())?;
        let exploration = parts
            .next()
            .map(|c| c.parse::<f64>().map_err(|e| e.to_string()))
            .transpose()?;
        if parts.next().is_some() || exploration.is_some_and(|c| !c.is_finite() || c < 0.0) {
            return Err(format!("bad bot `{s}`"));
        }
        Ok(if kind == "guided" {
            BotSpec::Guided {
                iterations,
                exploration,
            }
        } else {
            BotSpec::Mcts {
                iterations,
                exploration: exploration.unwrap_or(MctsConfig::DEFAULT_EXPLORATION),
            }
        })
    }

    /// Short label, e.g. `random`, `mcts:1000`.
    pub fn label(&self) -> String {
        match *self {
            BotSpec::Random => "random".into(),
            BotSpec::Theory => "theory".into(),
            BotSpec::Greedy => "greedy".into(),
            BotSpec::AlphaBeta { nodes } => format!("alphabeta:{nodes}"),
            BotSpec::Expectiminimax { nodes } => format!("expectiminimax:{nodes}"),
            BotSpec::Retro { positions } => format!("retro:{positions}"),
            BotSpec::Mcts {
                iterations,
                exploration,
            } if exploration == MctsConfig::DEFAULT_EXPLORATION => format!("mcts:{iterations}"),
            BotSpec::Mcts {
                iterations,
                exploration,
            } => format!("mcts:{iterations}:{exploration}"),
            BotSpec::Guided {
                iterations,
                exploration: None,
            } => format!("guided:{iterations}"),
            BotSpec::Guided {
                iterations,
                exploration: Some(c),
            } => format!("guided:{iterations}:{c}"),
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
    run_one_with(game, cfg, index, |_, bot| bot)
}

/// [`run_one`] with every bot passed through `wrap(lineup_entry, bot)` first, e.g. to time its
/// moves. The wrapper must not change the moves chosen.
pub fn run_one_with(
    game: &Game,
    cfg: &SeriesConfig,
    index: u64,
    mut wrap: impl FnMut(usize, Box<dyn Bot>) -> Box<dyn Bot>,
) -> Result<GameSummary, RuleError> {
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
            wrap(b, cfg.lineup[b].build(derive(seed, 1000 + seat as u64)))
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
