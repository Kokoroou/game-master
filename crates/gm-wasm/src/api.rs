//! Lõi Rust thuần (không phụ thuộc wasm-bindgen) của binding.

use gm_core::{Game, GameRecord, Move, ReplayError, State, Variant};
use serde_json::json;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApiError(pub String);

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

fn err<E: std::fmt::Display>(ctx: &str) -> impl FnOnce(E) -> ApiError + '_ {
    move |e| ApiError(format!("{ctx}: {e}"))
}

fn parse_variant(json: &str) -> Result<Variant, ApiError> {
    if json.trim().is_empty() {
        return Ok(Variant::default());
    }
    serde_json::from_str(json).map_err(err("bad variant JSON"))
}

pub struct GameHandle {
    game: Game,
}

impl GameHandle {
    pub fn from_spec(spec_json: &str, variant_json: &str) -> Result<GameHandle, ApiError> {
        let variant = parse_variant(variant_json)?;
        let game = Game::from_json(spec_json, &variant).map_err(err("bad spec"))?;
        Ok(GameHandle { game })
    }

    pub fn spec_hash(&self) -> String {
        self.game.spec_hash().to_string()
    }

    fn state(&self, json: &str) -> Result<State, ApiError> {
        State::from_json(&self.game, json).map_err(err("bad state"))
    }

    pub fn new_game(&self, seed: u64, players: u8) -> Result<String, ApiError> {
        let s = gm_core::new_game(&self.game, seed, players).map_err(err("new_game"))?;
        Ok(s.to_json())
    }

    pub fn legal_moves(&self, state_json: &str) -> Result<String, ApiError> {
        let moves = self.state(state_json)?.legal_moves();
        let list: Vec<serde_json::Value> = moves
            .iter()
            .map(|m| serde_json::from_str(&m.to_json()).expect("Move::to_json is valid JSON"))
            .collect();
        Ok(serde_json::Value::Array(list).to_string())
    }

    pub fn apply(&self, state_json: &str, move_json: &str) -> Result<String, ApiError> {
        let state = self.state(state_json)?;
        let mv: Move = serde_json::from_str(move_json).map_err(err("bad move JSON"))?;
        let next = state.apply(&mv).map_err(err("apply"))?;
        Ok(next.to_json())
    }

    pub fn is_terminal(&self, state_json: &str) -> Result<bool, ApiError> {
        Ok(self.state(state_json)?.is_terminal())
    }

    pub fn returns(&self, state_json: &str) -> Result<String, ApiError> {
        serde_json::to_string(&self.state(state_json)?.returns()).map_err(err("returns"))
    }

    pub fn is_chance_node(&self, state_json: &str) -> Result<bool, ApiError> {
        Ok(self.state(state_json)?.is_chance_node())
    }

    pub fn sample_chance(&self, state_json: &str) -> Result<Option<String>, ApiError> {
        Ok(self.state(state_json)?.sample_chance().map(|m| m.to_json()))
    }
}

/// Mã lỗi ổn định cho kết quả kiểm chứng thất bại.
fn replay_code(e: &ReplayError) -> &'static str {
    match e {
        ReplayError::SpecHash { .. } => "spec_hash_mismatch",
        ReplayError::Move { .. } => "illegal_move",
        ReplayError::NotTerminal(_) => "not_terminal",
        ReplayError::Setup(_) => "setup_failed",
        ReplayError::Result { .. } => "result_mismatch",
    }
}

pub fn replay(spec_json: &str, variant_json: &str, record_json: &str) -> Result<String, ApiError> {
    let handle = GameHandle::from_spec(spec_json, variant_json)?;
    let record: GameRecord = match serde_json::from_str(record_json) {
        Ok(r) => r,
        Err(e) => {
            return Ok(
                json!({"ok": false, "code": "bad_record", "message": e.to_string()}).to_string(),
            );
        }
    };
    Ok(match gm_core::replay(&handle.game, &record) {
        Ok(state) => json!({
            "ok": true,
            "spec_hash": handle.game.spec_hash(),
            "result": gm_core::GameResult::of(&state),
        }),
        Err(e) => json!({"ok": false, "code": replay_code(&e), "message": e.to_string()}),
    }
    .to_string())
}
