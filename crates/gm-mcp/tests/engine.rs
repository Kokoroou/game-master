//! Agent-style tests through the tool logic layer (no MCP transport).

use std::collections::BTreeMap;

use gm_core::diff::{SpecDiff, apply_diff};
use gm_core::{Game, GameRecord, Variant, replay};
use gm_mcp::engine::*;
use gm_mcp::explain::Topic;

fn new(e: &mut Engine, game: &str, preset: Option<&str>, players: u8, seed: u64) -> GameView {
    e.new_game(NewGameInput {
        game: game.into(),
        preset: preset.map(String::from),
        params: None,
        players: Some(players),
        seed: Some(seed),
        variant_id: None,
    })
    .unwrap()
}

fn replay_record(game_id: &str, record: &serde_json::Value, preset: Option<&str>) {
    let rec: GameRecord = serde_json::from_value(record.clone()).unwrap();
    let id = rec.game.clone().unwrap();
    let spec = gm_core::builtin::builtin_spec(&id).unwrap();
    let v = Variant {
        preset: preset.map(String::from),
        ..Default::default()
    };
    let game = Game::from_json(spec, &v).unwrap();
    replay(&game, &rec).unwrap_or_else(|e| panic!("{game_id}: {e}"));
}

/// Plays to the end, always taking `pick(legal_moves)`.
fn play_out(e: &mut Engine, mut v: GameView, suggest: bool) -> GameView {
    let mut guard = 0;
    while !v.terminal {
        guard += 1;
        assert!(guard < 5000, "game does not end");
        assert!(!v.legal_moves.is_empty());
        let mv = if suggest {
            e.suggest_move(SuggestInput {
                game_id: v.game_id.clone(),
                level: Some(SuggestLevel::Easy),
            })
            .unwrap()
            .suggested
        } else {
            v.legal_moves[0].clone()
        };
        v = e
            .play(PlayInput {
                game_id: v.game_id.clone(),
                mv,
            })
            .unwrap();
        assert!(
            v.chance
                .iter()
                .all(|c| ["d6", "season", "dice", "first", "second"].contains(&c.event.as_str()))
        );
    }
    v
}

#[test]
fn list_games_has_mnk_and_ludo() {
    let g = Engine::new().list_games().unwrap().games;
    let ids: Vec<_> = g.iter().map(|g| g.id.as_str()).collect();
    assert_eq!(
        ids,
        [
            "mnk",
            "ludo",
            "harvest",
            "kalah",
            "o-an-quan",
            "dots-and-boxes",
            "nine-mens-morris",
            "reversi",
            "draughts",
            "co-ganh",
            "oware",
            "breakthrough",
            "fox-and-hounds",
            "alquerque",
            "fanorona",
            "fox-and-geese",
            "bagh-chal",
            "tafl",
            "chess",
            "xiangqi",
            "shatranj",
            "makruk",
            "nim",
            "congkak",
            "snakes-and-ladders",
            "royal-game-of-ur",
            "game-of-the-goose"
        ]
    );
    assert!(g[0].presets.iter().any(|p| p.name == "tictactoe"));
    assert_eq!((g[1].min_players, g[1].max_players), (2, 4));
}

#[test]
fn agent_plays_tictactoe_first_legal_move() {
    let mut e = Engine::new();
    let v = new(&mut e, "mnk", Some("tictactoe"), 2, 1);
    assert_eq!(v.legal_moves.len(), 9);
    assert_eq!(v.to_move, Some(0));
    assert!(v.description.contains("X = seat 0"));
    let end = play_out(&mut e, v, false);
    assert!(end.terminal && end.legal_moves.is_empty());
    let r = e.get_record(&end.game_id).unwrap();
    replay_record(&end.game_id, &r.record, Some("tictactoe"));
}

#[test]
fn agent_plays_tictactoe_with_suggestions() {
    let mut e = Engine::new();
    let v = new(&mut e, "mnk", Some("tictactoe"), 2, 5);
    let end = play_out(&mut e, v, true);
    // Perfect-ish play ends in a draw or a win, never an error.
    assert!(end.terminal);
    let r = e.get_record(&end.game_id).unwrap();
    replay_record(&end.game_id, &r.record, Some("tictactoe"));
}

#[test]
fn agent_plays_ludo_two_players() {
    let mut e = Engine::new();
    let v = new(&mut e, "ludo", None, 2, 7);
    let end = play_out(&mut e, v, false);
    assert!(end.winner.is_some());
    let r = e.get_record(&end.game_id).unwrap();
    replay_record(&end.game_id, &r.record, None);
}

#[test]
fn agent_plays_harvest_three_players_with_suggestions() {
    let mut e = Engine::new();
    let v = new(&mut e, "harvest", Some("nhanh"), 3, 5);
    assert!(v.description.contains("rice"), "{}", v.description);
    let end = play_out(&mut e, v, true);
    let r = e.get_record(&end.game_id).unwrap();
    replay_record(&end.game_id, &r.record, Some("nhanh"));
}

#[test]
fn agent_plays_sowing_and_dots_games_with_suggestions() {
    for game in ["kalah", "o-an-quan", "dots-and-boxes"] {
        let mut e = Engine::new();
        let v = new(&mut e, game, None, 2, 11);
        assert!(
            v.description.contains("Array `"),
            "{game}: {}",
            v.description
        );
        let end = play_out(&mut e, v, true);
        assert!(end.terminal);
        let r = e.get_record(&end.game_id).unwrap();
        replay_record(&end.game_id, &r.record, None);
    }
}

#[test]
fn ludo_play_rolls_dice_and_reports_them() {
    let mut e = Engine::new();
    let v = new(&mut e, "ludo", None, 2, 3);
    assert_eq!(v.legal_moves[0].action, "roll");
    let v = e
        .play(PlayInput {
            game_id: v.game_id,
            mv: v.legal_moves[0].clone(),
        })
        .unwrap();
    assert_eq!(v.chance.len(), 1);
    let roll = v.chance[0].value.unwrap();
    assert!((1..=6).contains(&roll));
    assert!(v.description.contains(&format!("roll={roll}")));
}

#[test]
fn seed_is_deterministic() {
    let run = |seed| {
        let mut e = Engine::new();
        let v = new(&mut e, "ludo", None, 2, seed);
        let end = play_out(&mut e, v, false);
        e.get_record(&end.game_id).unwrap().record
    };
    assert_eq!(run(11), run(11));
    assert_ne!(run(11), run(12));
}

#[test]
fn illegal_move_lists_legal_moves() {
    let mut e = Engine::new();
    let v = new(&mut e, "mnk", Some("tictactoe"), 2, 1);
    let bad = MoveJson {
        action: "place".into(),
        args: BTreeMap::from([("cell".into(), 99)]),
    };
    let err = e
        .play(PlayInput {
            game_id: v.game_id.clone(),
            mv: bad,
        })
        .unwrap_err();
    assert!(
        err.contains("illegal move") && err.contains("Legal moves"),
        "{err}"
    );
    let err = e
        .play(PlayInput {
            game_id: "zzz".into(),
            mv: v.legal_moves[0].clone(),
        })
        .unwrap_err();
    assert!(err.contains("unknown game_id"));
    assert!(
        e.get_record(&v.game_id)
            .unwrap_err()
            .contains("not finished")
    );
}

#[test]
fn parallel_games_are_independent() {
    let mut e = Engine::new();
    let a = new(&mut e, "mnk", Some("tictactoe"), 2, 1);
    let b = new(&mut e, "mnk", Some("gomoku-freestyle"), 2, 1);
    assert_ne!(a.game_id, b.game_id);
    let a2 = e
        .play(PlayInput {
            game_id: a.game_id.clone(),
            mv: a.legal_moves[4].clone(),
        })
        .unwrap();
    assert_eq!(a2.move_count, 1);
    assert_eq!(e.get_state(&b.game_id).unwrap().move_count, 0);
    assert_eq!(e.legal_moves(&b.game_id).unwrap().legal_moves.len(), 225);
}

#[test]
fn suggest_returns_stats_and_unknown_game_errors() {
    let mut e = Engine::new();
    let v = new(&mut e, "mnk", Some("tictactoe"), 2, 1);
    let s = e
        .suggest_move(SuggestInput {
            game_id: v.game_id.clone(),
            level: Some(SuggestLevel::Medium),
        })
        .unwrap();
    assert_eq!(s.iterations, 1000);
    assert!(!s.stats.is_empty() && s.stats[0].visits > 0);
    assert!(v.legal_moves.contains(&s.suggested));
    let r = e
        .suggest_move(SuggestInput {
            game_id: v.game_id,
            level: Some(SuggestLevel::Random),
        })
        .unwrap();
    assert!(r.stats.is_empty());
    assert!(
        e.new_game(NewGameInput {
            game: "no-such-game".into(),
            ..Default::default()
        })
        .unwrap_err()
        .contains("unknown game")
    );
}

/// The committed structural variant `games/<base>/variants/<name>.json`.
fn committed_diff(base: &str, name: &str) -> SpecDiff {
    let path = format!(
        "{}/../../games/{base}/variants/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    SpecDiff::from_json(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn load_diff(e: &mut Engine, base: &str, name: &str) -> VariantOutput {
    e.load_variant(LoadVariantInput {
        diff: Some(committed_diff(base, name)),
        ..Default::default()
    })
    .unwrap()
}

fn texts(o: &ExplainOutput) -> String {
    o.clauses
        .iter()
        .map(|c| c.text.as_str())
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn every_committed_variant_loads_plays_and_explains() {
    let variants = [
        ("mnk", "mnk-center-first"),
        ("mnk", "mnk-exact"),
        ("mnk", "mnk-gravity"),
        ("mnk", "mnk-misere"),
        ("mnk", "mnk-no-diagonal"),
        ("ludo", "ludo-first-home"),
        ("ludo", "ludo-no-capture"),
        ("ludo", "ludo-retreat"),
        ("harvest", "harvest-calm"),
        ("harvest", "harvest-catchup"),
    ];
    let mut e = Engine::new();
    for (base, name) in variants {
        let v = load_diff(&mut e, base, name);
        assert_eq!((v.game.as_str(), v.spec_id.as_str()), (base, name));
        assert!(!v.changes.is_empty());

        // Same rules as `gm variant apply` followed by the default variant.
        let spec: gm_core::RuleSpec =
            serde_json::from_str(gm_core::builtin::builtin_spec(base).unwrap()).unwrap();
        let applied = apply_diff(&spec, &committed_diff(base, name)).unwrap();
        let game = Game::new(&applied, &Variant::default()).unwrap();
        assert_eq!(v.spec_hash, game.spec_hash());

        let view = e
            .new_game(NewGameInput {
                variant_id: Some(v.variant_id.clone()),
                seed: Some(1),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(view.game, name);

        let ask = ExplainInput {
            variant_id: Some(v.variant_id.clone()),
            ..Default::default()
        };
        let all = e.explain_rules(ask.clone()).unwrap();
        assert_eq!(all.spec_hash, v.spec_hash);
        assert!(all.clauses.iter().any(|c| c.topic == Topic::Changes));
        let ids: std::collections::BTreeSet<_> = all.clauses.iter().map(|c| &c.id).collect();
        assert_eq!(ids.len(), all.clauses.len(), "{name}: duplicate clause id");
        assert_eq!(all.clauses, e.explain_rules(ask).unwrap().clauses);
    }
}

#[test]
fn variant_games_follow_the_variant_rules_and_replay() {
    let mut e = Engine::new();
    let v = e
        .load_variant(LoadVariantInput {
            diff: Some(committed_diff("mnk", "mnk-gravity")),
            preset: Some("connect-4".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(v.params["k"], 4);
    let view = e
        .new_game(NewGameInput {
            game: "mnk".into(),
            variant_id: Some(v.variant_id.clone()),
            ..Default::default()
        })
        .unwrap();
    // Gravity: only the bottom row of the 6x7 board is playable.
    assert_eq!(view.legal_moves.len(), 7);
    let end = play_out(&mut e, view, false);
    let rec: GameRecord =
        serde_json::from_value(e.get_record(&end.game_id).unwrap().record).unwrap();
    assert_eq!(rec.spec_hash, v.spec_hash);
    let spec: gm_core::RuleSpec =
        serde_json::from_str(gm_core::builtin::builtin_spec("mnk").unwrap()).unwrap();
    let applied = apply_diff(&spec, &committed_diff("mnk", "mnk-gravity")).unwrap();
    replay(
        &Game::new(&applied, &Variant::preset("connect-4")).unwrap(),
        &rec,
    )
    .unwrap();
}

#[test]
fn parameter_variant_has_a_stable_id() {
    let mut e = Engine::new();
    let load = |e: &mut Engine, preset: Option<&str>, params| {
        e.load_variant(LoadVariantInput {
            game: Some("mnk".into()),
            preset: preset.map(String::from),
            params,
            ..Default::default()
        })
        .unwrap()
    };
    let a = load(&mut e, Some("tictactoe"), None);
    let params = BTreeMap::from([("m".into(), 3), ("n".into(), 3), ("k".into(), 3)]);
    let b = load(&mut Engine::new(), None, Some(params));
    assert_eq!(a.variant_id, b.variant_id);
    assert!(a.changes.is_empty());
    assert_ne!(a.variant_id, load(&mut e, None, None).variant_id);
}

#[test]
fn explain_states_the_rules_of_the_variant() {
    let e = Engine::new();
    let ask = |input| e.explain_rules(input).unwrap();
    let ttt = ExplainInput {
        game: Some("mnk".into()),
        preset: Some("tictactoe".into()),
        ..Default::default()
    };
    let end = ask(ExplainInput {
        topic: Some(Topic::End),
        ..ttt.clone()
    });
    assert!(end.clauses.iter().all(|c| c.topic == Topic::End));
    assert!(texts(&end).contains("ít nhất 3 quân"), "{}", texts(&end));
    let won = ask(ExplainInput {
        query: Some("khi nào thì thắng?".into()),
        ..ttt.clone()
    });
    assert!(texts(&won).contains("người vừa đi thắng"));
    assert!(won.clauses.len() < ask(ttt.clone()).clauses.len());
    let none = ask(ExplainInput {
        query: Some("zzzz".into()),
        ..ttt
    });
    assert!(none.clauses.is_empty() && none.actions == ["place"]);

    // Parameters decide which conditions exist at all.
    let enter = |value| {
        texts(&ask(ExplainInput {
            game: Some("ludo".into()),
            params: Some(BTreeMap::from([("enter_on_one".into(), value)])),
            action: Some("enter".into()),
            ..Default::default()
        }))
    };
    assert!(enter(0).contains("`roll` = 6") && !enter(0).contains("`roll` = 1"));
    assert!(
        enter(1).contains("(`roll` = 6) hoặc (`roll` = 1)"),
        "{}",
        enter(1)
    );
}

#[test]
fn structural_change_shows_in_the_clauses() {
    let mut e = Engine::new();
    let v = load_diff(&mut e, "mnk", "mnk-exact");
    let out = e
        .explain_rules(ExplainInput {
            variant_id: Some(v.variant_id),
            topic: Some(Topic::End),
            ..Default::default()
        })
        .unwrap();
    assert!(texts(&out).contains("chuỗi đúng 5 quân"), "{}", texts(&out));
}

#[test]
fn bad_variants_are_rejected() {
    let mut e = Engine::new();
    let load = |e: &mut Engine, input| e.load_variant(input).unwrap_err();
    assert!(load(&mut e, LoadVariantInput::default()).contains("give `game` or `diff`"));
    let err = load(
        &mut e,
        LoadVariantInput {
            game: Some("ludo".into()),
            diff: Some(committed_diff("mnk", "mnk-exact")),
            ..Default::default()
        },
    );
    assert!(err.contains("for base `mnk`"), "{err}");
    let mut broken = committed_diff("mnk", "mnk-exact");
    broken.ops = vec![gm_core::diff::DiffOp::Remove {
        path: "/actions/@nope".into(),
    }];
    let err = load(
        &mut e,
        LoadVariantInput {
            diff: Some(broken),
            ..Default::default()
        },
    );
    assert!(err.contains("nope"), "{err}");
    let err = e
        .new_game(NewGameInput {
            variant_id: Some("v-none".into()),
            ..Default::default()
        })
        .unwrap_err();
    assert!(err.contains("load_variant"), "{err}");
    let v = load_diff(&mut e, "mnk", "mnk-exact");
    let err = e
        .new_game(NewGameInput {
            variant_id: Some(v.variant_id),
            preset: Some("tictactoe".into()),
            ..Default::default()
        })
        .unwrap_err();
    assert!(err.contains("fixed by `variant_id`"), "{err}");
    let err = e
        .explain_rules(ExplainInput {
            game: Some("mnk".into()),
            action: Some("roll".into()),
            ..Default::default()
        })
        .unwrap_err();
    assert!(err.contains("available: place"), "{err}");
}

#[test]
fn sowing_games_explain_arrays_and_loops() {
    let e = Engine::new();
    for game in ["kalah", "o-an-quan", "dots-and-boxes"] {
        let out = e
            .explain_rules(ExplainInput {
                game: Some(game.into()),
                topic: Some(Topic::Actions),
                ..Default::default()
            })
            .unwrap();
        let t = texts(&out);
        assert!(!out.clauses.is_empty(), "{game}: no clauses");
        assert!(t.contains('['), "{game}: array elements are not named\n{t}");
    }
    let kalah = texts(
        &e.explain_rules(ExplainInput {
            game: Some("kalah".into()),
            ..Default::default()
        })
        .unwrap(),
    );
    assert!(
        kalah.contains("lặp") || kalah.contains("chạy từ"),
        "{kalah}"
    );
}

#[test]
fn agent_plays_board_games_with_directions_and_piece_kinds() {
    for game in [
        "nine-mens-morris",
        "reversi",
        "draughts",
        "chess",
        "xiangqi",
        "shatranj",
        "makruk",
    ] {
        let mut e = Engine::new();
        let v = new(&mut e, game, None, 2, 3);
        // The bot suggests a legal move (MCTS runs on the new primitives).
        let s = e
            .suggest_move(SuggestInput {
                game_id: v.game_id.clone(),
                level: Some(SuggestLevel::Easy),
            })
            .unwrap()
            .suggested;
        assert!(v.legal_moves.contains(&s), "{game}: {s:?}");
        let end = play_out(&mut e, v, false);
        assert!(end.terminal);
        let r = e.get_record(&end.game_id).unwrap();
        replay_record(&end.game_id, &r.record, None);
    }
}

#[test]
fn board_games_explain_new_primitives() {
    let e = Engine::new();
    let text = |game: &str| {
        texts(
            &e.explain_rules(ExplainInput {
                game: Some(game.into()),
                ..Default::default()
            })
            .unwrap(),
        )
    };
    let morris = text("nine-mens-morris");
    assert!(morris.contains("kề"), "{morris}");
    assert!(morris.contains("Hướng `ngang`"), "{morris}");
    assert!(morris.contains("lặp lại ít nhất 3 lần"), "{morris}");
    assert!(morris.contains("thì thua"), "{morris}");
    let reversi = text("reversi");
    assert!(reversi.contains("số ô liên tiếp"), "{reversi}");
    assert!(reversi.contains("Đầu ván, quân `disc`"), "{reversi}");
    assert!(reversi.contains("còn nước đi hợp lệ"), "{reversi}");
    let draughts = text("draughts");
    assert!(draughts.contains("còn nước `jump` hợp lệ"), "{draughts}");
    assert!(draughts.contains("có quân `king`"), "{draughts}");
    assert!(draughts.contains("chuyển quân ở"), "{draughts}");
    let chess = text("chess");
    for want in [
        "Cách đi của quân `rook`: đi thẳng theo hướng số 0, 1, 4, 5, không giới hạn số ô",
        "đi theo chuỗi hướng số 4→6",
        "mà quân ở ô [`from`] đi tới được",
        "Sau khi thực hiện `move`, thế cờ phải thoả: không phải (ô [nơi đứng của quân `king` của người vừa đi] bị quân của người đang đi tấn công)",
        "tính là một phần của thế cờ",
        "Nhóm ô `last_rows`",
    ] {
        assert!(chess.contains(want), "{want}\n{chess}");
    }
    let xiangqi = text("xiangqi");
    assert!(
        xiangqi.contains("phải nhảy qua đúng 1 quân bất kỳ; chỉ khi ăn"),
        "{xiangqi}"
    );
    assert!(xiangqi.contains("chỉ khi ăn quân `general`"), "{xiangqi}");
}

#[test]
fn data_only_games_play_and_explain_their_rules() {
    for (game, words) in [
        (
            "co-ganh",
            &["Hướng `cheo`", "`open`[", "lặp lại ít nhất 3 lần"][..],
        ),
        ("oware", &["`board`[", "`score`"][..]),
        ("breakthrough", &["Bàn", "`man`"][..]),
        ("fox-and-hounds", &["`fox`", "`hound`", "thì thua"][..]),
        ("nim", &["`heaps`[", "thì thua"][..]),
        ("congkak", &["`board`[", "kho"][..]),
        ("snakes-and-ladders", &["Hướng `thang`", "`token`"][..]),
        ("royal-game-of-ur", &["`piece`", "Nhóm ô `rosette`"][..]),
        ("game-of-the-goose", &["`token`", "Nhóm ô `goose`"][..]),
        ("alquerque", &["Hướng `cheo`", "`jump`"][..]),
        ("fanorona", &["`approach`", "`withdraw`", "`visited`["][..]),
        ("fox-and-geese", &["`goose`", "`fox`", "thì thua"][..]),
        ("bagh-chal", &["`goat`", "`tiger`", "`captured`"][..]),
        ("tafl", &["`king`", "Nhóm ô `corner`"][..]),
    ] {
        let mut e = Engine::new();
        let v = new(&mut e, game, None, 2, 3);
        let end = play_out(&mut e, v, false);
        assert!(end.terminal);
        let r = e.get_record(&end.game_id).unwrap();
        replay_record(&end.game_id, &r.record, None);
        let t = texts(
            &e.explain_rules(ExplainInput {
                game: Some(game.into()),
                ..Default::default()
            })
            .unwrap(),
        );
        for w in words {
            assert!(t.contains(w), "{game}: `{w}` not in\n{t}");
        }
    }
}

fn analyze(e: &Engine, args: serde_json::Value) -> Result<gm_mcp::analyze::AnalyzeOutput, String> {
    let input = serde_json::from_value(args).unwrap();
    e.analysis(input).map(|job| job.run())
}

#[test]
fn analyze_variant_reports_size_and_balance_deterministically() {
    let e = Engine::new();
    let args = serde_json::json!(
        {"game":"mnk","preset":"tictactoe","games":50,"skill_games":6,"seed":3}
    );
    let a = analyze(&e, args.clone()).unwrap();
    assert!(a.valid && a.errors.is_empty(), "{:?}", a.errors);
    let size = a.size.as_ref().unwrap();
    assert_eq!((size.cells, size.rows, size.players), (9, Some(3), 2));
    assert_eq!(size.initial_legal_moves, 9);
    let limits = a.limits.as_ref().unwrap();
    assert_eq!((limits.games, limits.skill_games), (50, 6));
    assert!(limits.estimated_moves <= limits.work_budget);

    // Same numbers as `gm report` with the same configuration.
    let game = Game::from_json(
        gm_core::builtin::builtin_spec("mnk").unwrap(),
        &Variant::preset("tictactoe"),
    )
    .unwrap();
    let mut cfg = gm_bot::ReportConfig::new(2, 50, 3);
    cfg.skill_games = 6;
    cfg.max_decisions = 1_000;
    let report = gm_bot::balance_report(&game, &cfg).unwrap();
    assert_eq!(
        a.report.as_ref().unwrap(),
        &serde_json::to_value(&report).unwrap()
    );
    let again = analyze(&e, args).unwrap();
    assert_eq!(
        serde_json::to_string(&a).unwrap(),
        serde_json::to_string(&again).unwrap()
    );
}

#[test]
fn analyze_variant_takes_a_loaded_variant_or_a_diff() {
    let mut e = Engine::new();
    let diff: serde_json::Value =
        serde_json::from_str(include_str!("../../../games/mnk/variants/mnk-misere.json")).unwrap();
    let v = e
        .load_variant(
            serde_json::from_value(serde_json::json!({"diff": diff, "preset": "tictactoe"}))
                .unwrap(),
        )
        .unwrap();
    let small = serde_json::json!({"games": 20, "skill_games": 2});
    let with = |mut base: serde_json::Value| {
        base.as_object_mut()
            .unwrap()
            .extend(small.as_object().unwrap().clone());
        base
    };
    let by_id = analyze(
        &e,
        with(serde_json::json!({"variant_id": v.variant_id.clone()})),
    )
    .unwrap();
    let by_diff = analyze(
        &e,
        with(serde_json::json!({"diff": diff, "preset": "tictactoe"})),
    )
    .unwrap();
    assert_eq!(by_id.variant.as_ref().unwrap().spec_hash, v.spec_hash);
    assert_eq!(by_id.report, by_diff.report);
    assert!(!by_id.variant.unwrap().changes.is_empty());
}

#[test]
fn analyze_variant_tells_invalid_rules_from_bad_requests() {
    let e = Engine::new();
    for args in [
        serde_json::json!({"game":"mnk","preset":"nope"}),
        serde_json::json!({"game":"mnk","params":{"k":-1}}),
    ] {
        let a = analyze(&e, args).unwrap();
        assert!(!a.valid && !a.errors.is_empty() && a.report.is_none());
    }
    for args in [
        serde_json::json!({}),
        serde_json::json!({"game":"go"}),
        serde_json::json!({"variant_id":"v-missing"}),
        serde_json::json!({"game":"mnk","players":7}),
        serde_json::json!({"game":"mnk","games":0}),
        serde_json::json!({"game":"mnk","games":2001}),
        serde_json::json!({"game":"mnk","skill_games":201}),
        serde_json::json!({"game":"mnk","max_decisions":2001}),
    ] {
        assert!(analyze(&e, args.clone()).is_err(), "{args}");
    }
}
