//! Position evaluation as data: `games/<id>/bot.json`.
//!
//! A [`BotFile`] scores a position for each seat with one [`IntExpr`] of the Rule Spec language.
//! [`crate::GuidedBot`] turns the scores into rewards with [`Heuristic::rewards`]. The file is not part of the rules, so editing it never
//! changes a spec hash. See `docs/adr/0010-bot-heuristics.md`.

use gm_core::spec::IntExpr;
use gm_core::{Game, SeatExpr, SpecError, State};
use serde::{Deserialize, Serialize};

use crate::mcts::REWARD_SCALE;

/// Version of the `bot.json` format.
pub const BOT_VERSION: &str = "0";

/// `(game id, bot.json)` of every built-in game that has a heuristic.
pub const BUILTIN_BOTS: &[(&str, &str)] = &[
    ("kalah", include_str!("../../../games/kalah/bot.json")),
    (
        "o-an-quan",
        include_str!("../../../games/o-an-quan/bot.json"),
    ),
    (
        "dots-and-boxes",
        include_str!("../../../games/dots-and-boxes/bot.json"),
    ),
    (
        "nine-mens-morris",
        include_str!("../../../games/nine-mens-morris/bot.json"),
    ),
    ("reversi", include_str!("../../../games/reversi/bot.json")),
    ("draughts", include_str!("../../../games/draughts/bot.json")),
    ("co-ganh", include_str!("../../../games/co-ganh/bot.json")),
    ("oware", include_str!("../../../games/oware/bot.json")),
    (
        "breakthrough",
        include_str!("../../../games/breakthrough/bot.json"),
    ),
    (
        "fox-and-hounds",
        include_str!("../../../games/fox-and-hounds/bot.json"),
    ),
    (
        "alquerque",
        include_str!("../../../games/alquerque/bot.json"),
    ),
    ("fanorona", include_str!("../../../games/fanorona/bot.json")),
    (
        "fox-and-geese",
        include_str!("../../../games/fox-and-geese/bot.json"),
    ),
    (
        "bagh-chal",
        include_str!("../../../games/bagh-chal/bot.json"),
    ),
    ("tafl", include_str!("../../../games/tafl/bot.json")),
    ("chess", include_str!("../../../games/chess/bot.json")),
    ("xiangqi", include_str!("../../../games/xiangqi/bot.json")),
    ("shatranj", include_str!("../../../games/shatranj/bot.json")),
    ("makruk", include_str!("../../../games/makruk/bot.json")),
    ("congkak", include_str!("../../../games/congkak/bot.json")),
    (
        "royal-game-of-ur",
        include_str!("../../../games/royal-game-of-ur/bot.json"),
    ),
];

/// Contents of `games/<id>/bot.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BotFile {
    pub bot_version: String,
    /// Id of the game the file belongs to.
    pub game: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// UCT exploration constant, in hundredths.
    pub exploration_percent: u32,
    /// Score of a seat (higher is better for it). `{"arg": "seat"}` is the seat number and
    /// `"each"` the seat as a player.
    pub score: IntExpr,
    /// Lead (own score minus the best opponent's) worth halfway between an even game and a win.
    pub scale: IntExpr,
}

/// A [`BotFile`] compiled for one game and its parameters.
pub struct Heuristic {
    pub exploration: f64,
    score: SeatExpr,
    scale: SeatExpr,
}

impl Heuristic {
    pub fn new(file: &BotFile, game: &Game) -> Result<Heuristic, SpecError> {
        let fail = |m: String| Err(SpecError::new(format!("bot.json of `{}`: {m}", file.game)));
        if file.bot_version != BOT_VERSION {
            return fail(format!("unsupported bot_version `{}`", file.bot_version));
        }
        Ok(Heuristic {
            exploration: f64::from(file.exploration_percent) / 100.0,
            score: game.compile_seat_expr(&file.score)?,
            scale: game.compile_seat_expr(&file.scale)?,
        })
    }

    /// The built-in heuristic of `game`, by game id. `None` when there is none or when it does
    /// not fit these rules (for example a custom spec reusing the id with other variables).
    pub fn builtin(game: &Game) -> Option<Heuristic> {
        let (_, json) = BUILTIN_BOTS.iter().find(|(id, _)| *id == game.id())?;
        let file: BotFile = serde_json::from_str(json).ok()?;
        Heuristic::new(&file, game).ok()
    }

    /// Integer reward per seat of an unfinished position, strictly inside `0..REWARD_SCALE`:
    /// `half + half * lead / (|lead| + scale)`, so a real win always beats a good position.
    /// `None` when the evaluation fails (the caller then scores a draw).
    pub fn rewards(&self, state: &mut State) -> Option<Vec<i64>> {
        const MAX_SCORE: i64 = 1_000_000_000;
        let scores: Vec<i64> = (0..state.players())
            .map(|p| state.eval_seat(&self.score, p).ok())
            .collect::<Option<_>>()?;
        let scale = state.eval_seat(&self.scale, 0).ok()?.clamp(1, MAX_SCORE);
        let half = REWARD_SCALE / 2;
        Some(
            (0..scores.len())
                .map(|p| {
                    let rival = (0..scores.len())
                        .filter(|&o| o != p)
                        .map(|o| scores[o])
                        .max()
                        .unwrap_or(scores[p]);
                    let lead = scores[p].saturating_sub(rival).clamp(-MAX_SCORE, MAX_SCORE);
                    half + (half - 1) * lead / (lead.abs() + scale)
                })
                .collect(),
        )
    }
}
