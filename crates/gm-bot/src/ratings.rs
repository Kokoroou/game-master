//! Elo ladders: one scale per game, fitted from games between bots.
//!
//! A [`BotRegistry`] lists the bots of each game with their versions; a [`RatingPlan`] lists the
//! pairs of bots to play, with a fixed number of games per pair. Every game has a seed derived
//! from the plan seed, the scale, the two bots and its index, so games can be played in any order,
//! split over machines and resumed: a [`Ladder`] collects them, and [`Ratings`] (the published
//! file) stores the result of each one.
//!
//! The fit is Bradley–Terry (a draw is half a win) with `Random` fixed at 1000 and a weak prior:
//! [`PRIOR_DRAWS`] virtual draw added to every measured pair. Intervals come from the Fisher
//! information of all bots of the scale. When no chain of points taken links `Random` to a bot
//! (some step was won 100%), the rating has no upper bound: [`Bound::AtLeast`] is reported with
//! the lower end of the interval instead of a point estimate.

use std::collections::{BTreeMap, BTreeSet};

use gm_core::Game;
use serde::{Deserialize, Serialize};

use crate::detmath::{ln, log10, round_to};
use crate::rng::derive;
use crate::sim::{BotSpec, SeriesConfig, run_one};
use crate::stats::Z95;

/// Rating of the `Random` bot in every scale.
pub const ANCHOR_ELO: f64 = 1000.0;
/// Virtual draws added to every measured pair, so the fit always exists.
pub const PRIOR_DRAWS: f64 = 1.0;
/// Pairs with fewer games are kept in the file but not used: normal intervals mean little there.
pub const MIN_GAMES: u64 = 20;
/// Version of the [`Ratings`] file format.
pub const SCHEMA: u32 = 1;
const MAX_DECISIONS: u32 = 10_000;

/// Bots of every game (`games/bots.json`). The major version names the algorithm; a version always
/// means the same configuration, and a new configuration takes the next number. Tags say where a bot is used now and may move.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BotRegistry {
    pub games: Vec<GameBots>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GameBots {
    /// Scale id: a game, or one preset of it.
    pub id: String,
    /// English game name; bots are named `<name> GM Bot <version>`.
    pub name: String,
    pub game: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    pub bots: Vec<RegisteredBot>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RegisteredBot {
    pub version: String,
    /// [`BotSpec`] label, e.g. `guided:1000`.
    pub bot: String,
    /// Any number of tags, e.g. both `hard` and `released`.
    pub tags: Vec<BotTag>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BotTag {
    /// Level of that name on the web.
    Easy,
    Medium,
    Hard,
    /// Used by the public API.
    Released,
}

/// What to measure (`docs/research/bot-ratings/plan.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RatingPlan {
    pub seed: u64,
    pub scales: Vec<ScalePlan>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ScalePlan {
    pub id: String,
    pub pairs: Vec<PairPlan>,
}

/// A pair of bots: a version of the registry, or a reference bot such as `guided:10`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PairPlan {
    pub a: String,
    pub b: String,
    pub games: u64,
}

/// Published results (`docs/research/bot-ratings/ratings.json`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Ratings {
    pub schema: u32,
    pub seed: u64,
    pub anchor_elo: f64,
    pub scales: Vec<ScaleRatings>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScaleRatings {
    pub id: String,
    pub name: String,
    pub game: String,
    pub preset: Option<String>,
    pub spec_hash: String,
    pub bots: Vec<BotRating>,
    pub pairs: Vec<PairResult>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Bound {
    /// Fixed reference (`Random`).
    Anchor,
    /// Point estimate with an interval.
    Estimate,
    /// `elo` is a lower bound.
    AtLeast,
    /// Not connected to `Random` by pairs with enough games, or not bounded from below.
    Unmeasured,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BotRating {
    pub version: String,
    /// Exact bot measured, e.g. `guided:1000`.
    pub bot: String,
    pub bound: Bound,
    pub elo: Option<f64>,
    pub ci95: [Option<f64>; 2],
    /// Games this bot played in the scale.
    pub games: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PairResult {
    pub a: String,
    pub b: String,
    /// Exact bots behind `a` and `b`.
    pub a_bot: String,
    pub b_bot: String,
    pub a_wins: u64,
    pub draws: u64,
    pub b_wins: u64,
    /// Games stopped by the move limit, counted as draws.
    pub truncated: u64,
    /// One letter per planned game: `a` or `b` won, `d` draw, `t` truncated, `-` not played yet.
    pub results: String,
}

impl PairResult {
    fn games(&self) -> u64 {
        self.a_wins + self.draws + self.b_wins
    }
}

/// Rating of one bot relative to the anchor.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Fit {
    pub bound: Bound,
    pub elo: Option<f64>,
    pub ci95: [Option<f64>; 2],
}

/// Fits ratings of `n` bots from `(a, b, points of a, games)`; bot 0 is the anchor.
pub fn fit(n: usize, results: &[(usize, usize, f64, u64)]) -> Vec<Fit> {
    let results: Vec<_> = results.iter().filter(|r| r.3 > 0).collect();
    // `gave[x]` = bots that took points from x; `took[x]` = bots x took points from.
    let mut gave = vec![BTreeSet::new(); n];
    let mut took = vec![BTreeSet::new(); n];
    let mut met = vec![BTreeSet::new(); n];
    for &&(a, b, s, g) in &results {
        met[a].insert(b);
        met[b].insert(a);
        if s > 0.0 {
            gave[b].insert(a);
            took[a].insert(b);
        }
        if s < g as f64 {
            gave[a].insert(b);
            took[b].insert(a);
        }
    }
    let linked = reach(&met);
    // Bounded below: points were taken along a chain from the anchor up to the bot. Bounded
    // above: the anchor took points along a chain up to the bot.
    let below = reach(&gave);
    let above = reach(&took);

    let ids: Vec<usize> = (0..n).filter(|&i| linked[i]).collect();
    let strength = strengths(n, &ids, &results);
    let var = variances(&ids, &results, &strength);
    (0..n)
        .map(|i| {
            let point = ANCHOR_ELO + 400.0 * log10(strength[i] / strength[0]);
            let (bound, elo, ci95) = if i == 0 {
                (Bound::Anchor, Some(ANCHOR_ELO), [None, None])
            } else if !linked[i] || !below[i] {
                (Bound::Unmeasured, None, [None, None])
            } else {
                let half = Z95 * var[&i].sqrt() * 400.0 / ln(10.0);
                let lo = Some(round_to(point - half, 0));
                if above[i] {
                    let hi = Some(round_to(point + half, 0));
                    (Bound::Estimate, Some(round_to(point, 0)), [lo, hi])
                } else {
                    (Bound::AtLeast, lo, [lo, None])
                }
            };
            Fit { bound, elo, ci95 }
        })
        .collect()
}

/// Nodes reachable from node 0.
fn reach(edges: &[BTreeSet<usize>]) -> Vec<bool> {
    let mut seen = vec![false; edges.len()];
    let mut stack = vec![0];
    while let Some(i) = stack.pop() {
        if !std::mem::replace(&mut seen[i], true) {
            stack.extend(&edges[i]);
        }
    }
    seen
}

/// Bradley–Terry strengths by minorisation–maximisation (only `+ - * /`).
fn strengths(n: usize, ids: &[usize], results: &[&(usize, usize, f64, u64)]) -> Vec<f64> {
    let mut g = vec![1.0f64; n];
    for _ in 0..2_000_000 {
        let mut change = 0.0f64;
        for &i in ids {
            let (mut points, mut denom) = (0.0, 0.0);
            for &&(a, b, s, games) in results {
                let m = games as f64 + PRIOR_DRAWS;
                if a == i {
                    points += s + PRIOR_DRAWS / 2.0;
                } else if b == i {
                    points += games as f64 - s + PRIOR_DRAWS / 2.0;
                } else {
                    continue;
                }
                denom += m / (g[a] + g[b]);
            }
            if denom > 0.0 {
                let next = points / denom;
                change = change.max((next / g[i] - 1.0).abs());
                g[i] = next;
            }
        }
        if change < 1e-12 {
            break;
        }
    }
    g
}

/// Variance of every natural-log strength relative to bot 0: diagonal of the inverse of the
/// Fisher information without the anchor's row.
fn variances(
    ids: &[usize],
    results: &[&(usize, usize, f64, u64)],
    g: &[f64],
) -> BTreeMap<usize, f64> {
    let free: Vec<usize> = ids.iter().copied().filter(|&i| i != 0).collect();
    let k = free.len();
    let at = |i: usize| free.iter().position(|&x| x == i);
    // [information | identity], reduced by Gauss–Jordan (the matrix is positive definite).
    let mut m = vec![vec![0.0f64; 2 * k]; k];
    for (r, row) in m.iter_mut().enumerate() {
        row[k + r] = 1.0;
    }
    for &&(a, b, _, games) in results {
        if !ids.contains(&a) {
            continue;
        }
        let p = g[a] / (g[a] + g[b]);
        let w = (games as f64 + PRIOR_DRAWS) * p * (1.0 - p);
        for (x, y) in [(a, b), (b, a)] {
            if let Some(i) = at(x) {
                m[i][i] += w;
                if let Some(j) = at(y) {
                    m[i][j] -= w;
                }
            }
        }
    }
    for c in 0..k {
        let d = m[c][c];
        for v in &mut m[c] {
            *v /= d;
        }
        let pivot = m[c].clone();
        for (r, row) in m.iter_mut().enumerate() {
            let f = row[c];
            if r != c && f != 0.0 {
                for (v, p) in row.iter_mut().zip(&pivot) {
                    *v -= f * p;
                }
            }
        }
    }
    free.iter()
        .enumerate()
        .map(|(r, &i)| (i, m[r][k + r]))
        .collect()
}

/// A registered game with its rules compiled and the pairs to play.
pub struct Scale {
    pub bots: GameBots,
    pub game: Game,
    pub pairs: Vec<PairPlan>,
}

/// Bot of a pair entry: a registered version, else a [`BotSpec`].
fn resolve(bots: &GameBots, entry: &str) -> Result<BotSpec, String> {
    let label = bots
        .bots
        .iter()
        .find(|b| b.version == entry)
        .map_or(entry, |b| b.bot.as_str());
    BotSpec::parse(label).map_err(|e| format!("{}: {e}", bots.id))
}

/// One game to play: scale, pair and game index.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Job {
    pub scale: usize,
    pair: usize,
    index: usize,
}

/// Collects the games of a plan. Letters as in [`PairResult::results`].
pub struct Ladder {
    seed: u64,
    scales: Vec<Scale>,
    /// `[scale][pair]`: the series to play and its letters.
    pairs: Vec<Vec<(SeriesConfig, Vec<u8>)>>,
}

impl Ladder {
    pub fn new(seed: u64, scales: Vec<Scale>) -> Result<Ladder, String> {
        let mut pairs = Vec::new();
        for scale in &scales {
            let id = &scale.bots.id;
            if scale.game.player_range().0 != 2 {
                return Err(format!("{id}: ratings need a 2-player game"));
            }
            if scale.bots.bots.first().is_none_or(|b| b.bot != "random") {
                return Err(format!("{id}: the first bot must be `random` (the anchor)"));
            }
            let mut seen = BTreeSet::new();
            let mut of_scale = Vec::new();
            for pair in &scale.pairs {
                let (a, b) = (
                    resolve(&scale.bots, &pair.a)?,
                    resolve(&scale.bots, &pair.b)?,
                );
                let (la, lb) = (a.label(), b.label());
                let key = (la.clone().min(lb.clone()), la.clone().max(lb.clone()));
                if la == lb || !seen.insert(key) {
                    return Err(format!("{id}: bad pair {} – {}", pair.a, pair.b));
                }
                let cfg = SeriesConfig {
                    lineup: vec![a, b],
                    games: pair.games,
                    seed: derive(seed, fnv1a(&format!("{id}|{la}|{lb}"))),
                    rotate_seats: true,
                    max_decisions: MAX_DECISIONS,
                };
                of_scale.push((cfg, vec![b'-'; pair.games as usize]));
            }
            pairs.push(of_scale);
        }
        Ok(Ladder {
            seed,
            scales,
            pairs,
        })
    }

    pub fn scale_id(&self, scale: usize) -> &str {
        &self.scales[scale].bots.id
    }

    /// Adds games played earlier or elsewhere. Pairs and scales that are not in the plan, or were
    /// played with other rules, are skipped and named in the returned list.
    pub fn absorb(&mut self, from: &Ratings) -> Result<Vec<String>, String> {
        if from.schema != SCHEMA || from.seed != self.seed {
            return Err(format!(
                "results have schema {} and seed {}, expected {SCHEMA} and {}",
                from.schema, from.seed, self.seed
            ));
        }
        let mut skipped = Vec::new();
        for old in &from.scales {
            let Some(s) = self.scales.iter().position(|x| x.bots.id == old.id) else {
                skipped.push(format!("{}: not in the plan", old.id));
                continue;
            };
            if old.spec_hash != self.scales[s].game.spec_hash() {
                skipped.push(format!("{}: the rules changed", old.id));
                continue;
            }
            for p in &old.pairs {
                let found = self.pairs[s].iter_mut().find(|(c, _)| {
                    c.lineup[0].label() == p.a_bot && c.lineup[1].label() == p.b_bot
                });
                let Some((_, letters)) = found else {
                    skipped.push(format!("{}: {} – {} not in the plan", old.id, p.a, p.b));
                    continue;
                };
                for (i, new) in p.results.bytes().enumerate() {
                    if !b"abdt-".contains(&new) {
                        return Err(format!("{}: bad result letter", old.id));
                    }
                    if i >= letters.len() {
                        letters.push(b'-');
                    }
                    match letters[i] {
                        b'-' => letters[i] = new,
                        have if new == b'-' || have == new => {}
                        _ => {
                            return Err(format!(
                                "{}: {} – {} game {i} has two different results",
                                old.id, p.a, p.b
                            ));
                        }
                    }
                }
            }
        }
        Ok(skipped)
    }

    /// Games still to play in shard `k` of `n` (`0 <= k < n`). The split depends only on the plan.
    /// First games of every pair come first, so a run cut short still covers all pairs.
    pub fn missing(&self, k: usize, n: usize) -> Vec<Job> {
        let mut all = Vec::new();
        for (scale, pairs) in self.pairs.iter().enumerate() {
            for (pair, (cfg, letters)) in pairs.iter().enumerate() {
                for (index, &letter) in letters.iter().enumerate().take(cfg.games as usize) {
                    all.push((Job { scale, pair, index }, letter));
                }
            }
        }
        let mut jobs: Vec<Job> = all
            .into_iter()
            .enumerate()
            .filter(|(i, (_, letter))| i % n == k && *letter == b'-')
            .map(|(_, (job, _))| job)
            .collect();
        jobs.sort_by_key(|j| j.index);
        jobs
    }

    /// The game of `job`, ready to play without the ladder.
    pub fn task(&self, job: Job) -> Task {
        Task {
            game: self.scales[job.scale].game.clone(),
            cfg: self.pairs[job.scale][job.pair].0.clone(),
            index: job.index as u64,
        }
    }

    /// Stores the letter returned by [`Task::play`].
    pub fn record(&mut self, job: Job, letter: u8) {
        self.pairs[job.scale][job.pair].1[job.index] = letter;
    }

    /// Fits every scale on the games recorded so far.
    pub fn ratings(&self) -> Ratings {
        let scales = self.scales.iter().zip(&self.pairs).map(|(scale, series)| {
            let pairs = scale
                .pairs
                .iter()
                .zip(series)
                .map(|(p, (cfg, letters))| {
                    let count = |x: u8| letters.iter().filter(|&&l| l == x).count() as u64;
                    PairResult {
                        a: p.a.clone(),
                        b: p.b.clone(),
                        a_bot: cfg.lineup[0].label(),
                        b_bot: cfg.lineup[1].label(),
                        a_wins: count(b'a'),
                        draws: count(b'd') + count(b't'),
                        b_wins: count(b'b'),
                        truncated: count(b't'),
                        results: String::from_utf8_lossy(letters).into_owned(),
                    }
                })
                .collect();
            scale_ratings(scale, pairs)
        });
        Ratings {
            schema: SCHEMA,
            seed: self.seed,
            anchor_elo: ANCHOR_ELO,
            scales: scales.collect(),
        }
    }
}

/// One game of a [`Ladder`].
pub struct Task {
    game: Game,
    cfg: SeriesConfig,
    index: u64,
}

impl Task {
    /// Plays the game and returns its result letter.
    pub fn play(&self) -> Result<u8, String> {
        let g = run_one(&self.game, &self.cfg, self.index).map_err(|e| e.to_string())?;
        Ok(match g.winner {
            Some(w) if w == g.seat_of[0] => b'a',
            Some(_) => b'b',
            None if g.truncated => b't',
            None => b'd',
        })
    }
}

/// 64-bit FNV-1a: a fixed string hash for seed derivation.
fn fnv1a(s: &str) -> u64 {
    s.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| {
        (h ^ b as u64).wrapping_mul(0x0100_0000_01b3)
    })
}

fn scale_ratings(scale: &Scale, pairs: Vec<PairResult>) -> ScaleRatings {
    // Registered versions first (`random` is the anchor, index 0), then reference bots.
    let registered = &scale.bots.bots;
    let mut ids: Vec<&str> = registered.iter().map(|b| b.version.as_str()).collect();
    for p in &pairs {
        for x in [p.a.as_str(), p.b.as_str()] {
            if !ids.contains(&x) {
                ids.push(x);
            }
        }
    }
    let at = |x: &str| ids.iter().position(|&i| i == x).expect("listed");
    let results: Vec<_> = pairs
        .iter()
        .filter(|p| p.games() >= MIN_GAMES)
        .map(|p| {
            let points = p.a_wins as f64 + p.draws as f64 / 2.0;
            (at(&p.a), at(&p.b), points, p.games())
        })
        .collect();
    let fits = fit(ids.len(), &results);
    let bots = registered
        .iter()
        .zip(&fits)
        .map(|(b, f)| BotRating {
            version: b.version.clone(),
            bot: b.bot.clone(),
            bound: f.bound,
            elo: f.elo,
            ci95: f.ci95,
            games: pairs
                .iter()
                .filter(|p| p.a == b.version || p.b == b.version)
                .map(PairResult::games)
                .sum(),
        })
        .collect();
    ScaleRatings {
        id: scale.bots.id.clone(),
        name: scale.bots.name.clone(),
        game: scale.bots.game.clone(),
        preset: scale.bots.preset.clone(),
        spec_hash: scale.game.spec_hash().to_string(),
        bots,
        pairs,
    }
}

impl Ratings {
    pub fn to_json_pretty(&self) -> String {
        serde_json::to_string_pretty(self).expect("serializable") + "\n"
    }

    /// Markdown tables: ratings, then the result of every pair.
    pub fn to_markdown(&self) -> String {
        let mut s = String::from(
            "# Elo của bot theo game\n\nSinh bằng `gm ratings`; cách đo và giới hạn ở [README](README.md).\n\n\
             | Bot | Cấu hình | Elo | Khoảng tin cậy 95% | Số ván |\n| --- | --- | --- | --- | --- |\n",
        );
        let num = |x: Option<f64>| x.map_or("…".to_string(), |v| format!("{v:.0}"));
        for (x, b) in self
            .scales
            .iter()
            .flat_map(|x| x.bots.iter().map(move |b| (x, b)))
        {
            let (elo, ci) = match b.bound {
                Bound::Anchor => (num(b.elo), "mốc".to_string()),
                Bound::Estimate => (
                    num(b.elo),
                    format!("{} – {}", num(b.ci95[0]), num(b.ci95[1])),
                ),
                Bound::AtLeast => (format!("≥ {}", num(b.elo)), "không có cận trên".into()),
                Bound::Unmeasured => ("chưa đo".into(), "—".into()),
            };
            s += &format!(
                "| {} GM Bot {} | `{}` | {elo} | {ci} | {} |\n",
                x.name, b.version, b.bot, b.games
            );
        }
        s += "\n## Kết quả từng cặp\n\n| Game | A | B | A thắng | Hoà | B thắng |\n| --- | --- | --- | --- | --- | --- |\n";
        for x in &self.scales {
            for p in x.pairs.iter().filter(|p| p.games() > 0) {
                s += &format!(
                    "| {} | `{}` | `{}` | {} | {} | {} |\n",
                    x.name, p.a, p.b, p.a_wins, p.draws, p.b_wins
                );
            }
        }
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Level;
    use gm_core::Variant;

    #[test]
    fn known_differences_add_up() {
        // 75% is +191 Elo; many games make the prior negligible.
        let f = fit(3, &[(1, 0, 7500.0, 10000), (2, 1, 7500.0, 10000)]);
        assert_eq!(f[0].bound, Bound::Anchor);
        assert_eq!(f[1].bound, Bound::Estimate);
        assert!((f[1].elo.unwrap() - 1191.0).abs() <= 1.0);
        assert!((f[2].elo.unwrap() - 1382.0).abs() <= 1.0);
        // se = 400 / ln 10 / sqrt(n p (1 - p)), and variances add along the chain.
        let half = |x: &Fit| (x.ci95[1].unwrap() - x.ci95[0].unwrap()) / 2.0;
        assert!((half(&f[1]) - 7.86).abs() < 1.0);
        assert!((half(&f[2]) - 11.1).abs() < 1.0);
    }

    #[test]
    fn clean_sweep_is_a_lower_bound() {
        let f = fit(4, &[(1, 0, 100.0, 100), (2, 1, 60.0, 100)]);
        assert_eq!(f[1].bound, Bound::AtLeast);
        assert_eq!(f[1].ci95, [f[1].elo, None]);
        assert!(f[1].elo.unwrap() > 1300.0);
        // Everything above the sweep is unbounded too; bot 3 never played.
        assert_eq!(f[2].bound, Bound::AtLeast);
        assert_eq!(f[3].bound, Bound::Unmeasured);
        assert_eq!(f[3].elo, None);
    }

    #[test]
    fn a_draw_with_the_anchor_bounds_the_scale() {
        let f = fit(
            3,
            &[(1, 0, 99.5, 100), (2, 1, 60.0, 100), (2, 0, 100.0, 100)],
        );
        assert!(f[1..].iter().all(|x| x.bound == Bound::Estimate));
    }

    fn ladder(extra: &[PairPlan]) -> Result<Ladder, String> {
        let spec = include_str!("../../../games/mnk/spec.json");
        let bot = |version: &str, bot: &str| RegisteredBot {
            version: version.into(),
            bot: bot.into(),
            tags: vec![],
        };
        let mut pairs = vec![pair("1.1", "1.0"), pair("mcts:10", "1.0")];
        pairs.extend_from_slice(extra);
        let scale = Scale {
            bots: GameBots {
                id: "tictactoe".into(),
                name: "TicTacToe".into(),
                game: "mnk".into(),
                preset: Some("tictactoe".into()),
                bots: vec![
                    bot("1.0", "random"),
                    bot("1.1", "mcts:100"),
                    bot("1.2", "mcts:1000"),
                ],
            },
            game: Game::from_json(spec, &Variant::preset("tictactoe")).unwrap(),
            pairs,
        };
        Ladder::new(7, vec![scale])
    }

    fn pair(a: &str, b: &str) -> PairPlan {
        PairPlan {
            a: a.into(),
            b: b.into(),
            games: 20,
        }
    }

    fn play_all(l: &mut Ladder, jobs: Vec<Job>) {
        for j in jobs {
            let r = l.task(j).play().unwrap();
            l.record(j, r);
        }
    }

    #[test]
    fn shards_merge_into_the_full_run() {
        let mut full = ladder(&[]).unwrap();
        // Reverse order: a game does not depend on the ones before it.
        let mut jobs = full.missing(0, 1);
        jobs.reverse();
        play_all(&mut full, jobs);
        let want = full.ratings();

        let mut merged = ladder(&[]).unwrap();
        for k in 0..3 {
            let mut part = ladder(&[]).unwrap();
            let jobs = part.missing(k, 3);
            play_all(&mut part, jobs);
            assert!(part.missing(k, 3).is_empty());
            // Through the file format, as when resuming.
            let file: Ratings = serde_json::from_str(&part.ratings().to_json_pretty()).unwrap();
            assert!(merged.absorb(&file).unwrap().is_empty());
        }
        assert!(merged.missing(0, 1).is_empty());
        assert_eq!(merged.ratings(), want);

        let bots = &want.scales[0].bots;
        assert_eq!((bots[0].games, bots[1].games), (40, 20));
        assert_eq!(bots[2].bound, Bound::Unmeasured);
        let p = &want.scales[0].pairs[0];
        assert!(p.a_wins > p.b_wins);

        // One game short of the minimum: recorded, but the bot stays unmeasured.
        assert_ne!(bots[1].bound, Bound::Unmeasured);
        full.pairs[0][0].1[0] = b'-';
        let short = full.ratings();
        assert_eq!(short.scales[0].bots[1].bound, Bound::Unmeasured);
        assert_eq!(short.scales[0].bots[1].games, 19);
    }

    #[test]
    fn conflicting_or_foreign_results_are_refused() {
        let mut l = ladder(&[]).unwrap();
        let first = l.missing(0, 1)[0];
        l.record(first, b'a');
        let mut other = l.ratings();
        other.scales[0].pairs[0].results.replace_range(..1, "b");
        assert!(l.absorb(&other).is_err());
        let mut other = l.ratings();
        other.seed += 1;
        assert!(l.absorb(&other).is_err());
        let mut other = l.ratings();
        other.scales[0].spec_hash = "x".into();
        assert_eq!(l.absorb(&other).unwrap().len(), 1);
    }

    #[test]
    fn a_pair_is_listed_once() {
        assert!(ladder(&[pair("random", "mcts:100")]).is_err());
        assert!(ladder(&[pair("1.2", "1.1")]).is_ok());
    }

    #[test]
    fn a_bot_can_have_several_tags() {
        let json = r#"{"version": "1.3", "bot": "guided:5000", "tags": ["hard", "released"]}"#;
        let b: RegisteredBot = serde_json::from_str(json).unwrap();
        assert_eq!(b.tags, [BotTag::Hard, BotTag::Released]);
    }

    /// The major version names the algorithm, the same in every game: `0` random, `1` MCTS, `2`
    /// heuristic search.
    #[test]
    fn major_version_names_the_algorithm() {
        let reg: BotRegistry =
            serde_json::from_str(include_str!("../../../games/bots.json")).unwrap();
        for g in &reg.games {
            for b in &g.bots {
                let major = match b.bot.split(':').next().unwrap() {
                    "random" => "0",
                    "mcts" => "1",
                    "guided" => "2",
                    other => panic!("{}: unknown algorithm {other}", g.id),
                };
                assert_eq!(
                    b.version.split('.').next(),
                    Some(major),
                    "{} {}",
                    g.id,
                    b.bot
                );
            }
        }
    }

    /// The registry must describe the bots players meet: a level tag sits on the exact bot of
    /// that level, once per game.
    #[test]
    fn registry_matches_the_levels() {
        let reg: BotRegistry =
            serde_json::from_str(include_str!("../../../games/bots.json")).unwrap();
        for g in &reg.games {
            assert_eq!(g.bots[0].bot, "random", "{}", g.id);
            let versions: BTreeSet<_> = g.bots.iter().map(|b| &b.version).collect();
            assert_eq!(
                versions.len(),
                g.bots.len(),
                "{}: versions are unique",
                g.id
            );
            let Some((_, spec)) = gm_core::builtin::BUILTIN
                .iter()
                .find(|(id, _)| *id == g.game)
            else {
                continue;
            };
            let variant = Variant {
                preset: g.preset.clone(),
                ..Variant::default()
            };
            let game = Game::from_json(spec, &variant).unwrap();
            for (tag, level) in [
                (BotTag::Easy, Level::Easy),
                (BotTag::Medium, Level::Medium),
                (BotTag::Hard, Level::Hard),
            ] {
                let tagged: Vec<_> = g.bots.iter().filter(|b| b.tags.contains(&tag)).collect();
                assert_eq!(tagged.len(), 1, "{} {level}", g.id);
                assert_eq!(tagged[0].bot, level.spec_for(&game).label(), "{}", g.id);
            }
        }
    }
}
