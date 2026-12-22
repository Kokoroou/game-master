//! Notation GMN1 (ADR 0005): hand-written examples and property tests
//! record → notation → record.

mod common;

use common::*;
use gm_core::builtin::BUILTIN;
use gm_core::notation::{
    self, ChanceMode, EncodeOptions, Header, HeaderResult, NotationError, coded_moves, decode,
    encode, encode_moves, encode_with_variant, move_code, move_from_code,
};
use gm_core::playout::{bot_rng, random_playout, uniform_index};
use gm_core::{Game, GameRecord, Move, RuleSpec, State, Variant, replay};
use proptest::prelude::*;

fn spec(json: &str) -> RuleSpec {
    serde_json::from_str(json).unwrap()
}

fn opts(chance: ChanceMode, pretty: bool) -> EncodeOptions {
    EncodeOptions {
        chance,
        pretty,
        ..EncodeOptions::default()
    }
}

/// Random game where chance outcomes are also picked at random (not from the seed), so that
/// they must be written explicitly.
fn playout_free_chance(game: &Game, seed: u64, players: u8) -> (State, Vec<Move>) {
    let mut s = State::new(game, seed, players).unwrap();
    let mut rng = bot_rng(seed ^ 0x5eed);
    let mut moves = Vec::new();
    while !s.is_terminal() {
        let legal = s.legal_moves();
        let mv = legal[uniform_index(&mut rng, legal.len())];
        s.apply_in_place(&mv).unwrap();
        moves.push(mv);
        assert!(moves.len() < 50_000);
    }
    (s, moves)
}

fn round_trip(spec_json: &str, game: &Game, record: &GameRecord, o: &EncodeOptions) -> String {
    let rs = spec(spec_json);
    let text = encode(&rs, record, o).unwrap();
    let decoded = decode(&rs, &text).unwrap_or_else(|e| panic!("{e}\n{text}"));
    let back = decoded.record().expect("finished game");
    assert_eq!(&back, record, "round trip changed the record:\n{text}");
    replay(game, &back).unwrap();
    text
}

#[test]
fn caro_example_is_readable() {
    // Five in a row on column h, 15×15 (gomoku-freestyle = defaults).
    let game = mnk(15, 15, 5);
    // Row 0 is the top row; h8 is the centre (row 7, col 7).
    let cells = [
        (7, 7),
        (7, 8),
        (6, 7),
        (6, 8),
        (5, 7),
        (5, 8),
        (8, 7),
        (8, 8),
        (9, 7),
    ];
    let mut s = State::new(&game, 0, 2).unwrap();
    let mut moves = vec![];
    for (r, c) in cells {
        let m = place(r * 15 + c);
        s = s.apply(&m).unwrap();
        moves.push(m);
    }
    let record = GameRecord::new(&s, moves).unwrap();
    let text = round_trip(MNK, &game, &record, &EncodeOptions::default());
    let body = text.lines().nth(1).unwrap();
    assert_eq!(body, "h8i8h9i9h10i10h7i7h6");
    let header = Header::parse(&text).unwrap();
    assert_eq!(header.game, "mnk");
    assert_eq!(header.players, 2);
    assert_eq!(header.result, Some(HeaderResult::Winner(0)));
    assert!(
        header.params.is_empty(),
        "defaults need no parameters: {text}"
    );
    let pretty = round_trip(MNK, &game, &record, &opts(ChanceMode::Auto, true));
    assert_eq!(
        pretty.lines().nth(1).unwrap(),
        "h8 i8 h9 i9 h10 i10 h7 i7 h6"
    );
}

#[test]
fn prefix_tokens_get_a_space() {
    // On 15 rows, `a1` is a prefix of `a10`..`a15`: a space must follow it.
    let game = mnk(15, 15, 5);
    let mut s = State::new(&game, 0, 2).unwrap();
    let mut moves = vec![];
    for cell in [
        14 * 15,
        0,
        14 * 15 + 1,
        1,
        14 * 15 + 2,
        2,
        14 * 15 + 3,
        3,
        14 * 15 + 4,
    ] {
        let m = place(cell);
        s = s.apply(&m).unwrap();
        moves.push(m);
    }
    let record = GameRecord::new(&s, moves).unwrap();
    let text = round_trip(MNK, &game, &record, &EncodeOptions::default());
    assert_eq!(text.lines().nth(1).unwrap(), "a1 a15b1 b15c1 c15d1 d15e1");
}

#[test]
fn tictactoe_uses_the_preset() {
    let game = Game::from_json(MNK, &Variant::preset("tictactoe")).unwrap();
    let (end, moves) = random_playout(&game, 3, 2).unwrap();
    let record = GameRecord::new(&end, moves).unwrap();
    let text = round_trip(MNK, &game, &record, &EncodeOptions::default());
    assert!(text.starts_with("GMN1 mnk @tictactoe #"), "{text}");
    assert!(text.contains(" S3"), "{text}");
}

#[test]
fn ludo_example_modes() {
    let game = ludo(&Variant::default());
    let (end, moves) = random_playout(&game, 7, 4).unwrap();
    let record = GameRecord::new(&end, moves).unwrap();
    let seeded = round_trip(LUDO, &game, &record, &EncodeOptions::default());
    assert!(seeded.lines().next().unwrap().contains(" S7~"), "{seeded}");
    let explicit = round_trip(LUDO, &game, &record, &opts(ChanceMode::Explicit, false));
    assert!(!explicit.contains('~'));
    let pretty = round_trip(LUDO, &game, &record, &opts(ChanceMode::Explicit, true));
    assert!(pretty.lines().skip(1).all(|l| l.len() <= 72));
    let json = serde_json::to_string(&record).unwrap();
    assert!(
        seeded.len() * 10 < json.len(),
        "seeded {} vs json {}",
        seeded.len(),
        json.len()
    );
    assert!(
        explicit.len() * 10 < json.len(),
        "explicit {} vs json {}",
        explicit.len(),
        json.len()
    );
}

#[test]
fn seed_mode_rejects_free_chance_and_auto_falls_back() {
    let game = Game::from_json(DICE_RACE, &Variant::default()).unwrap();
    let (end, moves) = playout_free_chance(&game, 11, 2);
    let record = GameRecord::new(&end, moves).unwrap();
    let rs = spec(DICE_RACE);
    let err = encode(&rs, &record, &opts(ChanceMode::Seed, false)).unwrap_err();
    assert_eq!(err.code(), "illegal_move");
    let text = round_trip(DICE_RACE, &game, &record, &EncodeOptions::default());
    assert!(!text.contains('~'));
}

#[test]
fn header_round_trip_with_names_and_tags() {
    let mut h = Header::parse("GMN1 ludo @nhanh-2-ngua safe_cells=1 #abcd1234 P3 S99~ W2").unwrap();
    assert_eq!(h.preset.as_deref(), Some("nhanh-2-ngua"));
    assert_eq!(h.params.get("safe_cells"), Some(&1));
    assert!(h.chance_from_seed);
    assert_eq!(h.seed, 99);
    h.names.insert(0, "Lan Anh 100%".into());
    h.names.insert(1, "Bot vừa".into());
    h.tags.insert("D".into(), "2026-12-19".into());
    let line = h.to_line();
    assert!(line.contains("N0=Lan%20Anh%20100%25"), "{line}");
    assert!(line.contains("N1=Bot%20vừa"), "{line}");
    assert_eq!(Header::parse(&line).unwrap(), h);
    assert_eq!(
        Header::parse("GMN1 mnk P2 W-").unwrap().result,
        Some(HeaderResult::Draw)
    );
}

#[test]
fn bad_inputs_are_rejected() {
    let rs = spec(MNK);
    let cases = [
        ("", "bad_header"),
        ("PGN mnk P2", "bad_header"),
        ("GMN1 mnk", "bad_header"),
        ("GMN1 mnk P2 ?x", "bad_header"),
        ("GMN1 ludo P2\n", "wrong_game"),
        ("GMN1 mnk #00000000 P2\nh8", "spec_hash_mismatch"),
        ("GMN1 mnk k=99 P2\nh8", "bad_variant"),
        ("GMN1 mnk P9\nh8", "setup_failed"),
        ("GMN1 mnk P2\nh8h8", "bad_token"),
        ("GMN1 mnk P2\nz99", "bad_token"),
        ("GMN1 mnk P2 W0\nh8i9", "result_mismatch"),
        ("GMN1 mnk @tictactoe P2\na1b1a2b2a3 c3", "bad_token"),
    ];
    for (text, code) in cases {
        let err = decode(&rs, text).expect_err(text);
        assert_eq!(err.code(), code, "{text}: {err}");
    }
}

#[test]
fn unfinished_game_decodes_without_record() {
    let rs = spec(MNK);
    let d = decode(&rs, "GMN1 mnk P2\nh8 i9 ; khai cuộc\n").unwrap();
    assert_eq!(d.moves.len(), 2);
    assert!(d.record().is_none());
    assert!(matches!(
        decode(&rs, "GMN1 mnk P2 W1\nh8"),
        Err(NotationError::Result { .. })
    ));
}

#[test]
fn encode_checks_the_spec_hash() {
    let game = mnk(3, 3, 3);
    let (end, moves) = random_playout(&game, 1, 2).unwrap();
    let mut record = GameRecord::new(&end, moves).unwrap();
    record.spec_hash = "0".repeat(64);
    let err = encode(&spec(MNK), &record, &EncodeOptions::default()).unwrap_err();
    assert_eq!(err.code(), "spec_hash_mismatch");
    assert_eq!(notation::MAGIC, "GMN1");
}

/// The first `n` moves of a game, written and read back: same moves, same state.
fn prefix_round_trip(
    rs: &RuleSpec,
    variant: &Variant,
    start: &State,
    moves: &[Move],
    o: &EncodeOptions,
) -> String {
    let mut s = start.clone();
    for m in moves {
        s.apply_in_place(m).unwrap();
    }
    let text = encode_moves(rs, variant, start.seed(), start.players(), moves, o).unwrap();
    let d = decode(rs, &text).unwrap_or_else(|e| panic!("{e}\n{text}"));
    assert_eq!(d.moves, moves, "{text}");
    assert_eq!(d.state.to_json(), s.to_json(), "{text}");
    let header = Header::parse(&text).unwrap();
    let count = (!s.is_terminal()).then_some(moves.len() as u32);
    assert_eq!(header.moves, count, "{text}");
    assert_eq!(header.result.is_some(), s.is_terminal(), "{text}");
    text
}

/// Every legal move has its own code, and the code names that move.
fn check_codes(s: &State) {
    let coded = coded_moves(s).unwrap();
    let legal = s.legal_moves();
    assert_eq!(coded.iter().map(|c| c.mv).collect::<Vec<_>>(), legal);
    for c in &coded {
        assert_eq!(move_from_code(s, &c.code).unwrap(), c.mv, "{}", c.code);
    }
    if let Some(c) = coded.last() {
        assert_eq!(move_code(s, &c.mv).unwrap(), c.code);
    }
}

/// Every built-in game and preset: unfinished prefixes and move codes survive a round trip.
#[test]
fn every_builtin_game_round_trips_mid_game() {
    for (id, json) in BUILTIN {
        let rs = spec(json);
        let mut variants = vec![Variant::default()];
        variants.extend(rs.presets.keys().map(|p| Variant::preset(p)));
        for (k, variant) in variants.iter().enumerate() {
            let game = Game::new(&rs, variant).unwrap();
            let players = rs.players.max;
            let start = State::new(&game, 40 + k as u64, players).unwrap();
            let mut s = start.clone();
            let mut rng = bot_rng(k as u64);
            let mut moves = vec![];
            while !s.is_terminal() && moves.len() < 120 {
                let n = moves.len();
                if n < 12 || n % 17 == 0 {
                    check_codes(&s);
                    for chance in [ChanceMode::Auto, ChanceMode::Explicit] {
                        prefix_round_trip(&rs, variant, &start, &moves, &opts(chance, n % 2 == 1));
                    }
                }
                let mv = s.sample_chance().unwrap_or_else(|| {
                    let legal = s.legal_moves();
                    legal[uniform_index(&mut rng, legal.len())]
                });
                s.apply_in_place(&mv).unwrap();
                moves.push(mv);
            }
            assert!(!moves.is_empty(), "{id}");
            prefix_round_trip(&rs, variant, &start, &moves, &EncodeOptions::default());
        }
    }
}

#[test]
fn unfinished_game_records_its_move_count() {
    let rs = spec(MNK);
    let text = encode_moves(
        &rs,
        &Variant::default(),
        0,
        2,
        &[place(112), place(98)],
        &EncodeOptions::default(),
    )
    .unwrap();
    let (header, body) = text.split_once('\n').unwrap();
    assert!(header.ends_with(" P2 M2"), "{header}");
    assert_eq!(body, "h8i9\n");
}

/// Stopping before, between and after forced moves gives different games; without `M` the reader
/// plays the forced moves on, as it always did.
#[test]
fn forced_moves_at_the_end_are_not_lost_or_added() {
    let rs = spec(LUDO);
    let variant = Variant::default();
    let start = State::new(&ludo(&variant), 7, 4).unwrap();
    let (_, moves) = random_playout(start.game(), 7, 4).unwrap();
    let at = |n: usize, chance| {
        prefix_round_trip(&rs, &variant, &start, &moves[..n], &opts(chance, false))
    };
    // Nothing written in the movetext yet: the roll is forced and the die follows the seed.
    for n in 0..3 {
        assert!(at(n, ChanceMode::Seed).lines().count() == 1);
    }
    assert!(at(0, ChanceMode::Explicit).trim_end().ends_with("P4 S7 M0"));
    let open = decode(&rs, "GMN1 ludo P4 S7\n").unwrap();
    assert_eq!(open.moves.len(), 1, "the forced roll is played");
}

#[test]
fn finished_games_are_written_as_before() {
    for (json, seed) in [(MNK, 3), (LUDO, 7)] {
        let rs = spec(json);
        let variant = Variant::default();
        let game = Game::new(&rs, &variant).unwrap();
        let (end, moves) = random_playout(&game, seed, 2).unwrap();
        let record = GameRecord::new(&end, moves.clone()).unwrap();
        let o = EncodeOptions::default();
        let text = encode_moves(&rs, &variant, seed, 2, &moves, &o).unwrap();
        assert_eq!(
            text,
            encode_with_variant(&rs, &variant, &record, &o).unwrap()
        );
        assert_eq!(Header::parse(&text).unwrap().moves, None);
    }
}

#[test]
fn move_count_is_checked() {
    let rs = spec(MNK);
    for (text, code) in [
        ("GMN1 mnk P2 M3\nh8i9", "move_count_mismatch"),
        ("GMN1 mnk P2 M1\nh8i9", "bad_token"),
        ("GMN1 mnk P2 M99999999999\nh8", "bad_header"),
        ("GMN1 mnk P2 M1 M1\nh8", "bad_header"),
        (
            "GMN1 mnk @tictactoe P2 M6\na1b1a2b2a3",
            "move_count_mismatch",
        ),
    ] {
        let err = decode(&rs, text).expect_err(text);
        assert_eq!(err.code(), code, "{text}: {err}");
    }
    assert!(decode(&rs, "GMN1 mnk P2 M1\nh8 ; hết\n").is_ok());
    // `M=..` stays a free tag.
    let h = Header::parse("GMN1 mnk P2 M=1").unwrap();
    assert_eq!((h.moves, h.tags["M"].as_str()), (None, "1"));
    assert!(
        encode_moves(
            &rs,
            &Variant::default(),
            0,
            2,
            &[place(0); 2],
            &opts(ChanceMode::Auto, false)
        )
        .is_err()
    );
}

#[test]
fn move_codes_by_hand() {
    let game = mnk(15, 15, 5);
    let s = State::new(&game, 0, 2).unwrap();
    assert_eq!(move_code(&s, &place(112)).unwrap(), "h8");
    for form in ["h8", "Ph8", "[place]h8"] {
        assert_eq!(move_from_code(&s, form).unwrap(), place(112));
    }
    // A code is one whole token, unlike a movetext.
    for bad in ["", " h8", "h8 ", "h8i9", "h", "z99", "H8", "é"] {
        assert_eq!(move_from_code(&s, bad).unwrap_err().code(), "bad_token");
    }
    let s = s.apply(&place(112)).unwrap();
    assert_eq!(move_from_code(&s, "h8").unwrap_err().code(), "bad_token");
    assert_eq!(
        move_code(&s, &place(112)).unwrap_err().code(),
        "illegal_move"
    );

    // Forced moves are absent from a movetext but still have a code; dice use their faces.
    let s = State::new(&ludo(&Variant::default()), 1, 2).unwrap();
    let roll = Move::new("roll", &[]).unwrap();
    assert_eq!(move_code(&s, &roll).unwrap(), "R");
    let s = s.apply(&roll).unwrap();
    let codes: Vec<String> = coded_moves(&s)
        .unwrap()
        .into_iter()
        .map(|c| c.code)
        .collect();
    assert_eq!(codes, ["1", "2", "3", "4", "5", "6"]);

    let (end, _) = random_playout(&game, 1, 2).unwrap();
    assert!(coded_moves(&end).unwrap().is_empty());
    assert_eq!(move_from_code(&end, "a1").unwrap_err().code(), "bad_token");
}

fn ludo_variant() -> impl Strategy<Value = Variant> {
    (
        (1i64..=4, 0i64..=1, 0i64..=1, 2i64..=4),
        (0i64..=1, 0i64..=1, 0i64..=1, 0i64..=1),
    )
        .prop_map(|((pieces, one, six, limit), (exact, jump, safe, cap))| {
            Variant::default()
                .with_param("pieces", pieces)
                .with_param("enter_on_one", one)
                .with_param("bonus_roll_on_six", six)
                .with_param("six_limit", limit)
                .with_param("exact_finish", exact)
                .with_param("no_jump", jump)
                .with_param("safe_cells", safe)
                .with_param("bonus_roll_on_capture", cap)
        })
}

fn any_opts() -> impl Strategy<Value = EncodeOptions> {
    (
        prop_oneof![
            Just(ChanceMode::Auto),
            Just(ChanceMode::Explicit),
            Just(ChanceMode::Seed)
        ],
        any::<bool>(),
    )
        .prop_map(|(c, p)| opts(c, p))
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(96))]

    #[test]
    fn mnk_round_trip(m in 1i64..=20, n in 1i64..=30, k in 1i64..=6, seed in any::<u64>(), o in any_opts()) {
        let game = mnk(m, n, k);
        let (end, moves) = random_playout(&game, seed, 2).unwrap();
        let record = GameRecord::new(&end, moves).unwrap();
        round_trip(MNK, &game, &record, &o);
    }

    #[test]
    fn dice_race_round_trip(t in 1i64..=60, p in 2u8..=4, seed in any::<u64>(), free in any::<bool>(), pretty in any::<bool>()) {
        let game = Game::from_json(DICE_RACE, &Variant::default().with_param("target", t)).unwrap();
        let (end, moves) = if free { playout_free_chance(&game, seed, p) } else { random_playout(&game, seed, p).unwrap() };
        let record = GameRecord::new(&end, moves).unwrap();
        round_trip(DICE_RACE, &game, &record, &opts(ChanceMode::Auto, pretty));
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(24))]

    #[test]
    fn ludo_round_trip(v in ludo_variant(), p in 2u8..=4, seed in any::<u64>(), free in any::<bool>(), pretty in any::<bool>()) {
        let game = ludo(&v);
        let (end, moves) = if free { playout_free_chance(&game, seed, p) } else { random_playout(&game, seed, p).unwrap() };
        let record = GameRecord::new(&end, moves).unwrap();
        let chance = if free { ChanceMode::Auto } else { ChanceMode::Seed };
        round_trip(LUDO, &game, &record, &opts(chance, pretty));
        if !free {
            round_trip(LUDO, &game, &record, &opts(ChanceMode::Explicit, pretty));
        }
    }
    #[test]
    fn ludo_prefix_round_trip(v in ludo_variant(), p in 2u8..=4, seed in any::<u64>(), free in any::<bool>(), cut in any::<prop::sample::Index>(), pretty in any::<bool>()) {
        let game = ludo(&v);
        let (_, moves) = if free { playout_free_chance(&game, seed, p) } else { random_playout(&game, seed, p).unwrap() };
        let start = State::new(&game, seed, p).unwrap();
        let n = cut.index(moves.len() + 1);
        for chance in [ChanceMode::Auto, ChanceMode::Explicit] {
            prefix_round_trip(&spec(LUDO), &v, &start, &moves[..n], &opts(chance, pretty));
        }
    }
}
