//! `gm`: command line for the Game Master engine.

mod tool;

use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use clap::{Args as ClapArgs, Parser, Subcommand};
use gm_bot::ratings::{BotRegistry, Ladder, RatingPlan, Ratings, Scale};
use gm_bot::sim::{BotSpec, SeriesConfig, run_series};
use gm_bot::stats::{Proportion, elo_estimate, length_summary};
use gm_bot::{Bot, ReportConfig, balance_report};
use gm_core::builtin::BUILTIN;
use gm_core::diff::{SpecDiff, apply_diff, make_diff};
use gm_core::lineage::LineageSource;
use gm_core::playout::random_playout;
use gm_core::reftest::RefSuite;
use gm_core::{Game, GameRecord, Move, RuleSpec, State, Variant, replay};

#[derive(Parser)]
#[command(name = "gm", version, about = "Game Master engine CLI")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Play against a bot in the terminal.
    Play {
        #[command(flatten)]
        game: GameOpts,
        /// Your seat (0 moves first).
        #[arg(long, default_value_t = 0)]
        seat: u8,
        /// Opponent bot: random|easy|medium|hard|theory|greedy|alphabeta:N|expectiminimax:N|retro:N|mcts:N[:C]|guided:N[:C]. Levels use the game's
        /// heuristic (`games/<id>/bot.json`) when it has one.
        #[arg(long, default_value = "random")]
        bot: String,
        #[arg(long, default_value_t = 0)]
        seed: u64,
        /// Write the game record (JSON) to this file at the end.
        #[arg(long)]
        record: Option<PathBuf>,
    },
    /// Random playouts; prints wins per seat and draws.
    Simulate {
        #[command(flatten)]
        game: GameOpts,
        #[arg(long, default_value_t = 1000)]
        games: u64,
        #[arg(long, default_value_t = 0)]
        seed: u64,
        /// Write the first game's record (JSON) to this file.
        #[arg(long)]
        record: Option<PathBuf>,
    },
    /// Games between bots (parallel, seed per game; results independent of thread count).
    Sim {
        #[command(flatten)]
        game: GameOpts,
        /// Comma-separated bots, one per seat: random|easy|medium|hard|theory|greedy|alphabeta:N|expectiminimax:N|retro:N|mcts:N[:C]|guided:N[:C].
        /// Levels use the game's heuristic (`games/<id>/bot.json`) when it has one.
        /// Fewer bots than players: the last one fills the remaining seats.
        #[arg(long, default_value = "easy,random")]
        bots: String,
        #[arg(long, default_value_t = 100)]
        games: u64,
        #[arg(long, default_value_t = 0)]
        seed: u64,
        /// Keep seats fixed (default: rotate seats every game).
        #[arg(long)]
        no_rotate: bool,
        /// Stop a game after this many player decisions (counted as truncated).
        #[arg(long, default_value_t = 10_000)]
        max_moves: u32,
        /// Print JSON instead of text.
        #[arg(long)]
        json: bool,
    },
    /// Balance report v0 (first-player advantage, length, skill vs luck, termination).
    Report {
        #[command(flatten)]
        game: GameOpts,
        /// Baseline self-play games.
        #[arg(long, default_value_t = 2000)]
        games: u64,
        /// Games of the skill bot against baseline bots (default: min(games, 200)).
        #[arg(long)]
        skill_games: Option<u64>,
        #[arg(long, default_value_t = 0)]
        seed: u64,
        /// Skill bot: easy|medium|hard|theory|greedy|alphabeta:N|expectiminimax:N|retro:N|mcts:N[:C]|guided:N[:C] (levels are plain MCTS here, so
        /// reports of different games stay comparable).
        #[arg(long, default_value = "easy", value_parser = BotSpec::parse)]
        skill_bot: BotSpec,
        #[arg(long, default_value_t = 10_000)]
        max_moves: u32,
        /// Output: md, json or both (both prints JSON then Markdown).
        #[arg(long, default_value = "md")]
        format: String,
        /// Write `<out>.json` and `<out>.md` instead of printing.
        #[arg(long)]
        out: Option<PathBuf>,
    },
    /// Elo scale of the bots of each game, from games between bots (deterministic by seed).
    Ratings(RatingsOpts),
    /// Replay a game record and verify its result.
    Replay {
        record: PathBuf,
        /// Spec id or path, if the record has no `game` hint.
        #[arg(long)]
        game: Option<String>,
    },
    /// Random games per second on one core, then the average time to replay one game.
    Bench {
        #[command(flatten)]
        game: GameOpts,
        #[arg(long, default_value_t = 3.0)]
        seconds: f64,
        #[arg(long, default_value_t = 0)]
        seed: u64,
    },
    /// Print a JSON Schema (or write it with --out).
    Schema {
        #[arg(long)]
        out: Option<PathBuf>,
        /// rule-spec, spec-diff (structural variant) or ref-suite (reference tests).
        #[arg(long, default_value = "rule-spec")]
        kind: String,
    },
    /// Family tree of the games under `<root>/games` (specs, presets, structural variants,
    /// `games/families.json`).
    Lineage {
        /// json (the format of `games/lineage.json`) or mermaid.
        #[arg(long, default_value = "json")]
        format: String,
        /// Repository root.
        #[arg(long, default_value = ".")]
        root: PathBuf,
        /// Write to this file instead of printing.
        #[arg(long)]
        out: Option<PathBuf>,
    },
    /// Run a hand-written reference suite (`*.ref.json`) against a spec or variant.
    Reftest {
        /// Reference suite file.
        suite: PathBuf,
        /// Spec id or path, or diff (default: the suite's `variant`).
        #[arg(long)]
        spec: Option<String>,
    },
    /// The commands of the MCP server (`gm-mcp`), with the same JSON input and output.
    Tool(tool::ToolOpts),
    /// Structural variants (diffs on a spec).
    #[command(subcommand)]
    Variant(VariantCmd),
}

#[derive(Subcommand)]
enum VariantCmd {
    /// Apply a diff to its base spec, validate, print the resulting spec (or write it).
    Apply {
        /// Diff file (JSON).
        diff: PathBuf,
        /// Base spec id or path (default: the diff's `base`).
        #[arg(long)]
        base: Option<String>,
        #[arg(long)]
        out: Option<PathBuf>,
    },
    /// Print the diff that turns spec `from` into spec `to`.
    Diff {
        /// Base spec id or path.
        from: String,
        /// Target spec id or path.
        to: String,
    },
}

/// Resumes from `<out>.json`: games already recorded there are not played again.
#[derive(ClapArgs)]
struct RatingsOpts {
    /// Bots of each game, with versions and tags.
    #[arg(long, default_value = "games/bots.json")]
    bots: PathBuf,
    /// Plan file: pairs of bots and games per pair.
    #[arg(long, default_value = "research/bot-ratings/plan.json")]
    plan: PathBuf,
    /// Writes `<out>.json` (every 30 seconds and at the end) and `<out>.md`.
    #[arg(long, default_value = "research/bot-ratings/ratings")]
    out: PathBuf,
    /// Add the games of these result files (shards, or a published file).
    #[arg(long, value_delimiter = ',')]
    merge: Vec<PathBuf>,
    /// Comma-separated scale ids to play.
    #[arg(long, value_delimiter = ',')]
    only: Vec<String>,
    /// Play part K of N, e.g. `1/4`.
    #[arg(long, default_value = "1/1", value_parser = parse_shard)]
    shard: (usize, usize),
    /// Play only these games: `scale,a_bot,b_bot,from,count`.
    #[arg(long, value_parser = parse_lot)]
    lot: Option<LotArg>,
    /// Name under which move times are stored. Runs that resume the same `<out>` may share one.
    #[arg(long, value_parser = parse_run_id)]
    run_id: Option<String>,
    /// Start no new game after this many seconds.
    #[arg(long)]
    time_limit: Option<u64>,
    /// Games played at once (default: all cores).
    #[arg(long)]
    threads: Option<usize>,
    /// Only merge and fit.
    #[arg(long)]
    no_play: bool,
}

#[derive(Clone)]
struct LotArg {
    scale: String,
    a_bot: String,
    b_bot: String,
    from: usize,
    count: usize,
}

fn parse_lot(s: &str) -> Result<LotArg, String> {
    let err = || "expected scale,a_bot,b_bot,from,count".to_string();
    let [scale, a_bot, b_bot, from, count] = s.split(',').collect::<Vec<_>>()[..] else {
        return Err(err());
    };
    Ok(LotArg {
        scale: scale.into(),
        a_bot: a_bot.into(),
        b_bot: b_bot.into(),
        from: from.parse().map_err(|_| err())?,
        count: count.parse().map_err(|_| err())?,
    })
}

fn parse_run_id(s: &str) -> Result<String, String> {
    let ok = (1..=64).contains(&s.len()) && s.bytes().all(|b| b"0123456789abcdef-".contains(&b));
    ok.then(|| s.to_string())
        .ok_or_else(|| "expected up to 64 hex digits or dashes".into())
}

fn parse_shard(s: &str) -> Result<(usize, usize), String> {
    s.split_once('/')
        .and_then(|(k, n)| Some((k.parse().ok()?, n.parse().ok()?)))
        .filter(|&(k, n)| 1 <= k && k <= n)
        .ok_or_else(|| "expected K/N with 1 <= K <= N".into())
}

#[derive(ClapArgs)]
struct GameOpts {
    /// Spec id (`games/<id>/spec.json` or built-in) or path to a spec file.
    #[arg(long, default_value = "mnk")]
    game: String,
    /// Named preset (variant), e.g. `tictactoe`.
    #[arg(long)]
    preset: Option<String>,
    /// Parameter override `name=value`; repeatable.
    #[arg(long = "param", value_parser = parse_param)]
    params: Vec<(String, i64)>,
    /// Number of players (defaults to the spec's minimum).
    #[arg(long)]
    players: Option<u8>,
}

fn parse_param(s: &str) -> Result<(String, i64), String> {
    let (k, v) = s.split_once('=').ok_or("expected name=value")?;
    let v = v.trim().parse::<i64>().map_err(|e| e.to_string())?;
    Ok((k.trim().to_string(), v))
}

type AnyErr = Box<dyn std::error::Error>;

fn load_spec_text(name: &str) -> Result<String, AnyErr> {
    let p = Path::new(name);
    if p.extension().is_some_and(|e| e == "json") && p.exists() {
        return Ok(std::fs::read_to_string(p)?);
    }
    let local = Path::new("games").join(name).join("spec.json");
    if local.exists() {
        return Ok(std::fs::read_to_string(local)?);
    }
    if let Some(path) = find_variant_file(name)? {
        return Ok(std::fs::read_to_string(path)?);
    }
    BUILTIN
        .iter()
        .find(|(id, _)| *id == name)
        .map(|(_, s)| s.to_string())
        .ok_or_else(|| format!("unknown game `{name}`").into())
}

/// `games/*/variants/<file>.json` whose diff id is `id`.
fn find_variant_file(id: &str) -> Result<Option<PathBuf>, AnyErr> {
    let games = Path::new("games");
    if !games.is_dir() {
        return Ok(None);
    }
    let mut dirs: Vec<PathBuf> = std::fs::read_dir(games)?
        .filter_map(|e| e.ok().map(|e| e.path().join("variants")))
        .filter(|p| p.is_dir())
        .collect();
    dirs.sort();
    for d in dirs {
        let mut files: Vec<PathBuf> = std::fs::read_dir(&d)?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .collect();
        files.sort();
        for f in files {
            if f.extension().is_some_and(|e| e == "json")
                && let Ok(diff) = SpecDiff::from_json(&std::fs::read_to_string(&f)?)
                && diff.id == id
            {
                return Ok(Some(f));
            }
        }
    }
    Ok(None)
}

/// Loads a spec by id or path; a structural variant (diff) is applied to its base.
fn load_spec(name: &str) -> Result<RuleSpec, AnyErr> {
    let text = load_spec_text(name)?;
    if SpecDiff::is_diff_json(&text) {
        let diff = SpecDiff::from_json(&text)?;
        let base = load_spec(&diff.base)?;
        return Ok(apply_diff(&base, &diff)?);
    }
    Ok(serde_json::from_str(&text)?)
}

fn load_game(name: &str, variant: &Variant) -> Result<Game, AnyErr> {
    Ok(Game::new(&load_spec(name)?, variant)?)
}

fn write_or_print(out: Option<PathBuf>, s: &str) -> Result<(), AnyErr> {
    match out {
        Some(p) => std::fs::write(p, s)?,
        None => print!("{s}"),
    }
    Ok(())
}

impl GameOpts {
    fn load(&self) -> Result<(Game, u8), AnyErr> {
        let variant = Variant {
            preset: self.preset.clone(),
            params: self.params.iter().cloned().collect(),
        };
        let game = load_game(&self.game, &variant)?;
        let players = self.players.unwrap_or(game.player_range().0);
        Ok((game, players))
    }
}

fn describe(game: &Game) -> String {
    let params: Vec<String> = game
        .params()
        .iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect();
    format!(
        "{} [{}] spec_hash={}",
        game.id(),
        params.join(","),
        game.spec_hash()
    )
}

fn write_record(path: &Path, rec: &GameRecord) -> Result<(), AnyErr> {
    std::fs::write(path, serde_json::to_string_pretty(rec)? + "\n")?;
    println!("record written to {}", path.display());
    Ok(())
}

fn main() -> ExitCode {
    match run(Cli::parse()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}

fn run(cli: Cli) -> Result<(), AnyErr> {
    match cli.cmd {
        Cmd::Schema { out, kind } => {
            use gm_core::schema::*;
            let s = match kind.as_str() {
                "rule-spec" => rule_spec_schema_json(),
                "spec-diff" => spec_diff_schema_json(),
                "ref-suite" => ref_suite_schema_json(),
                k => {
                    return Err(
                        format!("unknown schema `{k}` (rule-spec|spec-diff|ref-suite)").into(),
                    );
                }
            };
            write_or_print(out, &s)?;
        }
        Cmd::Lineage { format, root, out } => {
            let src = LineageSource::load(&root)?;
            src.variant_specs()?;
            let graph = gm_core::lineage::build(&src)?;
            let s = match format.as_str() {
                "json" => graph.to_json_pretty(),
                "mermaid" => graph.to_mermaid(),
                f => return Err(format!("unknown format `{f}` (json|mermaid)").into()),
            };
            write_or_print(out, &s)?;
        }
        Cmd::Reftest { suite, spec } => {
            let suite = RefSuite::from_json(&std::fs::read_to_string(&suite)?)?;
            let name = spec.unwrap_or_else(|| suite.variant.clone());
            let report = suite.run(&load_spec(&name)?);
            for (case, why) in &report.failed {
                println!("FAIL {case}: {why}");
            }
            println!(
                "{name}: {}/{} cases passed",
                report.passed,
                report.passed + report.failed.len()
            );
            if !report.ok() {
                return Err("reference suite failed".into());
            }
        }
        Cmd::Variant(VariantCmd::Apply { diff, base, out }) => {
            let d = SpecDiff::from_json(&std::fs::read_to_string(&diff)?)?;
            let base = load_spec(base.as_deref().unwrap_or(&d.base))?;
            let spec = apply_diff(&base, &d)?;
            let game = Game::new(&spec, &Variant::default())?;
            eprintln!("{}", describe(&game));
            write_or_print(out, &(serde_json::to_string_pretty(&spec)? + "\n"))?;
        }
        Cmd::Variant(VariantCmd::Diff { from, to }) => {
            let d = make_diff(&load_spec(&from)?, &load_spec(&to)?);
            println!("{}", serde_json::to_string_pretty(&d)?);
        }
        Cmd::Simulate {
            game,
            games,
            seed,
            record,
        } => {
            let (game, players) = game.load()?;
            println!("{}", describe(&game));
            let mut wins = vec![0u64; players as usize];
            let (mut draws, mut total_moves) = (0u64, 0u64);
            for i in 0..games {
                let (state, moves) = random_playout(&game, seed.wrapping_add(i), players)?;
                total_moves += moves.len() as u64;
                match state.outcome() {
                    Some(gm_core::Outcome::Winner(w)) => wins[w as usize] += 1,
                    _ => draws += 1,
                }
                if i == 0
                    && let Some(path) = &record
                {
                    write_record(path, &GameRecord::new(&state, moves).expect("terminal"))?;
                }
            }
            println!("games: {games}, seeds {seed}..{}", seed.wrapping_add(games));
            for (seat, w) in wins.iter().enumerate() {
                println!("seat {seat} wins: {w} ({:.1}%)", pct(*w, games));
            }
            println!("draws: {draws} ({:.1}%)", pct(draws, games));
            if games > 0 {
                println!("avg moves: {:.1}", total_moves as f64 / games as f64);
            }
        }
        Cmd::Bench {
            game,
            seconds,
            seed,
        } => {
            let (game, players) = game.load()?;
            println!("{}", describe(&game));
            let budget = Duration::from_secs_f64(seconds);
            let start = Instant::now();
            let (mut n, mut moves) = (0u64, 0u64);
            while start.elapsed() < budget {
                let (_, m) = random_playout(&game, seed.wrapping_add(n), players)?;
                moves += m.len() as u64;
                n += 1;
            }
            let secs = start.elapsed().as_secs_f64();
            println!(
                "{n} games in {secs:.2}s on 1 core: {:.0} games/s, {:.0} moves/s, {:.1} moves/game",
                n as f64 / secs,
                moves as f64 / secs,
                moves as f64 / n.max(1) as f64
            );
            // Replay: records of the first games, each replayed and verified.
            let records: Vec<GameRecord> = (0..n.clamp(1, 200))
                .map(|i| {
                    let (s, m) = random_playout(&game, seed.wrapping_add(i), players)?;
                    Ok(GameRecord::new(&s, m).expect("terminal"))
                })
                .collect::<Result<_, AnyErr>>()?;
            let start = Instant::now();
            let mut worst = Duration::ZERO;
            for rec in &records {
                let t = Instant::now();
                replay(&game, rec)?;
                worst = worst.max(t.elapsed());
            }
            let total = start.elapsed();
            println!(
                "replay: {} games, avg {:.1} us/game, max {:.1} us",
                records.len(),
                total.as_secs_f64() * 1e6 / records.len() as f64,
                worst.as_secs_f64() * 1e6
            );
        }
        Cmd::Replay { record, game } => {
            let rec: GameRecord = serde_json::from_str(&std::fs::read_to_string(&record)?)?;
            let name = game
                .or_else(|| rec.game.clone())
                .ok_or("record has no `game` hint; pass --game")?;
            let variant = Variant {
                preset: None,
                params: rec.params.clone(),
            };
            let game = load_game(&name, &variant)?;
            let state = replay(&game, &rec)?;
            println!("{}", describe(&game));
            println!(
                "replay OK: {} moves, result {}",
                rec.moves.len(),
                serde_json::to_string(&gm_core::GameResult::of(&state).expect("terminal"))?
            );
        }
        Cmd::Play {
            game,
            seat,
            bot,
            seed,
            record,
        } => play(game, seat, &bot, seed, record)?,
        Cmd::Sim {
            game,
            bots,
            games,
            seed,
            no_rotate,
            max_moves,
            json,
        } => sim(game, &bots, games, seed, !no_rotate, max_moves, json)?,
        Cmd::Ratings(opts) => ratings(&opts)?,
        Cmd::Tool(opts) => tool::run(opts)?,
        Cmd::Report {
            game,
            games,
            skill_games,
            seed,
            skill_bot,
            max_moves,
            format,
            out,
        } => {
            let (game, players) = game.load()?;
            let mut cfg = ReportConfig::new(players, games, seed);
            cfg.skill_games = skill_games.unwrap_or(cfg.skill_games);
            cfg.skill_bot = skill_bot;
            cfg.max_decisions = max_moves;
            let start = Instant::now();
            let report = balance_report(&game, &cfg)?;
            eprintln!(
                "{} — report in {:.1}s",
                describe(&game),
                start.elapsed().as_secs_f64()
            );
            let (json, md) = (report.to_json_pretty(), report.to_markdown());
            match out {
                Some(base) => {
                    let j = base.with_extension("json");
                    let m = base.with_extension("md");
                    std::fs::write(&j, json)?;
                    std::fs::write(&m, md)?;
                    eprintln!("written {} and {}", j.display(), m.display());
                }
                None => match format.as_str() {
                    "json" => print!("{json}"),
                    "md" => print!("{md}"),
                    "both" => print!("{json}\n{md}"),
                    f => return Err(format!("unknown format `{f}` (md|json|both)").into()),
                },
            }
        }
    }
    Ok(())
}

fn pct(x: u64, n: u64) -> f64 {
    if n == 0 {
        0.0
    } else {
        100.0 * x as f64 / n as f64
    }
}

fn render(state: &State) -> String {
    if state.game().is_graph_board() {
        return render_pieces(state);
    }
    let (rows, cols) = state.game().grid_size();
    let mut s = String::from("    ");
    for c in 0..cols {
        s += &format!("{c:>3}");
    }
    s.push('\n');
    for r in 0..rows {
        s += &format!("{r:>3} ");
        for c in 0..cols {
            let cell = r * cols + c;
            let ch = match state.cell_owner(cell) {
                None => '.',
                Some(0) => 'X',
                Some(1) => 'O',
                Some(p) => char::from_digit(p as u32 % 10, 10).unwrap_or('?'),
            };
            let mark = if state.last_cell() == Some(cell) {
                '*'
            } else {
                ' '
            };
            s += &format!(" {ch}{mark}");
        }
        s.push('\n');
    }
    s
}

/// Text view of a graph board: variables and every track piece's position.
fn render_pieces(state: &State) -> String {
    let snap = state.snapshot();
    let mut s = String::new();
    for (k, v) in &snap.vars.global {
        s += &format!("{k}={v} ");
    }
    for (k, v) in &snap.vars.per_player {
        s += &format!("{k}={v:?} ");
    }
    for (k, v) in &snap.vars.arrays {
        s += &format!("{k}={v:?} ");
    }
    s.push('\n');
    for seat in 0..snap.players {
        let pieces: Vec<String> = snap
            .pieces
            .iter()
            .filter(|p| p.owner == seat)
            .map(|p| match p.cell {
                None => format!("{}#{}: reserve", p.kind, p.index),
                Some(_) if p.finished => format!("{}#{}: goal", p.kind, p.index),
                Some(c) => format!("{}#{}: step {} (cell {c})", p.kind, p.index, p.progress),
            })
            .collect();
        s += &format!("seat {seat}: {}\n", pieces.join(", "));
    }
    let legal = state.legal_moves();
    if !state.is_terminal() && legal.len() <= 12 {
        let list: Vec<String> = legal.iter().map(|m| m.to_string()).collect();
        s += &format!("legal: {}\n", list.join(" "));
    }
    s
}

/// Parses a JSON move, an empty line (the only legal move), an action name (its unique legal
/// move), `row col` (grid), or one number (the unique legal move with an argument of that
/// value: a cell, a piece index...).
fn parse_move(line: &str, state: &State) -> Option<Move> {
    let line = line.trim();
    if line.starts_with('{') {
        return serde_json::from_str(line).ok();
    }
    if line.is_empty() {
        let legal = state.legal_moves();
        return (legal.len() == 1).then(|| legal[0]);
    }
    if line.chars().all(|c| c.is_ascii_alphabetic() || c == '_') {
        let legal = state.legal_moves();
        let named: Vec<&Move> = legal.iter().filter(|m| m.action.as_str() == line).collect();
        return (named.len() == 1).then(|| *named[0]);
    }
    let nums: Vec<i64> = line
        .split_whitespace()
        .map(|t| t.parse().ok())
        .collect::<Option<_>>()?;
    let (_, cols) = state.game().grid_size();
    let value = match nums.as_slice() {
        [c] => *c,
        [r, c] if !state.game().is_graph_board() && *c >= 0 && *c < cols as i64 => {
            r * cols as i64 + c
        }
        _ => return None,
    };
    let legal = state.legal_moves();
    let cell_moves: Vec<&Move> = legal
        .iter()
        .filter(|m| m.args.len() == 1 && m.args.iter().next().map(|(_, v)| v) == Some(value))
        .collect();
    match cell_moves.as_slice() {
        [m] => Some(**m),
        _ => None,
    }
}

fn sim(
    opts: GameOpts,
    bots: &str,
    games: u64,
    seed: u64,
    rotate: bool,
    max_moves: u32,
    json: bool,
) -> Result<(), AnyErr> {
    let (game, players) = opts.load()?;
    let mut lineup = bots
        .split(',')
        .map(|b| BotSpec::parse_for(b, &game))
        .collect::<Result<Vec<_>, _>>()?;
    if lineup.len() > players as usize {
        return Err(format!("{} bots for {players} players", lineup.len()).into());
    }
    while lineup.len() < players as usize {
        lineup.push(*lineup.last().expect("at least one bot"));
    }
    let cfg = SeriesConfig {
        lineup,
        games,
        seed,
        rotate_seats: rotate,
        max_decisions: max_moves,
    };
    let start = Instant::now();
    let res = run_series(&game, &cfg)?;
    let secs = start.elapsed().as_secs_f64();
    let n = res.len() as u64;
    let lens: Vec<u32> = res.iter().map(|g| g.decisions).collect();
    let bots_out: Vec<serde_json::Value> = cfg
        .lineup
        .iter()
        .enumerate()
        .map(|(b, spec)| {
            let wins = res
                .iter()
                .filter(|g| g.winner == Some(g.seat_of[b]))
                .count();
            serde_json::json!({
                "entry": b,
                "bot": spec.label(),
                "wins": Proportion::new(wins as f64, n),
            })
        })
        .collect();
    let draws = res
        .iter()
        .filter(|g| g.winner.is_none() && !g.truncated)
        .count();
    let truncated = res.iter().filter(|g| g.truncated).count();
    let elo = (players == 2).then(|| {
        let w = res
            .iter()
            .filter(|g| g.winner == Some(g.seat_of[0]))
            .count() as u64;
        let l = res
            .iter()
            .filter(|g| g.winner == Some(g.seat_of[1]))
            .count() as u64;
        elo_estimate(w, n - w - l, l)
    });
    let out = serde_json::json!({
        "game": game.id(),
        "params": game.params(),
        "spec_hash": game.spec_hash(),
        "config": cfg,
        "bots": bots_out,
        "draws": Proportion::new(draws as f64, n),
        "truncated": Proportion::new(truncated as f64, n),
        "elo_first_over_second": elo,
        "decisions": length_summary(&lens),
    });
    if json {
        println!("{}", serde_json::to_string_pretty(&out)?);
        return Ok(());
    }
    println!("{}", describe(&game));
    println!(
        "{n} games, seed {seed}, seats {}, {secs:.2}s",
        if rotate { "rotated" } else { "fixed" }
    );
    for (b, v) in bots_out.iter().enumerate() {
        let p: Proportion = serde_json::from_value(v["wins"].clone())?;
        println!(
            "  [{b}] {:<14} wins {:>6.1}%  (95% CI {:.1}–{:.1}%)",
            cfg.lineup[b].label(),
            p.rate * 100.0,
            p.ci95[0] * 100.0,
            p.ci95[1] * 100.0
        );
    }
    println!(
        "  draws {:.1}%, truncated {:.1}%",
        pct(draws as u64, n),
        pct(truncated as u64, n)
    );
    if let Some(e) = elo {
        let f = |x: Option<f64>| x.map_or("inf".to_string(), |v| format!("{v:+.0}"));
        println!(
            "  Elo [0] over [1]: {} (95% CI {} .. {})",
            f(e.elo_diff),
            f(e.ci95[0]),
            f(e.ci95[1])
        );
    }
    let l = length_summary(&lens);
    println!(
        "  length (player moves): mean {}, median {}, p95 {}",
        l.mean, l.median, l.p95
    );
    Ok(())
}

/// A bot whose move times are collected.
struct Timed {
    bot: Box<dyn Bot>,
    ms: Arc<Mutex<Vec<f64>>>,
}

impl Bot for Timed {
    fn choose(&mut self, state: &State) -> Move {
        let start = Instant::now();
        let mv = self.bot.choose(state);
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        self.ms.lock().expect("no panics").push(ms);
        mv
    }
}

/// Time the calibration workload takes on the reference machine.
const REFERENCE_MS: f64 = 180.0;

/// Factor that expresses times of this machine on the reference one: a fixed search (tic-tac-toe,
/// opening position) repeated on every thread at once.
fn machine_speed(threads: usize) -> Result<f64, AnyErr> {
    let game = load_game("mnk", &Variant::preset("tictactoe"))?;
    let state = State::new(&game, 0, 2)?;
    let bot = BotSpec::parse("mcts:20000")?;
    let ms: Vec<f64> = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..threads)
            .map(|_| {
                scope.spawn(|| {
                    let start = Instant::now();
                    bot.search(0, &state);
                    start.elapsed().as_secs_f64() * 1000.0
                })
            })
            .collect();
        workers
            .into_iter()
            .map(|w| w.join().expect("no panics"))
            .collect()
    });
    let mean = ms.iter().sum::<f64>() / ms.len() as f64;
    let speed = REFERENCE_MS / mean.max(0.001);
    eprintln!("calibration {mean:.0} ms, move times scaled by {speed:.3}");
    Ok((speed * 1000.0).round() / 1000.0)
}

/// Distinguishes the move times of this run from those of other runs and machines.
fn run_id() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    format!("{now:x}-{:x}", std::process::id())
}

fn ratings(o: &RatingsOpts) -> Result<(), AnyErr> {
    let plan: RatingPlan = serde_json::from_str(&std::fs::read_to_string(&o.plan)?)?;
    let registry: BotRegistry = serde_json::from_str(&std::fs::read_to_string(&o.bots)?)?;
    if let Some(id) = o
        .only
        .iter()
        .find(|id| !plan.scales.iter().any(|s| s.id == **id))
    {
        return Err(format!("unknown scale `{id}`").into());
    }
    let scales = plan
        .scales
        .iter()
        .map(|s| {
            let bots = registry
                .games
                .iter()
                .find(|g| g.id == s.id)
                .ok_or_else(|| format!("no bots registered for `{}`", s.id))?
                .clone();
            let variant = Variant {
                preset: bots.preset.clone(),
                ..Variant::default()
            };
            Ok(Scale {
                game: load_game(&bots.game, &variant)?,
                pairs: s.all_pairs(&bots)?,
                bots,
            })
        })
        .collect::<Result<Vec<_>, AnyErr>>()?;
    let mut ladder = Ladder::new(plan.seed, scales)?;
    let (json, md) = (o.out.with_extension("json"), o.out.with_extension("md"));
    let own = json.exists().then_some(&json);
    for file in own.into_iter().chain(&o.merge) {
        let old: Ratings = serde_json::from_str(&std::fs::read_to_string(file)?)
            .map_err(|e| format!("{}: {e}", file.display()))?;
        for why in ladder.absorb(&old)? {
            eprintln!("skipped from {}: {why}", file.display());
        }
    }
    // Written aside then renamed, so an interrupted run never leaves half a file.
    let save = |ladder: &Ladder| -> Result<Ratings, AnyErr> {
        let all = ladder.ratings();
        let tmp = o.out.with_extension("json.tmp");
        std::fs::write(&tmp, all.to_json_pretty())?;
        std::fs::rename(&tmp, &json)?;
        Ok(all)
    };

    let mut jobs = Vec::new();
    if let Some(l) = &o.lot {
        jobs = ladder.lot(&l.scale, &l.a_bot, &l.b_bot, l.from, l.count)?;
    } else if !o.no_play {
        jobs = ladder.missing(o.shard.0 - 1, o.shard.1);
        jobs.retain(|j| {
            o.only.is_empty() || o.only.iter().any(|id| id == ladder.scale_id(j.scale))
        });
    }
    let threads = match o.threads {
        Some(n) => n.max(1),
        None => std::thread::available_parallelism()?.get(),
    };
    let start = Instant::now();
    let limit = o.time_limit.map(Duration::from_secs);
    eprintln!("{} games to play on {threads} threads", jobs.len());
    // Move times are expressed on the reference machine, measured with the same number of
    // threads busy as during the games.
    let speed = if jobs.is_empty() {
        1.0
    } else {
        machine_speed(threads)?
    };
    let run = o.run_id.clone().unwrap_or_else(run_id);
    let next = AtomicUsize::new(0);
    let shared = Mutex::new((ladder, 0usize, start));
    std::thread::scope(|scope| -> Result<(), AnyErr> {
        let mut workers = Vec::new();
        for _ in 0..threads.min(jobs.len()) {
            workers.push(scope.spawn(|| -> Result<(), String> {
                while limit.is_none_or(|l| start.elapsed() < l) {
                    let Some(&job) = jobs.get(next.fetch_add(1, Ordering::Relaxed)) else {
                        break;
                    };
                    let task = shared.lock().expect("no panics").0.task(job);
                    let times: [Arc<Mutex<Vec<f64>>>; 2] = Default::default();
                    let letter = task.play_with(|entry, bot| {
                        Box::new(Timed {
                            bot,
                            ms: times[entry].clone(),
                        })
                    })?;
                    let mut held = shared.lock().expect("no panics");
                    let (ladder, done, saved) = &mut *held;
                    ladder.record(job, letter);
                    for (entry, ms) in times.iter().enumerate() {
                        ladder.record_times(
                            job,
                            &run,
                            speed,
                            entry,
                            &ms.lock().expect("no panics"),
                        );
                    }
                    *done += 1;
                    if saved.elapsed() > Duration::from_secs(30) {
                        save(ladder).map_err(|e| e.to_string())?;
                        *saved = Instant::now();
                        eprintln!(
                            "{:>6.0}s {done}/{} games, now {}",
                            start.elapsed().as_secs_f64(),
                            jobs.len(),
                            ladder.scale_id(job.scale)
                        );
                    }
                }
                Ok(())
            }));
        }
        for w in workers {
            w.join().map_err(|_| "a worker panicked")??;
        }
        Ok(())
    })?;
    let (ladder, done, _) = shared.into_inner().expect("no panics");
    std::fs::write(&md, save(&ladder)?.to_markdown())?;
    eprintln!(
        "played {done} of {} games in {:.0}s; written {} and {}",
        jobs.len(),
        start.elapsed().as_secs_f64(),
        json.display(),
        md.display()
    );
    Ok(())
}

fn play(
    opts: GameOpts,
    seat: u8,
    bot: &str,
    seed: u64,
    record: Option<PathBuf>,
) -> Result<(), AnyErr> {
    let (game, players) = opts.load()?;
    let bot = BotSpec::parse_for(bot, &game)?;
    if seat >= players {
        return Err(format!("seat must be < {players}").into());
    }
    println!("{}", describe(&game));
    println!(
        "You are seat {seat}. Enter `row col`, a number (cell or piece index), an action name, \
         Enter for the only legal move, or a JSON move; `q` quits."
    );
    let mut state = State::new(&game, seed, players)?;
    let mut bot = bot.build(seed ^ 0x9e37_79b9_7f4a_7c15);
    let mut moves = Vec::new();
    let stdin = std::io::stdin();
    let mut lines = stdin.lock().lines();
    while !state.is_terminal() {
        let mv = if state.is_chance_node() {
            state.sample_chance().expect("chance node")
        } else if state.current_player() == Some(seat) {
            print!("{}your move> ", render(&state));
            std::io::stdout().flush()?;
            let Some(line) = lines.next() else {
                return Ok(());
            };
            let line = line?;
            if line.trim() == "q" {
                return Ok(());
            }
            match parse_move(&line, &state) {
                Some(m) => m,
                None => {
                    println!("not a legal move");
                    continue;
                }
            }
        } else {
            let m = bot.choose(&state);
            println!("seat {} plays {m}", state.current_player().unwrap_or(0));
            m
        };
        match state.apply(&mv) {
            Ok(s) => {
                state = s;
                moves.push(mv);
            }
            Err(e) => println!("rejected: {e}"),
        }
    }
    print!("{}", render(&state));
    let result = gm_core::GameResult::of(&state).expect("terminal");
    match result.winner {
        Some(w) if w == seat => println!("You win!"),
        Some(w) => println!("Seat {w} wins."),
        None => println!("Draw."),
    }
    if let Some(path) = record {
        write_record(&path, &GameRecord::new(&state, moves).expect("terminal"))?;
    }
    Ok(())
}
