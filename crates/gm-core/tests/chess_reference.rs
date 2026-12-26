//! Chess, xiangqi, shatranj and makruk (`games/{chess,xiangqi,shatranj,makruk}`): published perft counts, hand-built positions,
//! invariants over random playouts, and the movement primitives of ADR 0011.

use gm_core::notation::{EncodeOptions, decode, encode};
use gm_core::playout::{bot_rng, random_playout, uniform_index};
use gm_core::reftest::RefSuite;
use gm_core::state::CellView;
use gm_core::{Game, GameRecord, Move, Outcome, RuleSpec, State, Variant, replay};
use proptest::prelude::*;
use serde_json::json;

const CHESS: &str = include_str!("../../../games/chess/spec.json");
const XIANGQI: &str = include_str!("../../../games/xiangqi/spec.json");
const SHATRANJ: &str = include_str!("../../../games/shatranj/spec.json");
const MAKRUK: &str = include_str!("../../../games/makruk/spec.json");

const START: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";
const KIWIPETE: &str = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -";
const POSITION_3: &str = "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -";
const POSITION_4: &str = "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -";
const POSITION_5: &str = "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ -";
const POSITION_6: &str = "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - -";
const SHATRANJ_START: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w";
const SHATRANJ_MIDDLE: &str = "r2qk2r/pP1bn1pp/2nb1p2/3pp3/3P1B2/2NBPN2/PP3PPP/R2QK2R w";
const MAKRUK_START: &str = "rnsmksnr/8/pppppppp/8/8/PPPPPPPP/8/RNSKMSNR w";
const MAKRUK_MIDDLE: &str = "r1s1k2r/3m1s2/p1nppnpp/2p2p2/2PPP3/PSN2NPP/3SM3/R2K3R w";
const XIANGQI_START: &str = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w";

fn game(spec: &str) -> Game {
    Game::from_json(spec, &Variant::default()).unwrap()
}

fn mv(action: &str, args: &[(&str, i64)]) -> Move {
    Move::new(action, args).unwrap()
}

/// Cell of an algebraic square: `a8` = 0, `h1` = 63 (chess); `a9` = 0, `i0` = 89 (xiangqi).
fn sq(g: &Game, name: &str) -> i64 {
    let (rows, cols) = g.grid_size();
    let b = name.as_bytes();
    let lowest = if rows == 10 { b'0' } else { b'1' };
    let (col, rank) = ((b[0] - b'a') as i64, (b[1] - lowest) as i64);
    (rows as i64 - 1 - rank) * cols as i64 + col
}

/// A two-square move such as `e2e4`.
fn go(g: &Game, action: &str, m: &str) -> Move {
    mv(action, &[("from", sq(g, &m[..2])), ("to", sq(g, &m[2..4]))])
}

fn play(mut s: State, moves: &str) -> State {
    let g = s.game().clone();
    for m in moves.split_whitespace() {
        s = s
            .apply(&go(&g, "move", m))
            .unwrap_or_else(|e| panic!("{m}: {e}"));
    }
    s
}

/// The position of a FEN (board, side, and for chess castling rights and en passant square),
/// built by editing the state JSON. Uppercase = seat 0. Shatranj: `q` = firz, `b` = alfil;
/// makruk: `m` = met, `s` = khon.
fn fen(g: &Game, fen: &str) -> State {
    let chess = g.id() == "chess";
    let xiangqi = g.id() == "xiangqi";
    let mut f = fen.split_whitespace();
    let mut snap = State::new(g, 0, 2).unwrap().snapshot();
    let mut cells = Vec::new();
    for ch in f.next().unwrap().chars() {
        let piece = match (ch.to_ascii_lowercase(), !xiangqi) {
            ('/', _) => continue,
            ('1'..='9', _) => {
                cells.extend(std::iter::repeat_n(None, ch as usize - '0' as usize));
                continue;
            }
            ('k', true) => "king",
            ('q', true) if g.id() == "shatranj" => "firz",
            ('b', true) if g.id() == "shatranj" => "alfil",
            ('m', true) => "met",
            ('s', true) => "khon",
            ('q', true) => "queen",
            ('r', true) => "rook",
            ('b', true) => "bishop",
            ('n', true) => "knight",
            ('p', true) => "pawn",
            ('k', false) => "general",
            ('a', false) => "advisor",
            ('b', false) => "elephant",
            ('n', false) => "horse",
            ('r', false) => "chariot",
            ('c', false) => "cannon",
            ('p', false) => "soldier",
            _ => panic!("{ch}"),
        };
        cells.push(Some(CellView {
            piece: piece.to_string(),
            owner: ch.is_ascii_lowercase() as u8,
        }));
    }
    assert_eq!(cells.len(), g.cell_count() as usize, "{fen}");
    snap.board.cells = cells;
    snap.current_player = Some((f.next().unwrap() == "b") as u8);
    if chess {
        let rights = f.next().unwrap_or("-");
        let has = |c: char| rights.contains(c) as i64;
        for (name, w, b) in [("castle_short", 'K', 'k'), ("castle_long", 'Q', 'q')] {
            snap.vars
                .per_player
                .insert(name.into(), vec![has(w), has(b)]);
        }
        let ep = f.next().unwrap_or("-");
        let ep = if ep == "-" { -1 } else { sq(g, ep) };
        snap.vars.global.insert("ep".into(), ep);
    }
    snap.history.clear();
    State::from_json(g, &serde_json::to_string(&snap).unwrap()).unwrap()
}

fn perft(s: &State, depth: u32) -> u64 {
    let moves = s.legal_moves();
    if depth == 1 {
        return moves.len() as u64;
    }
    moves
        .iter()
        .map(|m| perft(&s.apply(m).unwrap(), depth - 1))
        .sum()
}

fn check_perft(spec: &str, position: &str, from_depth: u32, want: &[u64]) {
    let s = fen(&game(spec), position);
    for (i, &n) in want.iter().enumerate() {
        let d = from_depth + i as u32;
        assert_eq!(perft(&s, d), n, "{position} depth {d}");
    }
}

// ---------------------------------------------------------------------------------------------
// Perft (Chess Programming Wiki, "Perft Results" and "Chinese Chess Perft Results")
// ---------------------------------------------------------------------------------------------

#[test]
fn the_fen_helper_rebuilds_the_starting_positions() {
    for (spec, f) in [
        (CHESS, START),
        (XIANGQI, XIANGQI_START),
        (SHATRANJ, SHATRANJ_START),
        (MAKRUK, MAKRUK_START),
    ] {
        let g = game(spec);
        assert_eq!(fen(&g, f), State::new(&g, 0, 2).unwrap());
    }
}

#[test]
fn chess_perft_start() {
    check_perft(CHESS, START, 1, &[20, 400, 8902, 197_281]);
}

#[test]
fn chess_perft_kiwipete() {
    check_perft(CHESS, KIWIPETE, 1, &[48, 2039, 97_862]);
}

#[test]
fn chess_perft_positions_3_to_6() {
    check_perft(CHESS, POSITION_3, 1, &[14, 191, 2812, 43_238]);
    check_perft(CHESS, POSITION_4, 1, &[6, 264, 9467]);
    check_perft(CHESS, POSITION_5, 1, &[44, 1486, 62_379]);
    check_perft(CHESS, POSITION_6, 1, &[46, 2079, 89_890]);
}

#[test]
fn xiangqi_perft_start() {
    check_perft(XIANGQI, XIANGQI_START, 1, &[44, 1920, 79_666]);
}

/// Counts from Fairy-Stockfish (`pyffish`), an independent implementation.
#[test]
fn shatranj_and_makruk_perft() {
    check_perft(SHATRANJ, SHATRANJ_START, 1, &[16, 256, 4176, 68_122]);
    check_perft(SHATRANJ, SHATRANJ_MIDDLE, 1, &[35, 966, 32_623]);
    check_perft(MAKRUK, MAKRUK_START, 1, &[23, 529, 12_012]);
    check_perft(MAKRUK, MAKRUK_MIDDLE, 1, &[38, 1254, 46_205]);
}

/// Run with `cargo test --release -p gm-core --test chess_reference -- --ignored`.
#[test]
#[ignore = "slow; shallower depths run by default"]
fn chess_perft_deep() {
    check_perft(CHESS, START, 5, &[4_865_609]);
    check_perft(CHESS, KIWIPETE, 4, &[4_085_603]);
    check_perft(CHESS, POSITION_3, 5, &[674_624]);
    check_perft(CHESS, POSITION_4, 4, &[422_333]);
    check_perft(CHESS, POSITION_5, 4, &[2_103_487]);
}

#[test]
#[ignore = "slow; shallower depths run by default"]
fn xiangqi_perft_deep() {
    check_perft(XIANGQI, XIANGQI_START, 4, &[3_290_240]);
}

#[test]
#[ignore = "slow; shallower depths run by default"]
fn makruk_perft_deep() {
    check_perft(MAKRUK, MAKRUK_START, 4, &[273_026]);
}

// ---------------------------------------------------------------------------------------------
// Chess rules
// ---------------------------------------------------------------------------------------------

/// Squares or moves given by name are legal / illegal in `s`.
fn assert_legal(s: &State, action: &str, m: &str, legal: bool) {
    let m = go(s.game(), action, m);
    assert_eq!(s.legal_moves().contains(&m), legal, "{m}");
    assert_eq!(s.apply(&m).is_ok(), legal, "{m}");
}

#[test]
fn reference_suites_pass() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    for id in ["chess", "xiangqi", "shatranj", "makruk"] {
        let path = root.join(format!("games/{id}/{id}.ref.json"));
        let suite = RefSuite::from_json(&std::fs::read_to_string(path).unwrap()).unwrap();
        let spec = gm_core::builtin::builtin_spec(id).unwrap();
        let report = suite.run(&serde_json::from_str(spec).unwrap());
        assert!(report.ok(), "{id}: {:#?}", report.failed);
        assert!(report.passed >= 8, "{id}");
    }
}

#[test]
fn checkmate_wins_and_stalemate_draws() {
    let g = game(CHESS);
    let s = play(State::new(&g, 0, 2).unwrap(), "f2f3 e7e5 g2g4 d8h4");
    assert_eq!(s.outcome(), Some(Outcome::Winner(1)));
    let s = play(fen(&g, "7k/5K2/8/8/8/8/8/6Q1 w - -"), "g1g6");
    assert_eq!(s.outcome(), Some(Outcome::Draw));
    // Checkmate on the last quiet move still wins.
    let mut snap = fen(&g, "7k/8/6K1/8/8/8/8/R7 w - -").snapshot();
    snap.vars.global.insert("quiet".into(), 99);
    let s = State::restore(&g, &snap).unwrap();
    assert_eq!(play(s.clone(), "a1a8").outcome(), Some(Outcome::Winner(0)));
    assert_eq!(play(s, "a1a2").outcome(), Some(Outcome::Draw));
}

#[test]
fn castling_needs_rights_and_a_safe_free_path() {
    let g = game(CHESS);
    let s = fen(&g, "r3k2r/8/8/8/8/8/8/R3K2R w KQkq -");
    assert_legal(&s, "castle", "e1g1", true);
    assert_legal(&s, "castle", "e1c1", true);
    assert_legal(&s, "castle", "e1f1", false);
    let done = s.apply(&go(&g, "castle", "e1c1")).unwrap();
    assert_eq!(done.cell_piece(sq(&g, "c1") as u32), Some("king"));
    assert_eq!(done.cell_piece(sq(&g, "d1") as u32), Some("rook"));
    assert_eq!(done.cell_piece(sq(&g, "a1") as u32), None);
    assert_legal(&done, "castle", "e8g8", true);
    // The rook now on d1 covers d8, which the king would cross.
    assert_legal(&done, "castle", "e8c8", false);
    // Missing right.
    let s = fen(&g, "r3k2r/8/8/8/8/8/8/R3K2R w Qkq -");
    assert_legal(&s, "castle", "e1g1", false);
    // Through, out of and into check; b1 attacked does not matter, b1 occupied does.
    for (f, short, long) in [
        ("4k3/8/8/8/8/5r2/8/R3K2R w KQ -", false, true),
        ("4k3/8/8/8/8/4r3/8/R3K2R w KQ -", false, false),
        ("4k3/8/8/8/8/6r1/8/R3K2R w KQ -", false, true),
        ("4k3/8/8/8/8/1r6/8/R3K2R w KQ -", true, true),
        ("4k3/8/8/8/8/8/8/RN2K2R w KQ -", true, false),
        ("4k3/8/8/8/8/8/8/RN2K1NR w KQ -", false, false),
    ] {
        let s = fen(&g, f);
        assert_legal(&s, "castle", "e1g1", short);
        assert_legal(&s, "castle", "e1c1", long);
    }
    // Rights go with the king, with a rook, and with a captured rook.
    let s = fen(&g, "r3k2r/8/8/8/8/8/8/R3K2R w KQkq -");
    let rights = |s: &State| {
        let v = s.snapshot().vars.per_player;
        (v["castle_short"].clone(), v["castle_long"].clone())
    };
    assert_eq!(rights(&play(s.clone(), "e1e2")), (vec![0, 1], vec![0, 1]));
    assert_eq!(rights(&play(s.clone(), "a1b1")), (vec![1, 1], vec![0, 1]));
    assert_eq!(rights(&play(s, "h1h8")), (vec![0, 0], vec![1, 1]));
}

#[test]
fn en_passant_only_at_once_and_only_when_it_is_legal() {
    let g = game(CHESS);
    let ep = |s: &State| s.snapshot().vars.global["ep"];
    let s = play(fen(&g, "4k3/3p4/8/4P3/8/8/8/4K3 b - -"), "d7d5");
    assert_eq!(ep(&s), sq(&g, "d6"));
    let taken = s.apply(&go(&g, "en_passant", "e5d6")).unwrap();
    assert_eq!(taken.cell_piece(sq(&g, "d5") as u32), None);
    assert_eq!(taken.cell_owner(sq(&g, "d6") as u32), Some(0));
    let later = play(s, "e1e2 e8e7");
    assert_eq!(ep(&later), -1);
    assert_legal(&later, "en_passant", "e5d6", false);
    // Nobody can take: no en passant square.
    assert_eq!(ep(&play(State::new(&g, 0, 2).unwrap(), "e2e4")), -1);
    // Taking would uncover the king along the rank (both pawns leave it).
    let s = play(fen(&g, "4k3/3p4/8/K3P2r/8/8/8/8 b - -"), "d7d5");
    assert_eq!(ep(&s), -1);
    assert_legal(&s, "en_passant", "e5d6", false);
    // Taking the pawn that gives check is allowed.
    let s = play(fen(&g, "4k3/3p4/8/4P3/4K3/8/8/8 b - -"), "d7d5");
    assert_legal(&s, "en_passant", "e5d6", true);
}

#[test]
fn promotion_has_its_own_action() {
    let g = game(CHESS);
    let s = fen(&g, "1r5k/P7/8/8/8/8/8/K7 w - -");
    assert_legal(&s, "move", "a7a8", false);
    let promote = |to: &str, into: i64| {
        mv(
            "promote",
            &[("from", sq(&g, "a7")), ("to", sq(&g, to)), ("into", into)],
        )
    };
    for (into, piece) in ["queen", "rook", "bishop", "knight"].iter().enumerate() {
        for to in ["a8", "b8"] {
            let n = s.apply(&promote(to, into as i64)).unwrap();
            assert_eq!(n.cell_piece(sq(&g, to) as u32), Some(*piece));
        }
    }
    assert!(s.apply(&promote("a8", 4)).is_err());
    assert!(s.apply(&promote("c8", 0)).is_err());
}

/// Repeats the four given plies `times` times.
fn shuffle(s: State, plies: &str, times: usize) -> State {
    (0..times).fold(s, |s, _| play(s, plies))
}

#[test]
fn threefold_repetition_counts_rights() {
    let g = game(CHESS);
    let knights = "g1f3 g8f6 f3g1 f6g8";
    let start = State::new(&g, 0, 2).unwrap();
    assert!(!shuffle(start.clone(), knights, 1).is_terminal());
    assert_eq!(shuffle(start, knights, 2).outcome(), Some(Outcome::Draw));

    // With an en passant capture available, the position after the double step is another one.
    let back = "g8f6 g1f3 f6g8 f3g1";
    let s = play(fen(&g, "4k1n1/8/8/8/3p4/8/4P3/4K1N1 w - -"), "e2e4");
    let s = shuffle(s, back, 2);
    assert!(
        !s.is_terminal(),
        "third time on the board, second time as a position"
    );
    assert_eq!(play(s, "g8f6").outcome(), Some(Outcome::Draw));
    // Without one, it is the same position.
    let s = play(fen(&g, "4k1n1/8/8/3p4/8/8/4P3/4K1N1 w - -"), "e2e4");
    assert_eq!(shuffle(s, back, 2).outcome(), Some(Outcome::Draw));

    // Losing a castling right also makes a new position: the rook's first trip does not count.
    let trip = "h1h2 e8e7 h2h1 e7e8";
    let s = shuffle(fen(&g, "4k3/p7/8/8/8/8/8/4K2R w K -"), trip, 2);
    assert!(!s.is_terminal());
    assert_eq!(play(s, "h1h2").outcome(), Some(Outcome::Draw));
}

#[test]
fn draw_when_neither_side_can_mate() {
    let g = game(CHESS);
    // The white king takes on e2.
    for (rest, draw) in [
        ("8/8/8/8", true),
        ("8/8/8/1b6", true),
        ("8/8/8/2N5", true),
        ("8/8/2b5/1b6", true),
        ("8/8/1B6/1b6", false),
        ("8/8/2B5/1b6", true),
        ("8/8/2n5/2N5", false),
        ("8/8/8/2r5", false),
        ("8/8/8/2p5", false),
    ] {
        let s = fen(&g, &format!("4k3/{rest}/8/4n3/4K3 w - -"));
        let s = play(s, "e1e2");
        assert_eq!(s.is_terminal(), draw, "{rest}");
    }
}

// ---------------------------------------------------------------------------------------------
// Xiangqi rules
// ---------------------------------------------------------------------------------------------

/// Destinations of the piece on `from`, as square names.
fn targets(s: &State, from: &str) -> Vec<String> {
    let from = sq(s.game(), from);
    let mut out: Vec<String> = s
        .legal_moves()
        .iter()
        .filter(|m| m.arg("from") == Some(from))
        .map(|m| {
            let to = m.arg("to").unwrap();
            format!("{}{}", (b'a' + (to % 9) as u8) as char, 9 - to / 9)
        })
        .collect();
    out.sort();
    out
}

#[test]
fn xiangqi_pieces_move_as_described() {
    let g = game(XIANGQI);
    let at = |f: &str, from: &str| targets(&fen(&g, f), from);
    // Horse: the leg on e5 blocks both moves upwards.
    let h = at("3k5/9/9/9/4p4/4N4/9/9/9/4K4 w", "e4");
    assert_eq!(h, ["c3", "c5", "d2", "f2", "g3", "g5"]);
    // Elephant: a blocked eye on d3, never over the river.
    let e = at("3k5/9/9/9/9/2B6/3p5/9/9/4K4 w", "c4");
    assert_eq!(e, ["a2"]);
    // Cannon: slides freely, captures only over exactly one piece.
    let c = at("3k5/9/1r7/9/1p7/9/9/1C1p1p3/9/4K4 w", "b2");
    assert_eq!(c, ["a2", "b0", "b1", "b3", "b4", "b7", "c2", "f2"]);
    // Soldier before and after crossing the river.
    assert_eq!(at("3k5/9/9/9/9/4P4/9/9/9/4K4 w", "e4"), ["e5"]);
    assert_eq!(at("3k5/9/9/9/4P4/9/9/9/9/4K4 w", "e5"), ["d5", "e6", "f5"]);
    assert_eq!(at("3k5/9/9/9/9/4p4/9/9/9/5K3 b", "e4"), ["d4", "e3", "f4"]);
    // Advisor and general stay in the palace; the general may not face the other one.
    assert_eq!(
        at("3k5/9/9/9/9/9/9/9/4A4/4K4 w", "e1"),
        ["d0", "d2", "f0", "f2"]
    );
    assert_eq!(at("3k5/9/9/9/9/9/9/9/9/4K4 w", "e0"), ["e1", "f0"]);
}

#[test]
fn a_piece_between_facing_generals_is_pinned() {
    let g = game(XIANGQI);
    let s = fen(&g, "4k4/9/9/9/9/9/9/4R4/9/4K4 w");
    assert!(targets(&s, "e2").iter().all(|t| t.starts_with('e')));
}

#[test]
fn xiangqi_no_move_loses_even_without_check() {
    let g = game(XIANGQI);
    // Black's general on d9: the soldier on c8 covers d8 and the red general covers e9.
    let s = play(fen(&g, "3k5/1P7/9/9/9/9/9/9/9/4K4 w"), "b8c8");
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    let s = play(fen(&g, "3k5/1P7/9/9/9/9/9/9/9/5K3 w"), "b8c8");
    assert!(!s.is_terminal());
    // Back-rank mate by two chariots.
    let s = play(fen(&g, "3k5/8R/9/9/9/9/9/R8/9/4K4 w"), "a2a9");
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn xiangqi_draws() {
    let g = game(XIANGQI);
    // Simplified: a third repetition draws even when one side gives check all the time.
    let s = fen(&g, "3k5/9/9/9/9/9/9/9/9/4K3R w");
    let s = play(s, "i0i9 d9d8 i9i8 d8d9 i8i9 d9d8 i9i8 d8d9 i8i9");
    assert_eq!(s.outcome(), Some(Outcome::Draw));
    // Only defenders left.
    let s = play(fen(&g, "3k5/9/9/9/9/9/9/9/4r4/3AKA3 w"), "d0e1");
    assert_eq!(s.outcome(), Some(Outcome::Draw));
}

// ---------------------------------------------------------------------------------------------
// Shatranj rules
// ---------------------------------------------------------------------------------------------

#[test]
fn shatranj_no_move_loses_with_or_without_check() {
    let g = game(SHATRANJ);
    // Not in check: the knight covers a7 and b8, the king b7 and b8. Black still has a pawn.
    let s = play(fen(&g, "k7/3K4/2N5/p7/P7/8/8/8 w"), "d7c7");
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    let s = play(fen(&g, "k7/8/1K6/p7/P7/8/8/7R w"), "h1h8");
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn shatranj_bare_king() {
    let g = game(SHATRANJ);
    // The last black piece falls: White keeps two pieces and wins at once.
    let s = play(fen(&g, "7k/8/8/8/8/p7/1P6/K6R w"), "b2a3");
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
    // White is left with one piece, out of reach or guarded: a win too.
    for f in ["7k/8/8/8/8/p7/1P6/K7 w", "8/8/8/8/1k6/p7/1P6/1K6 w"] {
        let s = play(fen(&g, f), "b2a3");
        let guarded = f.starts_with("7k");
        assert_eq!(s.is_terminal(), guarded, "{f}");
    }
    let s = play(fen(&g, "8/8/8/8/8/pk6/1P6/K7 w"), "b2a3");
    // The pawn on a3 is next to the black king and unguarded: Black may still bare White.
    assert!(!s.is_terminal());
    assert_eq!(play(s.clone(), "b3a3").outcome(), Some(Outcome::Draw));
    // Declining to do so loses.
    assert_eq!(play(s, "b3c3").outcome(), Some(Outcome::Winner(0)));
    // The same capture with the pawn guarded by its king.
    let s = play(fen(&g, "8/8/8/1k6/p7/1P6/K7/8 w"), "b3a4");
    assert!(!s.is_terminal());
    let s = play(fen(&g, "8/8/8/1k6/p7/KP6/8/8 w"), "b3a4");
    assert_eq!(s.outcome(), Some(Outcome::Winner(0)));
}

#[test]
fn shatranj_quiet_limit() {
    let g = game(SHATRANJ);
    let mut snap = fen(&g, "k7/8/1K6/p7/P7/8/6P1/7R w").snapshot();
    snap.vars.global.insert("quiet".into(), 139);
    let s = State::restore(&g, &snap).unwrap();
    assert_eq!(play(s.clone(), "h1h2").outcome(), Some(Outcome::Draw));
    assert!(!play(s.clone(), "g2g3").is_terminal());
    // Mate on the last quiet move still wins.
    assert_eq!(play(s, "h1h8").outcome(), Some(Outcome::Winner(0)));
}

// ---------------------------------------------------------------------------------------------
// Makruk rules
// ---------------------------------------------------------------------------------------------

fn count_vars(s: &State) -> [i64; 4] {
    let v = s.snapshot().vars.global;
    ["counting", "counter", "count", "count_limit"].map(|n| v[n])
}

/// The state with the count already at `count`.
fn with_count(s: &State, count: i64) -> State {
    let mut snap = s.snapshot();
    snap.vars.global.insert("count".into(), count);
    State::restore(s.game(), &snap).unwrap()
}

#[test]
fn makruk_stalemate_draws() {
    let g = game(MAKRUK);
    let s = play(fen(&g, "k7/3K4/2N5/p7/P7/8/8/8 w"), "d7c7");
    assert_eq!(s.outcome(), Some(Outcome::Draw));
}

#[test]
fn makruk_board_count_runs_to_64_moves_of_one_side() {
    let g = game(MAKRUK);
    // The last pawn is captured; Black has a horse left, so all pieces' count is 64.
    let s = play(fen(&g, "k7/8/8/8/8/n6p/8/K6R w"), "h1h3");
    assert_eq!(count_vars(&s), [1, 1, 0, 64]);
    let s = play(s, "a8b8");
    assert_eq!(count_vars(&s), [1, 1, 1, 64]);
    // The other side's moves do not count.
    let s = play(s, "h3h4");
    assert_eq!(count_vars(&s), [1, 1, 1, 64]);
    assert!(!play(with_count(&s, 63), "b8c8").is_terminal());
    assert_eq!(
        play(with_count(&s, 64), "b8c8").outcome(),
        Some(Outcome::Draw)
    );
    // Baring the king restarts the count with the limit of the material left.
    let s = play(s, "a3b1 h4h1 b8c8 h1b1");
    assert_eq!(count_vars(&s), [2, 1, 3, 16]);
}

#[test]
fn makruk_piece_count_limits() {
    let g = game(MAKRUK);
    // White takes the last black piece on a2; `rest` fills c1..f1.
    for (rest, pieces, limit) in [
        ("RR2", 4, 8),
        ("RSN1", 5, 16),
        ("SSNN", 6, 22),
        ("SNN1", 5, 32),
        ("SNM1", 5, 44),
        ("NM2", 4, 64),
        ("MM2", 4, 64),
    ] {
        let s = play(fen(&g, &format!("7k/8/8/8/8/8/n7/K1{rest}2 w")), "a1a2");
        assert_eq!(count_vars(&s), [2, 1, pieces, limit], "{rest}");
    }
    // No count while pawns are left, then it starts on the promotion of the last one.
    let s = play(fen(&g, "7k/8/8/P7/8/8/n7/K1R5 w"), "a1a2 h8g8");
    assert_eq!(count_vars(&s)[0], 0);
    let s = play(s, "a5a6");
    assert_eq!(count_vars(&s), [2, 1, 4, 16]);
    // Losing pieces later does not change the limit.
    let s = play(fen(&g, "8/8/8/8/8/3k4/n1R5/K6R w"), "a1a2 d3c2");
    assert_eq!(count_vars(&s), [2, 1, 5, 8]);
}

#[test]
fn makruk_mate_beats_the_count() {
    let g = game(MAKRUK);
    let start = play(fen(&g, "k7/8/1K6/8/8/8/n6R/R7 w"), "a1a2 a8b8");
    assert_eq!(count_vars(&start), [2, 1, 5, 8]);
    let last = with_count(&start, 8);
    assert_eq!(
        play(last.clone(), "h2h8").outcome(),
        Some(Outcome::Winner(0))
    );
    let s = play(last, "h2h3");
    assert!(!s.is_terminal());
    assert_eq!(play(s, "b8c8").outcome(), Some(Outcome::Draw));
}

// ---------------------------------------------------------------------------------------------
// Invariants
// ---------------------------------------------------------------------------------------------

/// A random position a few moves into a game.
fn midgame(g: &Game, seed: u64, plies: usize) -> State {
    let mut rng = bot_rng(seed);
    let mut s = State::new(g, seed, 2).unwrap();
    for _ in 0..plies {
        let legal = s.legal_moves();
        if legal.is_empty() {
            break;
        }
        s = s
            .apply(&legal[uniform_index(&mut rng, legal.len())])
            .unwrap();
    }
    s
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(24))]

    #[test]
    fn games_end_and_replay_exactly(seed in any::<u64>()) {
        for spec in [CHESS, XIANGQI, SHATRANJ, MAKRUK] {
            let g = game(spec);
            let spec: RuleSpec = serde_json::from_str(spec).unwrap();
            let (s, moves) = random_playout(&g, seed, 2).unwrap();
            prop_assert!(s.is_terminal());
            let restored = State::from_json(&g, &s.to_json()).unwrap();
            prop_assert_eq!(&restored, &s);
            let rec = GameRecord::new(&s, moves).unwrap();
            prop_assert_eq!(&replay(&g, &rec).unwrap(), &s);
            let text = encode(&spec, &rec, &EncodeOptions::default()).unwrap();
            prop_assert_eq!(decode(&spec, &text).unwrap().moves, rec.moves);
        }
    }
}

proptest! {
    // Each case tries tens of thousands of moves.
    #![proptest_config(ProptestConfig::with_cases(8))]

    /// `apply` accepts exactly the listed moves: trying a move out for its postcondition
    /// agrees with playing it.
    #[test]
    fn apply_accepts_exactly_the_legal_moves(seed in any::<u64>(), plies in 0usize..120) {
        for spec in [CHESS, XIANGQI, SHATRANJ, MAKRUK] {
            let g = game(spec);
            let s = midgame(&g, seed, plies);
            let legal = s.legal_moves();
            let n = g.cell_count() as i64;
            for action in g.spec().actions.iter().map(|a| a.id.as_str()) {
                for (from, to) in (0..n).flat_map(|f| (0..n).map(move |t| (f, t))) {
                    let mut args = vec![("from", from), ("to", to)];
                    if action == "promote" {
                        args.push(("into", 0));
                    }
                    let m = mv(action, &args);
                    prop_assert_eq!(s.apply(&m).is_ok(), legal.contains(&m), "{}", m);
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Primitives of ADR 0011 on small boards
// ---------------------------------------------------------------------------------------------

/// A 1×7 board (direction 0 = right, 1 = left) with pieces `a` (moves given) and `b`, one
/// action `go {to}` for the piece of seat 0 on cell 0, and `extra` merged over the spec.
fn strip(moves: serde_json::Value, extra: serde_json::Value) -> Result<Game, String> {
    let mut spec = json!({
        "spec_version": "0", "id": "t", "name": "t", "players": {"min": 2, "max": 2},
        "components": {
            "board": {"grid": {"rows": 1, "cols": 7, "tags": {"end": [6]},
                "directions": [{"name": "r", "dr": 0, "dc": 1}]}},
            "pieces": [{"id": "a", "moves": moves}, {"id": "b"}],
            "setup": [{"piece": "a", "owner": 0, "cells": [0]}, {"piece": "b", "owner": 1, "cells": [3, 5]}]
        },
        "state": {"fields": [{"name": "x", "scope": "global", "init": 0}]},
        "turn": {"order": "round_robin", "phases": [{"id": "m", "actions": ["go"]}]},
        "actions": [{"id": "go", "args": [{"name": "to", "domain": {"reach": {"from": 0}}}],
            "effects": [{"clear_cell": {"arg": "to"}}, {"move_cell": {"from": 0, "to": {"arg": "to"}}}, "end_turn"]}],
        "termination": {"rules": []}, "scoring": {"win": 1, "loss": -1, "draw": 0}
    });
    for (k, v) in extra.as_object().unwrap() {
        spec[k] = v.clone();
    }
    Game::from_json(&spec.to_string(), &Variant::default()).map_err(|e| e.to_string())
}

fn reach(moves: serde_json::Value) -> Vec<i64> {
    let g = strip(moves, json!({})).unwrap();
    let s = State::new(&g, 0, 2).unwrap();
    s.legal_moves()
        .iter()
        .map(|m| m.arg("to").unwrap())
        .collect()
}

#[test]
fn movement_patterns() {
    assert_eq!(reach(json!([{"slide": [0]}])), [1, 2, 3]);
    assert_eq!(reach(json!([{"slide": [0, 1], "max": 2}])), [1, 2]);
    assert_eq!(reach(json!([{"slide": [0], "landing": "empty"}])), [1, 2]);
    assert_eq!(reach(json!([{"slide": [0], "landing": "capture"}])), [3]);
    assert_eq!(reach(json!([{"slide": [0], "screens": 1}])), [4, 5]);
    assert_eq!(reach(json!([{"slide": [0], "screens": 2}])), [6]);
    assert_eq!(reach(json!([{"leap": [[0, 0, 0, 0]]}])), [4]);
    assert_eq!(
        reach(json!([{"leap": [[0, 0, 0, 0], [0, 0, 0]], "clear_path": true}])),
        [3]
    );
    // Restrictions, and the union of patterns without duplicates.
    assert_eq!(
        reach(
            json!([{"slide": [0], "screens": 2, "to_tag": "end"}, {"slide": [0], "max": 1}, {"slide": [0]}])
        ),
        [1, 2, 3, 6]
    );
    assert!(reach(json!([{"slide": [0], "seat": 1}])).is_empty());
    assert!(reach(json!([{"slide": [0], "from_tag": "end"}])).is_empty());
    assert_eq!(
        reach(json!([{"slide": [0], "landing": "capture", "target": "b"}])),
        [3]
    );
    assert!(reach(json!([{"slide": [0], "landing": "capture", "target": "a"}])).is_empty());
}

/// `attacked` agrees with `reach`: seat 0 attacks a cell exactly when its piece could capture
/// an opposing piece there.
#[test]
fn attacked_mirrors_the_patterns() {
    for (moves, want) in [
        (json!([{"slide": [0]}]), vec![1, 2, 3]),
        (json!([{"slide": [0], "max": 2}]), vec![1, 2]),
        (json!([{"slide": [0], "landing": "empty"}]), vec![]),
        (
            json!([{"slide": [0], "screens": 1, "landing": "capture"}]),
            vec![4, 5],
        ),
        (json!([{"leap": [[0, 0, 0, 0]]}]), vec![4]),
        (
            json!([{"leap": [[0, 0, 0, 0]], "clear_path": true}]),
            vec![],
        ),
        (
            json!([{"slide": [0], "landing": "capture", "target": "b"}]),
            vec![3],
        ),
        (json!([{"slide": [0], "seat": 1}]), vec![]),
    ] {
        // `go {c}`: legal exactly for attacked cells.
        let g = strip(
            moves.clone(),
            json!({"actions": [{"id": "go", "args": [{"name": "c", "domain": "cell"}],
                "precondition": [{"attacked": {"cell": {"arg": "c"}, "by": {"seat": 0}}}],
                "effects": ["end_turn"]}]}),
        )
        .unwrap();
        let s = State::new(&g, 0, 2).unwrap();
        let got: Vec<i64> = s
            .legal_moves()
            .iter()
            .map(|m| m.arg("c").unwrap())
            .collect();
        assert_eq!(got, want, "{moves}");
    }
}

#[test]
fn postconditions_see_the_position_after_the_effects() {
    let slide = json!([{"slide": [0]}]);
    let go = |effects: serde_json::Value, post: serde_json::Value| {
        json!({"actions": [{"id": "go", "args": [{"name": "n", "domain": {"range": {"min": 0, "max": 3}}}],
            "effects": effects, "postcondition": post}]})
    };
    let legal = |extra: serde_json::Value| -> Vec<i64> {
        let g = strip(slide.clone(), extra).unwrap();
        let s = State::new(&g, 0, 2).unwrap();
        for n in 0..4 {
            let m = mv("go", &[("n", n)]);
            assert_eq!(s.apply(&m).is_ok(), s.legal_moves().contains(&m), "{m}");
        }
        s.legal_moves()
            .iter()
            .map(|m| m.arg("n").unwrap())
            .collect()
    };
    // Variables written by the effects count when the postcondition reads them, also through
    // another variable; `last_mover` and `current` are those after the turn has passed.
    let x_is_2 = json!([{"compare": {"left": {"var": "x"}, "op": "eq", "right": 2}}]);
    let set = json!({"set_var": {"var": "x", "value": {"arg": "n"}}});
    assert_eq!(legal(go(json!([set, "end_turn"]), x_is_2.clone())), [2]);
    let cleared = json!({"if": {"cond": {"compare": {"left": {"var": "x"}, "op": "ge", "right": 2}},
        "then": [{"clear_cell": 3}]}});
    assert_eq!(
        legal(go(
            json!([set, cleared, "end_turn"]),
            json!([{"cell_empty": 3}])
        )),
        [2, 3]
    );
    assert_eq!(
        legal(go(
            json!(["end_turn"]),
            json!([
            {"compare": {"left": "last_mover", "op": "eq", "right": 0}},
            {"compare": {"left": "current_player", "op": "eq", "right": 1}}])
        )),
        [0, 1, 2, 3]
    );
    // `find_piece`: lowest cell, -1 when there is none.
    assert_eq!(
        legal(go(
            json!([{"clear_cell": {"arg": "n"}}]),
            json!([
            {"compare": {"left": {"find_piece": {"piece": "b", "owner": {"seat": 1}}}, "op": "eq", "right": 5}}])
        )),
        [3]
    );

    let err = |extra| strip(slide.clone(), extra).unwrap_err();
    let e = err(go(json!([]), json!([{"repetition": 2}])));
    assert!(e.contains("repetition"), "{e}");
    let e = err(go(json!([]), json!([{"has_moves": {}}])));
    assert!(e.contains("must name an `action`"), "{e}");
    let e = err(go(
        json!([{"if": {"cond": {"has_moves": {"action": "go"}}, "then": ["end_turn"]}}]),
        x_is_2,
    ));
    assert!(e.contains("cycle"), "{e}");
}

#[test]
fn bad_movement_patterns_are_rejected_at_load() {
    for (moves, want) in [
        (json!([{}]), "either `slide` or `leap`"),
        (
            json!([{"slide": [0], "leap": [[0]]}]),
            "either `slide` or `leap`",
        ),
        (json!([{"slide": [2]}]), "direction number"),
        (json!([{"leap": [[]]}]), "path has"),
        (json!([{"leap": [[0]], "max": 2}]), "go with `slide`"),
        (
            json!([{"slide": [0], "clear_path": true}]),
            "goes with `leap`",
        ),
        (json!([{"slide": [0], "seat": 2}]), "seat"),
        (json!([{"slide": [0], "to_tag": "zz"}]), "unknown cell tag"),
        (json!([{"slide": [0], "target": "b"}]), "landing: capture"),
        (
            json!([{"slide": [0], "landing": "capture", "target": "zz"}]),
            "unknown piece",
        ),
    ] {
        let e = strip(moves.clone(), json!({})).unwrap_err();
        assert!(e.contains(want), "{moves}: {e}");
    }
}
