//! Balance report v0 for one game/variant: first-player advantage, game length, skill vs luck
//! and termination, with 95% intervals. Deterministic: the same game, config and seed give the
//! same JSON (byte for byte) on every platform and thread count.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use gm_core::{Game, RuleError};
use serde::{Deserialize, Serialize};

use crate::rng::derive;
use crate::sim::{BotSpec, GameSummary, SeriesConfig, run_series};
use crate::stats::{EloEstimate, LengthSummary, Proportion, elo_estimate, length_summary};
use crate::{Level, detmath::round_to};

pub const REPORT_VERSION: u32 = 0;

/// What to simulate.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ReportConfig {
    pub players: u8,
    /// Games of baseline self-play (seat advantage, length, termination).
    pub games: u64,
    /// Games of the skill bot against baseline bots (seats rotated).
    pub skill_games: u64,
    pub seed: u64,
    /// Games stop after this many player decisions and count as truncated (no winner).
    pub max_decisions: u32,
    pub baseline: BotSpec,
    pub skill_bot: BotSpec,
}

impl ReportConfig {
    pub fn new(players: u8, games: u64, seed: u64) -> ReportConfig {
        ReportConfig {
            players,
            games,
            skill_games: games.min(200),
            seed,
            max_decisions: 10_000,
            baseline: BotSpec::Random,
            skill_bot: Level::Easy.spec(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GameInfo {
    pub id: String,
    pub name: String,
    pub params: BTreeMap<String, i64>,
    pub spec_hash: String,
    pub players: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SeatStat {
    pub seat: u8,
    pub wins: Proportion,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SeatAdvantage {
    pub bot: String,
    pub games: u64,
    pub seats: Vec<SeatStat>,
    pub draws: Proportion,
    /// Seat 0 win rate minus the fair share `1 / players` (positive = first-mover advantage).
    pub first_seat_edge: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GameLength {
    /// Lengths count player decisions (chance outcomes excluded).
    pub unit: String,
    pub bot: String,
    pub decisions: LengthSummary,
    pub chance_moves_mean: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SkillVsLuck {
    pub skill_bot: String,
    pub baseline: String,
    pub games: u64,
    pub wins: Proportion,
    pub draws: Proportion,
    /// Win rate of a bot no better than the others: `1 / players`.
    pub fair_share: f64,
    /// Head-to-head Elo of the skill bot over the baseline (2 players only).
    pub elo: Option<EloEstimate>,
    pub decisions: LengthSummary,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Termination {
    pub max_decisions: u32,
    /// Baseline games that hit the move limit.
    pub truncated: Proportion,
    /// Skill-bot games that hit the move limit.
    pub truncated_skill: Proportion,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BalanceReport {
    pub report_version: u32,
    pub game: GameInfo,
    pub config: ReportConfig,
    pub first_player_advantage: SeatAdvantage,
    pub game_length: GameLength,
    pub skill_vs_luck: SkillVsLuck,
    pub termination: Termination,
}

/// Runs the simulations and builds the report.
pub fn balance_report(game: &Game, cfg: &ReportConfig) -> Result<BalanceReport, RuleError> {
    let p = cfg.players as usize;
    let base = run_series(
        game,
        &SeriesConfig {
            lineup: vec![cfg.baseline; p],
            games: cfg.games,
            seed: derive(cfg.seed, 1),
            rotate_seats: false,
            max_decisions: cfg.max_decisions,
        },
    )?;
    let mut lineup = vec![cfg.baseline; p];
    lineup[0] = cfg.skill_bot;
    let skill = run_series(
        game,
        &SeriesConfig {
            lineup,
            games: cfg.skill_games,
            seed: derive(cfg.seed, 2),
            rotate_seats: true,
            max_decisions: cfg.max_decisions,
        },
    )?;

    let n = base.len() as u64;
    let seats: Vec<SeatStat> = (0..cfg.players)
        .map(|seat| SeatStat {
            seat,
            wins: Proportion::new(count(&base, |g| g.winner == Some(seat)), n),
        })
        .collect();
    let fair = 1.0 / p as f64;
    let first_seat_edge = round_to(seats[0].wins.rate - fair, 4);
    let draws = Proportion::new(count(&base, |g| g.winner.is_none() && !g.truncated), n);

    let base_len: Vec<u32> = base.iter().map(|g| g.decisions).collect();
    let chance_sum: u64 = base.iter().map(|g| g.chance_moves as u64).sum();

    let ns = skill.len() as u64;
    let skill_wins = count(&skill, |g| g.winner == Some(g.seat_of[0]));
    let skill_draws = count(&skill, |g| g.winner.is_none());
    let elo = (p == 2).then(|| {
        let w = skill_wins as u64;
        let d = skill_draws as u64;
        elo_estimate(w, d, ns - w - d)
    });
    let skill_len: Vec<u32> = skill.iter().map(|g| g.decisions).collect();

    Ok(BalanceReport {
        report_version: REPORT_VERSION,
        game: GameInfo {
            id: game.id().to_string(),
            name: game.spec().name.clone(),
            params: game.params().clone(),
            spec_hash: game.spec_hash().to_string(),
            players: cfg.players,
        },
        config: cfg.clone(),
        first_player_advantage: SeatAdvantage {
            bot: cfg.baseline.label(),
            games: n,
            seats,
            draws,
            first_seat_edge,
        },
        game_length: GameLength {
            unit: "player_decisions".into(),
            bot: cfg.baseline.label(),
            decisions: length_summary(&base_len),
            chance_moves_mean: if n == 0 {
                0.0
            } else {
                round_to(chance_sum as f64 / n as f64, 2)
            },
        },
        skill_vs_luck: SkillVsLuck {
            skill_bot: cfg.skill_bot.label(),
            baseline: cfg.baseline.label(),
            games: ns,
            wins: Proportion::new(skill_wins, ns),
            draws: Proportion::new(skill_draws, ns),
            fair_share: round_to(fair, 4),
            elo,
            decisions: length_summary(&skill_len),
        },
        termination: Termination {
            max_decisions: cfg.max_decisions,
            truncated: Proportion::new(count(&base, |g| g.truncated), n),
            truncated_skill: Proportion::new(count(&skill, |g| g.truncated), ns),
        },
    })
}

fn count(games: &[GameSummary], f: impl Fn(&GameSummary) -> bool) -> f64 {
    games.iter().filter(|g| f(g)).count() as f64
}

fn pct(x: f64) -> String {
    format!("{:.1}%", x * 100.0)
}

fn prop(p: &Proportion) -> String {
    format!("{} ({} – {})", pct(p.rate), pct(p.ci95[0]), pct(p.ci95[1]))
}

fn elo_str(x: Option<f64>) -> String {
    x.map_or("∞".into(), |v| format!("{v:+.0}"))
}

impl BalanceReport {
    pub fn to_json_pretty(&self) -> String {
        serde_json::to_string_pretty(self).expect("report serializes") + "\n"
    }

    /// One-page Markdown summary (Vietnamese).
    pub fn to_markdown(&self) -> String {
        let mut s = String::new();
        let g = &self.game;
        let params: Vec<String> = g.params.iter().map(|(k, v)| format!("{k}={v}")).collect();
        let _ = writeln!(
            s,
            "# Báo cáo cân bằng v{}: {}\n",
            self.report_version, g.name
        );
        let _ = writeln!(
            s,
            "- Game: `{}` ({}), {} người, spec `{}`",
            g.id,
            if params.is_empty() {
                "mặc định".into()
            } else {
                params.join(", ")
            },
            g.players,
            &g.spec_hash[..g.spec_hash.len().min(12)]
        );
        let _ = writeln!(
            s,
            "- Seed {}, giới hạn {} nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).\n",
            self.config.seed, self.config.max_decisions
        );

        let a = &self.first_player_advantage;
        let _ = writeln!(s, "## Lợi thế người đi trước\n");
        let _ = writeln!(s, "{} ván, mọi ghế là bot `{}`.\n", a.games, a.bot);
        let _ = writeln!(s, "| Ghế | Tỉ lệ thắng |\n| --- | --- |");
        for st in &a.seats {
            let _ = writeln!(s, "| {} | {} |", st.seat, prop(&st.wins));
        }
        let _ = writeln!(s, "| Hoà | {} |\n", prop(&a.draws));
        let _ = writeln!(
            s,
            "Ghế 0 lệch {:+.1} điểm % so với phần công bằng {}.\n",
            a.first_seat_edge * 100.0,
            pct(self.skill_vs_luck.fair_share)
        );

        let l = &self.game_length;
        let _ = writeln!(s, "## Độ dài ván\n");
        let _ = writeln!(
            s,
            "Số nước của người chơi (bot `{}`): trung bình {}, trung vị {}, p95 {}, ngắn nhất {}, dài nhất {}. Kết quả may rủi trung bình {} lần/ván.\n",
            l.bot,
            l.decisions.mean,
            l.decisions.median,
            l.decisions.p95,
            l.decisions.min,
            l.decisions.max,
            l.chance_moves_mean
        );

        let k = &self.skill_vs_luck;
        let _ = writeln!(s, "## Kỹ năng so với may rủi\n");
        let _ = writeln!(
            s,
            "`{}` đấu {} bot `{}` trong {} ván (luân phiên ghế).\n",
            k.skill_bot,
            g.players.saturating_sub(1),
            k.baseline,
            k.games
        );
        let _ = writeln!(
            s,
            "- Tỉ lệ thắng: {} (phần công bằng {})",
            prop(&k.wins),
            pct(k.fair_share)
        );
        let _ = writeln!(s, "- Hoà: {}", prop(&k.draws));
        if let Some(e) = &k.elo {
            let _ = writeln!(
                s,
                "- Elo hơn `{}`: {} ({} – {}), điểm {:.3} ({} thắng, {} hoà, {} thua)",
                k.baseline,
                elo_str(e.elo_diff),
                elo_str(e.ci95[0]),
                elo_str(e.ci95[1]),
                e.score,
                e.wins,
                e.draws,
                e.losses
            );
        }
        let _ = writeln!(
            s,
            "- Độ dài ván: trung bình {}, trung vị {}, p95 {}\n",
            k.decisions.mean, k.decisions.median, k.decisions.p95
        );
        let _ = writeln!(
            s,
            "Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).\n"
        );

        let t = &self.termination;
        let _ = writeln!(s, "## Tính kết thúc\n");
        let _ = writeln!(
            s,
            "Ván chạm giới hạn {} nước: {} với bot `{}`, {} với `{}`.",
            t.max_decisions,
            prop(&t.truncated),
            a.bot,
            prop(&t.truncated_skill),
            k.skill_bot
        );
        s
    }
}
