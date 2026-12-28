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
//!
//! Next to Elo every scale has an OpenSkill rating ([`crate::openskill`]) with a [`Status`] that
//! says how much it can be trusted. OpenSkill does not know about the first move, so each scale is
//! classified by the score of the first seat ([`Advantage`]); where that advantage is large, two
//! games with swapped seats make one match. Move times ([`crate::timing`]) travel in the same file
//! but never change a result.

use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

use gm_core::Game;
use serde::{Deserialize, Serialize};

use crate::Bot;
use crate::detmath::{ln, log10, round_to};
use crate::openskill::{self, Outcome, Skill};
use crate::results_key::results_key;
use crate::rng::derive;
use crate::sim::{BotSpec, SeriesConfig, run_one, run_one_with};
use crate::stats::Z95;
use crate::timing::{BINS, TimingRun, quantile};

/// Rating of the `Random` bot in every scale.
pub const ANCHOR_ELO: f64 = 1000.0;
/// Virtual draws added to every measured pair, so the fit always exists.
pub const PRIOR_DRAWS: f64 = 1.0;
/// Pairs with fewer games are kept in the file but not used: normal intervals mean little there.
pub const MIN_GAMES: u64 = 20;
/// Version of the [`Ratings`] file format.
pub const SCHEMA: u32 = 1;
const MAX_DECISIONS: u32 = 10_000;
/// Games between searching bots needed before the first move is classified.
pub const MIN_BALANCE_GAMES: u64 = 40;

/// Bots of every game (`games/bots.json`). The major version names the algorithm, numbered by the
/// year it appeared; a version always means the same configuration, and a new configuration takes the
/// next number. Tags say where a bot is used now and may move.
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

/// What to measure (`research/bot-ratings/plan.json`).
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
    /// Line of games evaluated together, e.g. `tictactoe`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<String>,
    /// Balance report made along with the ratings of this scale (read by the run script).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub report: Option<ReportPlan>,
    #[serde(default)]
    pub pairs: Vec<PairPlan>,
    /// Every pair of these bots, on top of `pairs`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub round_robin: Option<RoundRobin>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RoundRobin {
    /// Versions or bots, weakest first: the later one of a pair is its `a`.
    pub bots: Vec<String>,
    /// Games per pair.
    pub games: u64,
    /// Fewer games for pairs with these entries, e.g. a slow bot on a large board.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub games_with: BTreeMap<String, u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReportPlan {
    pub games: u64,
    pub skill_games: u64,
    pub skill_bot: String,
}

impl ScalePlan {
    /// `pairs`, then the pairs of the round robin that are not among them.
    pub fn all_pairs(&self, bots: &GameBots) -> Result<Vec<PairPlan>, String> {
        let mut pairs = self.pairs.clone();
        let Some(rr) = &self.round_robin else {
            return Ok(pairs);
        };
        let key = |a: &str, b: &str| -> Result<[String; 2], String> {
            let mut k = [resolve(bots, a)?.label(), resolve(bots, b)?.label()];
            k.sort();
            Ok(k)
        };
        let mut seen = BTreeSet::new();
        for p in &pairs {
            seen.insert(key(&p.a, &p.b)?);
        }
        for (i, a) in rr.bots.iter().enumerate() {
            for b in &rr.bots[..i] {
                if seen.insert(key(a, b)?) {
                    pairs.push(PairPlan {
                        a: a.clone(),
                        b: b.clone(),
                        games: [a, b]
                            .iter()
                            .filter_map(|x| rr.games_with.get(*x))
                            .fold(rr.games, |n, &m| n.min(m)),
                    });
                }
            }
        }
        Ok(pairs)
    }
}

/// A pair of bots: a version of the registry, or a reference bot such as `guided:10`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PairPlan {
    pub a: String,
    pub b: String,
    pub games: u64,
}

/// Published results (`research/bot-ratings/ratings.json`).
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
    /// First-move advantage measured in these games; absent in files made before it existed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub balance: Option<Balance>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub timing: Vec<TimingRun>,
}

/// Score of the first seat in games between searching bots (`Random` left out).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Balance {
    pub games: u64,
    /// Wins of the first seat plus half the draws, over `games`.
    pub first_score: f64,
    pub draw_rate: f64,
    /// `None` below [`MIN_BALANCE_GAMES`].
    pub advantage: Option<Advantage>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Advantage {
    /// The first seat scores within 3 points of 50%.
    Balanced,
    /// Within 15 points: seats are balanced by playing each as often.
    Slight,
    /// Within 40 points: two games with swapped seats make one match.
    Large,
    /// Further: the same pairing, the first mover almost always wins.
    Decisive,
}

impl Advantage {
    fn of(first_score: f64) -> Advantage {
        let off = (first_score - 0.5).abs();
        if off <= 0.03 {
            Advantage::Balanced
        } else if off <= 0.15 {
            Advantage::Slight
        } else if off <= 0.40 {
            Advantage::Large
        } else {
            Advantage::Decisive
        }
    }

    pub fn paired(self) -> bool {
        matches!(self, Advantage::Large | Advantage::Decisive)
    }
}

/// How far an OpenSkill rating can be trusted.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    #[default]
    Unranked,
    /// 40 games, 5 opponents, 20 games in each seat.
    Provisional,
    /// 100 games, 10 opponents; with a first-move advantage also 50 games in each seat.
    Ranked,
    /// Ranked, 200 games and `sigma` at most 2.
    Established,
}

fn status(t: &Tally, sigma: f64, asymmetric: bool) -> Status {
    let games = t.wins + t.draws + t.losses;
    let seats = t.first.min(games - t.first);
    let opponents = t.opponents.len();
    if games >= 100 && opponents >= 10 && (!asymmetric || seats >= 50) {
        if games >= 200 && sigma <= 2.0 {
            Status::Established
        } else {
            Status::Ranked
        }
    } else if games >= 40 && opponents >= 5 && seats >= 20 {
        Status::Provisional
    } else {
        Status::Unranked
    }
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
    /// Absent in files made before OpenSkill ratings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub openskill: Option<OpenSkill>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OpenSkill {
    pub mu: f64,
    pub sigma: f64,
    /// `mu - 3 sigma`, the order of the board.
    pub ordinal: f64,
    pub status: Status,
    pub wins: u64,
    pub draws: u64,
    pub losses: u64,
    pub opponents: u64,
    /// Games in the first seat.
    pub first_games: u64,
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

/// Played games of a pair as `(index, a_is_first_seat, outcome for a)`. The two bots swap seats
/// after every game, starting with `a` in the first seat.
fn played(p: &PairResult) -> impl Iterator<Item = (usize, bool, Outcome)> + '_ {
    p.results.bytes().enumerate().filter_map(|(i, letter)| {
        let outcome = match letter {
            b'a' => Outcome::Win,
            b'b' => Outcome::Loss,
            b'd' | b't' => Outcome::Draw,
            _ => return None,
        };
        Some((i, i % 2 == 0, outcome))
    })
}

fn balance(pairs: &[PairResult]) -> Balance {
    let (mut games, mut points, mut draws) = (0u64, 0.0, 0u64);
    for p in pairs
        .iter()
        .filter(|p| p.a_bot != "random" && p.b_bot != "random")
    {
        for (_, a_first, outcome) in played(p) {
            games += 1;
            points += match (outcome, a_first) {
                (Outcome::Draw, _) => {
                    draws += 1;
                    0.5
                }
                (Outcome::Win, true) | (Outcome::Loss, false) => 1.0,
                _ => 0.0,
            };
        }
    }
    let share = |x: f64| {
        if games == 0 { 0.0 } else { x / games as f64 }
    };
    let first_score = share(points);
    Balance {
        games,
        first_score: round_to(first_score, 4),
        draw_rate: round_to(share(draws as f64), 4),
        advantage: (games >= MIN_BALANCE_GAMES).then(|| Advantage::of(first_score)),
    }
}

/// Matches fed to OpenSkill, in an order that depends only on the results: by game index, then
/// pair. With `paired`, games `2k` and `2k + 1` make one match won by the higher total.
fn matches(pairs: &[PairResult], ids: &[&str], paired: bool) -> Vec<(usize, usize, Outcome)> {
    let at = |x: &str| ids.iter().position(|&i| i == x).expect("listed");
    let mut order: Vec<&PairResult> = pairs.iter().collect();
    order.sort_by(|x, y| (&x.a_bot, &x.b_bot).cmp(&(&y.a_bot, &y.b_bot)));
    let mut all = Vec::new();
    for p in order {
        let (a, b) = (at(&p.a), at(&p.b));
        let games: BTreeMap<usize, Outcome> = played(p).map(|(i, _, o)| (i, o)).collect();
        for (&i, &o) in &games {
            if !paired {
                all.push((i, a, b, o));
            } else if i % 2 == 0
                && let Some(&second) = games.get(&(i + 1))
            {
                let half = |o| match o {
                    Outcome::Win => 2,
                    Outcome::Draw => 1,
                    Outcome::Loss => 0,
                };
                let total = match (half(o) + half(second)).cmp(&2) {
                    Ordering::Greater => Outcome::Win,
                    Ordering::Equal => Outcome::Draw,
                    Ordering::Less => Outcome::Loss,
                };
                all.push((i / 2, a, b, total));
            }
        }
    }
    // Stable: pairs stay in label order within one index.
    all.sort_by_key(|m| m.0);
    all.into_iter().map(|(_, a, b, o)| (a, b, o)).collect()
}

#[derive(Default, Clone)]
struct Tally {
    wins: u64,
    draws: u64,
    losses: u64,
    first: u64,
    opponents: BTreeSet<usize>,
}

fn tallies(pairs: &[PairResult], ids: &[&str]) -> Vec<Tally> {
    let at = |x: &str| ids.iter().position(|&i| i == x).expect("listed");
    let mut t = vec![Tally::default(); ids.len()];
    for p in pairs {
        let (a, b) = (at(&p.a), at(&p.b));
        for (_, a_first, outcome) in played(p) {
            t[if a_first { a } else { b }].first += 1;
            t[a].opponents.insert(b);
            t[b].opponents.insert(a);
            match outcome {
                Outcome::Draw => {
                    t[a].draws += 1;
                    t[b].draws += 1;
                }
                Outcome::Win => {
                    t[a].wins += 1;
                    t[b].losses += 1;
                }
                Outcome::Loss => {
                    t[a].losses += 1;
                    t[b].wins += 1;
                }
            }
        }
    }
    t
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
    /// `[scale]`: move times by `(run, bot)`.
    timing: Vec<BTreeMap<(String, String), TimingRun>>,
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
        let timing = vec![BTreeMap::new(); scales.len()];
        Ok(Ladder {
            seed,
            scales,
            pairs,
            timing,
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
            if old.spec_hash
                != results_key(&self.scales[s].bots.game, self.scales[s].game.spec_hash())
            {
                skipped.push(format!("{}: the rules or the heuristic changed", old.id));
                continue;
            }
            for t in &old.timing {
                if t.bins.len() != BINS {
                    return Err(format!("{}: bad move time histogram", old.id));
                }
                // The same run seen twice: the later file holds more moves.
                let have = self.timing[s]
                    .entry((t.run.clone(), t.bot.clone()))
                    .or_insert_with(|| t.clone());
                if t.moves() > have.moves() {
                    *have = t.clone();
                }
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

    /// Games `from..from + count` of one pair that have no result yet: a lot handed out by a server.
    pub fn lot(
        &self,
        scale: &str,
        a_bot: &str,
        b_bot: &str,
        from: usize,
        count: usize,
    ) -> Result<Vec<Job>, String> {
        let unknown = || format!("{scale}: {a_bot} – {b_bot} is not in the plan");
        let s = self
            .scales
            .iter()
            .position(|x| x.bots.id == scale)
            .ok_or_else(unknown)?;
        let p = self.pairs[s]
            .iter()
            .position(|(c, _)| c.lineup[0].label() == a_bot && c.lineup[1].label() == b_bot)
            .ok_or_else(unknown)?;
        let (cfg, letters) = &self.pairs[s][p];
        let end = from.saturating_add(count);
        if count == 0 || end > cfg.games as usize {
            return Err(format!("{scale}: games {from}..{end} are not in the plan"));
        }
        Ok((from..end)
            .filter(|&index| letters[index] == b'-')
            .map(|index| Job {
                scale: s,
                pair: p,
                index,
            })
            .collect())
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

    /// Adds the move times (ms on this machine) of one bot of `job`: entry 0 is `a`, 1 is `b`.
    pub fn record_times(&mut self, job: Job, run: &str, speed: f64, entry: usize, ms: &[f64]) {
        let bot = self.pairs[job.scale][job.pair].0.lineup[entry].label();
        let t = self.timing[job.scale]
            .entry((run.to_string(), bot.clone()))
            .or_insert_with(|| TimingRun::new(run, &bot, speed));
        for &x in ms {
            t.add(x);
        }
    }

    /// Fits every scale on the games recorded so far.
    pub fn ratings(&self) -> Ratings {
        let scales = self.scales.iter().zip(&self.pairs).zip(&self.timing);
        let scales = scales.map(|((scale, series), timing)| {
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
            let mut rated = scale_ratings(scale, pairs);
            rated.timing = timing.values().cloned().collect();
            rated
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
        Ok(Self::letter(g))
    }

    /// [`Task::play`] with every bot passed through `wrap` (0 = `a`, 1 = `b`), e.g. to time it.
    pub fn play_with(
        &self,
        wrap: impl FnMut(usize, Box<dyn Bot>) -> Box<dyn Bot>,
    ) -> Result<u8, String> {
        let g = run_one_with(&self.game, &self.cfg, self.index, wrap).map_err(|e| e.to_string())?;
        Ok(Self::letter(g))
    }

    fn letter(g: crate::sim::GameSummary) -> u8 {
        match g.winner {
            Some(w) if w == g.seat_of[0] => b'a',
            Some(_) => b'b',
            None if g.truncated => b't',
            None => b'd',
        }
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
    let balance = balance(&pairs);
    let advantage = balance.advantage.unwrap_or(Advantage::Balanced);
    // Every bot, reference ones included, takes part; only registered bots are listed.
    let mut skills = vec![Skill::default(); ids.len()];
    for (a, b, outcome) in matches(&pairs, &ids, advantage.paired()) {
        (skills[a], skills[b]) = openskill::update(skills[a], skills[b], outcome);
    }
    let tallies = tallies(&pairs, &ids);
    let bots = registered
        .iter()
        .zip(&fits)
        .zip(skills.iter().zip(&tallies))
        .map(|((b, f), (skill, t))| BotRating {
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
            openskill: Some(OpenSkill {
                mu: round_to(skill.mu, 2),
                sigma: round_to(skill.sigma, 2),
                ordinal: round_to(skill.ordinal(), 2),
                status: status(t, skill.sigma, advantage != Advantage::Balanced),
                wins: t.wins,
                draws: t.draws,
                losses: t.losses,
                opponents: t.opponents.len() as u64,
                first_games: t.first,
            }),
        })
        .collect();
    ScaleRatings {
        id: scale.bots.id.clone(),
        name: scale.bots.name.clone(),
        game: scale.bots.game.clone(),
        preset: scale.bots.preset.clone(),
        spec_hash: results_key(&scale.bots.game, scale.game.spec_hash()),
        bots,
        pairs,
        balance: Some(balance),
        timing: Vec::new(),
    }
}

impl Ratings {
    pub fn to_json_pretty(&self) -> String {
        serde_json::to_string_pretty(self).expect("serializable") + "\n"
    }

    /// Markdown tables: ratings, then the result of every pair.
    pub fn to_markdown(&self) -> String {
        let mut s = String::from(
            "# Xếp hạng bot theo game\n\nSinh bằng `gm ratings`; cách đo và giới hạn ở [README](README.md).\n\n\
             | Bot | Cấu hình | Elo | Khoảng tin cậy 95% | OpenSkill (mu ± sigma) | Trạng thái | Thắng/Hoà/Thua \
             | Thời gian mỗi nước (trung vị / p90) | Số ván |\n\
             | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n",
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
            let (skill, status, record) = match &b.openskill {
                Some(o) if b.games > 0 => (
                    format!("{:.1} ({:.1} ± {:.1})", o.ordinal, o.mu, o.sigma),
                    match o.status {
                        Status::Unranked => "chưa xếp hạng",
                        Status::Provisional => "tạm tính",
                        Status::Ranked => "đã xếp hạng",
                        Status::Established => "đã xác lập",
                    },
                    format!("{}/{}/{}", o.wins, o.draws, o.losses),
                ),
                _ => ("—".into(), "—", "—".into()),
            };
            s += &format!(
                "| {} GM Bot {} | `{}` | {elo} | {ci} | {skill} | {status} | {record} | {} | {} |\n",
                x.name,
                b.version,
                b.bot,
                move_time(&x.timing, &b.bot),
                b.games
            );
        }
        s += "\n## Lợi thế đi trước\n\n| Game | Ván giữa bot biết tìm kiếm | Điểm ghế đi trước | Tỉ lệ hoà | Loại |\n\
              | --- | --- | --- | --- | --- |\n";
        for x in &self.scales {
            let Some(bal) = x.balance.filter(|b| b.games > 0) else {
                continue;
            };
            s += &format!(
                "| {} | {} | {:.1}% | {:.1}% | {} |\n",
                x.name,
                bal.games,
                bal.first_score * 100.0,
                bal.draw_rate * 100.0,
                match bal.advantage {
                    None => "chưa đủ ván",
                    Some(Advantage::Balanced) => "hai bên cân bằng",
                    Some(Advantage::Slight) => "đi trước lợi nhẹ",
                    Some(Advantage::Large) => "đi trước lợi lớn (đấu theo cặp)",
                    Some(Advantage::Decisive) => "đi trước gần như chắc thắng (đấu theo cặp)",
                }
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

/// Median and p90 move time of `bot` over all runs, on the reference machine.
fn move_time(timing: &[TimingRun], bot: &str) -> String {
    let mut bins = [0u64; BINS];
    for t in timing.iter().filter(|t| t.bot == bot) {
        for (sum, n) in bins.iter_mut().zip(&t.bins) {
            *sum += n;
        }
    }
    let show = |ms: f64| {
        if ms < 1000.0 {
            format!("{ms:.1} ms")
        } else {
            format!("{:.1} s", ms / 1000.0)
        }
    };
    match (quantile(&bins, 0.5), quantile(&bins, 0.9)) {
        (Some(median), Some(p90)) => format!("{} / {}", show(median), show(p90)),
        _ => "—".into(),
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
    fn a_lot_is_the_unplayed_games_of_a_range() {
        let mut l = ladder(&[]).unwrap();
        let first = l.ratings().scales[0].pairs[0].clone();
        let (id, a, b) = (l.scale_id(0).to_string(), first.a_bot, first.b_bot);
        let jobs = l.lot(&id, &a, &b, 1, 3).unwrap();
        assert_eq!(jobs.iter().map(|j| j.index).collect::<Vec<_>>(), [1, 2, 3]);
        play_all(&mut l, jobs);
        assert!(l.lot(&id, &a, &b, 1, 3).unwrap().is_empty());
        assert_eq!(l.ratings().scales[0].pairs[0].results.find('-'), Some(0));
        assert!(l.lot(&id, &b, &a, 0, 1).is_err());
        assert!(l.lot(&id, &a, &b, 0, 100_000).is_err());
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

    fn result(a: &str, b: &str, results: &str) -> PairResult {
        let count = |x: char| results.chars().filter(|&c| c == x).count() as u64;
        PairResult {
            a: a.into(),
            b: b.into(),
            a_bot: a.into(),
            b_bot: b.into(),
            a_wins: count('a'),
            draws: count('d'),
            b_wins: count('b'),
            truncated: 0,
            results: results.into(),
        }
    }

    #[test]
    fn the_first_seat_is_scored_across_seat_swaps() {
        // Seats swap every game: `ab` is the first mover winning twice.
        let p = [result("mcts:2", "mcts:1", &"ab".repeat(20))];
        let b = balance(&p);
        assert_eq!((b.games, b.first_score), (40, 1.0));
        assert_eq!(b.advantage, Some(Advantage::Decisive));
        // `aa` is the same bot winning from both seats.
        let b = balance(&[result("mcts:2", "mcts:1", &"aa".repeat(20))]);
        assert_eq!(b.advantage, Some(Advantage::Balanced));
        // Games against `random` and short series do not classify.
        let b = balance(&[result("mcts:2", "random", &"ab".repeat(20))]);
        assert_eq!((b.games, b.advantage), (0, None));
        let b = balance(&[result("mcts:2", "mcts:1", "ab")]);
        assert_eq!(b.advantage, None);
    }

    #[test]
    fn a_large_advantage_scores_two_games_as_one_match() {
        let ids = ["x", "y"];
        // Each bot wins once from the first seat: a drawn match. Then `x` wins both.
        let p = [result("x", "y", "abaad")];
        assert_eq!(
            matches(&p, &ids, true),
            [(0, 1, Outcome::Draw), (0, 1, Outcome::Win)]
        );
        assert_eq!(matches(&p, &ids, false).len(), 5);
    }

    #[test]
    fn status_needs_games_opponents_and_seats() {
        let tally = |games: u64, first: u64, opponents: usize| Tally {
            wins: games,
            first,
            opponents: (0..opponents).collect(),
            ..Tally::default()
        };
        assert_eq!(status(&tally(39, 20, 10), 1.0, false), Status::Unranked);
        assert_eq!(status(&tally(40, 20, 5), 5.0, false), Status::Provisional);
        assert_eq!(status(&tally(40, 19, 5), 5.0, false), Status::Unranked);
        assert_eq!(status(&tally(100, 30, 10), 3.0, false), Status::Ranked);
        assert_eq!(status(&tally(100, 30, 10), 3.0, true), Status::Provisional);
        assert_eq!(status(&tally(100, 50, 9), 3.0, false), Status::Provisional);
        assert_eq!(status(&tally(200, 100, 10), 2.0, true), Status::Established);
        assert_eq!(status(&tally(200, 100, 10), 2.1, true), Status::Ranked);
    }

    #[test]
    fn open_skill_and_times_survive_the_file_and_count_once() {
        let mut l = ladder(&[]).unwrap();
        let jobs = l.missing(0, 1);
        play_all(&mut l, jobs.clone());
        l.record_times(jobs[0], "run1", 1.0, 0, &[5.0, 5.0]);
        let file: Ratings = serde_json::from_str(&l.ratings().to_json_pretty()).unwrap();
        let scale = &file.scales[0];
        let strong = scale.bots[1].openskill.as_ref().unwrap();
        let random = scale.bots[0].openskill.as_ref().unwrap();
        assert!(strong.ordinal > random.ordinal);
        assert_eq!(strong.wins + strong.draws + strong.losses, 20);
        assert_eq!((strong.opponents, strong.first_games), (1, 10));
        assert_eq!(scale.timing[0].moves(), 2);

        let mut other = ladder(&[]).unwrap();
        other.absorb(&file).unwrap();
        other.absorb(&file).unwrap();
        other.record_times(jobs[0], "run2", 1.0, 0, &[5.0]);
        let moves: u64 = other.ratings().scales[0]
            .timing
            .iter()
            .map(|t| t.moves())
            .sum();
        assert_eq!(moves, 3);
        assert_eq!(other.ratings().scales[0].bots, scale.bots);
        assert!(other.ratings().to_markdown().contains("ms /"));
    }

    #[test]
    fn files_without_the_new_fields_still_merge() {
        let mut l = ladder(&[]).unwrap();
        let first = l.missing(0, 1)[0];
        l.record(first, b'a');
        let mut json: serde_json::Value =
            serde_json::from_str(&l.ratings().to_json_pretty()).unwrap();
        let scale = &mut json["scales"][0];
        scale.as_object_mut().unwrap().remove("balance");
        for b in scale["bots"].as_array_mut().unwrap() {
            b.as_object_mut().unwrap().remove("openskill");
        }
        let old: Ratings = serde_json::from_value(json).unwrap();
        let mut fresh = ladder(&[]).unwrap();
        assert!(fresh.absorb(&old).unwrap().is_empty());
        assert_eq!(fresh.ratings(), l.ratings());
    }

    #[test]
    fn a_round_robin_adds_the_missing_pairs() {
        let bots = ladder(&[]).unwrap().scales[0].bots.clone();
        let plan: ScalePlan = serde_json::from_str(
            r#"{"id": "tictactoe", "pairs": [{"a": "1.1", "b": "1.0", "games": 400}],
                "round_robin": {"bots": ["1.0", "mcts:10", "1.1"], "games": 40,
                                "games_with": {"mcts:10": 10}}}"#,
        )
        .unwrap();
        let pairs: Vec<_> = plan
            .all_pairs(&bots)
            .unwrap()
            .into_iter()
            .map(|p| (p.a, p.b, p.games))
            .collect();
        let want = [
            ("1.1", "1.0", 400),
            ("mcts:10", "1.0", 10),
            ("1.1", "mcts:10", 10),
        ];
        assert_eq!(
            pairs,
            want.map(|(a, b, g)| (a.to_string(), b.to_string(), g))
        );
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

    /// The major version names the algorithm, the same in every game, in the order the algorithms
    /// appeared: `0` random, `1` theory, `3` greedy, `4` alpha-beta, `5` retrograde analysis, `6`
    /// expectiminimax, `9` MCTS, `11` heuristic search; the numbers in between are kept for
    /// algorithms not yet built.
    #[test]
    fn major_version_names_the_algorithm() {
        let reg: BotRegistry =
            serde_json::from_str(include_str!("../../../games/bots.json")).unwrap();
        for g in &reg.games {
            for b in &g.bots {
                let major = match b.bot.split(':').next().unwrap() {
                    "random" => "0",
                    "theory" => "1",
                    "greedy" => "3",
                    "alphabeta" => "4",
                    "retro" => "5",
                    "expectiminimax" => "6",
                    "mcts" => "9",
                    "guided" => "11",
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

    /// Every scale of the published plan is registered, and in a line every bot can meet the ten
    /// opponents that a `ranked` status asks for.
    #[test]
    fn the_published_plan_can_rank_every_bot_of_a_line() {
        let reg: BotRegistry =
            serde_json::from_str(include_str!("../../../games/bots.json")).unwrap();
        let plan: RatingPlan =
            serde_json::from_str(include_str!("../../../research/bot-ratings/plan.json")).unwrap();
        for scale in &plan.scales {
            let bots = reg.games.iter().find(|g| g.id == scale.id).unwrap();
            let pairs = scale.all_pairs(bots).unwrap();
            if scale.line.is_none() {
                continue;
            }
            for bot in &bots.bots {
                let of_bot: Vec<_> = pairs
                    .iter()
                    .filter(|p| p.a == bot.version || p.b == bot.version)
                    .collect();
                assert!(of_bot.len() >= 10, "{} {}", scale.id, bot.version);
                let games: u64 = of_bot.iter().map(|p| p.games).sum();
                assert!(games >= 100, "{} {}", scale.id, bot.version);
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
