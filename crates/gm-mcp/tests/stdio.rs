//! Runs the real `gm-mcp` binary over stdio; a fake agent plays full games through MCP only.

use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

use gm_core::{Game, GameRecord, Variant, replay};
use serde_json::{Value, json};

struct Client {
    child: Child,
    stdin: ChildStdin,
    out: BufReader<ChildStdout>,
    next: u64,
}

impl Client {
    fn start() -> Client {
        let mut child = Command::new(env!("CARGO_BIN_EXE_gm-mcp"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let stdin = child.stdin.take().unwrap();
        let out = BufReader::new(child.stdout.take().unwrap());
        Client {
            child,
            stdin,
            out,
            next: 1,
        }
    }

    fn send(&mut self, v: Value) {
        writeln!(self.stdin, "{v}").unwrap();
        self.stdin.flush().unwrap();
    }

    fn request(&mut self, method: &str, params: Value) -> Value {
        let id = self.next;
        self.next += 1;
        self.send(json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}));
        loop {
            let mut line = String::new();
            assert!(self.out.read_line(&mut line).unwrap() > 0, "server closed");
            let v: Value = serde_json::from_str(&line).unwrap();
            if v["id"] == json!(id) {
                return v;
            }
        }
    }

    fn initialize(&mut self) -> Value {
        let r = self.request(
            "initialize",
            json!({"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"test","version":"0"}}),
        );
        self.send(json!({"jsonrpc":"2.0","method":"notifications/initialized"}));
        r
    }

    /// Calls a tool; returns `Ok(output)` or `Err(message)` when `isError`.
    fn call(&mut self, name: &str, args: Value) -> Result<Value, String> {
        let r = self.request("tools/call", json!({"name": name, "arguments": args}));
        let res = &r["result"];
        assert!(res.is_object(), "{r}");
        let text = res["content"][0]["text"].as_str().unwrap_or("").to_string();
        if res["isError"] == json!(true) {
            return Err(text);
        }
        Ok(match res.get("structuredContent") {
            Some(s) if !s.is_null() => s.clone(),
            _ => serde_json::from_str(&text).unwrap(),
        })
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Plays `game_id` to the end using only tools. `suggest`: use `suggest_move`, else first legal move.
fn agent_plays(c: &mut Client, mut view: Value, suggest: bool) -> Value {
    let id = view["game_id"].as_str().unwrap().to_string();
    for _ in 0..5000 {
        if view["terminal"] == json!(true) {
            return view;
        }
        let mv = if suggest {
            c.call("suggest_move", json!({"game_id": id, "level": "easy"}))
                .unwrap()["move"]
                .clone()
        } else {
            view["legal_moves"][0].clone()
        };
        view = c.call("play", json!({"game_id": id, "move": mv})).unwrap();
    }
    panic!("game did not finish");
}

fn check_record(c: &mut Client, id: &str, preset: Option<&str>) -> GameRecord {
    let rec = c.call("get_record", json!({"game_id": id})).unwrap();
    let rec: GameRecord = serde_json::from_value(rec["record"].clone()).unwrap();
    let spec = gm_core::builtin::builtin_spec(rec.game.as_deref().unwrap()).unwrap();
    let v = Variant {
        preset: preset.map(String::from),
        ..Default::default()
    };
    let game = Game::from_json(spec, &v).unwrap();
    replay(&game, &rec).expect("record replays with gm-core");
    rec
}

#[test]
fn handshake_and_tools_list() {
    let mut c = Client::start();
    let init = c.initialize();
    assert_eq!(init["result"]["serverInfo"]["name"], "gm-mcp");
    assert!(init["result"]["capabilities"]["tools"].is_object());
    let list = c.request("tools/list", json!({}));
    let tools = list["result"]["tools"].as_array().unwrap();
    let mut names: Vec<_> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
    names.sort();
    let mut shared = gm_mcp::engine::TOOL_NAMES;
    shared.sort();
    assert_eq!(names, shared, "`gm tool` offers the same commands");
    assert_eq!(
        names,
        [
            "analyze_variant",
            "explain_rules",
            "get_record",
            "get_state",
            "legal_moves",
            "list_games",
            "load_variant",
            "new_game",
            "play",
            "suggest_move"
        ]
    );
    for t in tools {
        assert!(t["description"].as_str().unwrap().len() > 20);
        assert_eq!(t["inputSchema"]["type"], "object");
    }
}

#[test]
fn fake_agent_plays_tictactoe_and_ludo_over_stdio() {
    let mut c = Client::start();
    c.initialize();
    let games = c.call("list_games", json!({})).unwrap();
    assert_eq!(games["games"].as_array().unwrap().len(), 15);

    // Tic-tac-toe with bot suggestions.
    let v = c
        .call(
            "new_game",
            json!({"game":"mnk","preset":"tictactoe","players":2,"seed":1}),
        )
        .unwrap();
    assert_eq!(v["legal_moves"].as_array().unwrap().len(), 9);
    let end = agent_plays(&mut c, v, true);
    let rec = check_record(&mut c, end["game_id"].as_str().unwrap(), Some("tictactoe"));
    assert_eq!(rec.result.returns.len(), 2);

    // Ludo, 2 players, first legal move each time.
    let v = c
        .call("new_game", json!({"game":"ludo","players":2,"seed":9}))
        .unwrap();
    let end = agent_plays(&mut c, v, false);
    assert!(end["winner"].is_number());
    let rec = check_record(&mut c, end["game_id"].as_str().unwrap(), None);
    assert!(rec.moves.iter().any(|m| m.action.as_str() == "chance"));

    // Errors are tool errors, not protocol errors.
    let err = c
        .call(
            "play",
            json!({"game_id": end["game_id"], "move": {"action": "roll"}}),
        )
        .unwrap_err();
    assert!(err.contains("game is over"), "{err}");
}

#[test]
fn load_variant_then_play_and_explain_over_stdio() {
    let mut c = Client::start();
    c.initialize();
    let diff: Value =
        serde_json::from_str(include_str!("../../../games/mnk/variants/mnk-misere.json")).unwrap();
    let v = c
        .call("load_variant", json!({"diff": diff, "preset": "tictactoe"}))
        .unwrap();
    assert_eq!(v["spec_id"], "mnk-misere");
    let rules = c
        .call(
            "explain_rules",
            json!({"variant_id": v["variant_id"], "topic": "end"}),
        )
        .unwrap();
    assert!(
        rules["clauses"][0]["text"]
            .as_str()
            .unwrap()
            .contains("người đang đi thắng"),
        "{rules}"
    );
    let game = c
        .call("new_game", json!({"variant_id": v["variant_id"]}))
        .unwrap();
    let end = agent_plays(&mut c, game, false);
    assert_eq!(end["terminal"], json!(true));
}

#[test]
fn analyze_variant_over_stdio() {
    let mut c = Client::start();
    c.initialize();
    let args = json!({"game":"mnk","preset":"tictactoe","games":30,"skill_games":4,"seed":2});
    let a = c.call("analyze_variant", args.clone()).unwrap();
    assert_eq!(a["valid"], json!(true), "{a}");
    assert_eq!(a["report"]["first_player_advantage"]["games"], 30);
    assert_eq!(c.call("analyze_variant", args).unwrap(), a);
    let err = c
        .call("analyze_variant", json!({"game":"mnk","games":1000000}))
        .unwrap_err();
    assert!(err.contains("`games` must be between"), "{err}");
}
