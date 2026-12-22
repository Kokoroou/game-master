//! Agent-style tests through the tool logic layer (no MCP transport).

use std::collections::BTreeMap;

use gm_core::{Game, GameRecord, Variant, replay};
use gm_mcp::engine::*;

fn new(e: &mut Engine, game: &str, preset: Option<&str>, players: u8, seed: u64) -> GameView {
    e.new_game(NewGameInput {
        game: game.into(),
        preset: preset.map(String::from),
        params: None,
        players: Some(players),
        seed: Some(seed),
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
                .all(|c| c.event == "d6" || c.event == "season")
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
            "dots-and-boxes"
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
            game: "chess".into(),
            ..Default::default()
        })
        .unwrap_err()
        .contains("unknown game")
    );
}
