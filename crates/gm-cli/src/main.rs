//! `gm`: command line for the Game Master engine.

use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::{Duration, Instant};

use clap::{Args as ClapArgs, Parser, Subcommand};
use gm_core::playout::{bot_rng, random_playout, uniform_index};
use gm_core::{Game, GameRecord, Move, RuleSpec, State, Variant, replay};

/// Specs compiled into the binary (used when `games/<id>/spec.json` is not found on disk).
const BUILTIN: &[(&str, &str)] = &[
    ("mnk", include_str!("../../../games/mnk/spec.json")),
    ("ludo", include_str!("../../../games/ludo/spec.json")),
];

#[derive(Parser)]
#[command(name = "gm", version, about = "Game Master engine CLI")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Play against the random bot in the terminal.
    Play {
        #[command(flatten)]
        game: GameOpts,
        /// Your seat (0 moves first).
        #[arg(long, default_value_t = 0)]
        seat: u8,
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
    /// Print the Rule Spec JSON Schema (or write it with --out).
    Schema {
        #[arg(long)]
        out: Option<PathBuf>,
    },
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
    BUILTIN
        .iter()
        .find(|(id, _)| *id == name)
        .map(|(_, s)| s.to_string())
        .ok_or_else(|| format!("unknown game `{name}`").into())
}

fn load_game(name: &str, variant: &Variant) -> Result<Game, AnyErr> {
    let spec: RuleSpec = serde_json::from_str(&load_spec_text(name)?)?;
    Ok(Game::new(&spec, variant)?)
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
        Cmd::Schema { out } => {
            let s = gm_core::schema::rule_spec_schema_json();
            match out {
                Some(p) => std::fs::write(p, s)?,
                None => print!("{s}"),
            }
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
            seed,
            record,
        } => play(game, seat, seed, record)?,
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

fn play(opts: GameOpts, seat: u8, seed: u64, record: Option<PathBuf>) -> Result<(), AnyErr> {
    let (game, players) = opts.load()?;
    if seat >= players {
        return Err(format!("seat must be < {players}").into());
    }
    println!("{}", describe(&game));
    println!(
        "You are seat {seat}. Enter `row col`, a number (cell or piece index), an action name, \
         Enter for the only legal move, or a JSON move; `q` quits."
    );
    let mut state = State::new(&game, seed, players)?;
    let mut rng = bot_rng(seed ^ 0x9e37_79b9_7f4a_7c15);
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
            let legal = state.legal_moves();
            let m = legal[uniform_index(&mut rng, legal.len())];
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
