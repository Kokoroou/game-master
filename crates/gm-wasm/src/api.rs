//! Lõi Rust thuần (không phụ thuộc wasm-bindgen) của binding.

use gm_bot::{BotSpec, MctsBot, MctsConfig, RandomBot, SearchResult};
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

    /// Nước của bot cho người đang đi (Move JSON). Ở nút may rủi trả kết quả do seed của ván quyết định.
    pub fn bot_move(&self, state_json: &str, bot: &str, seed: u64) -> Result<String, ApiError> {
        let state = self.playable(state_json)?;
        let spec = parse_bot(bot)?;
        Ok(spec.build(seed).choose(&state).to_json())
    }

    /// Như [`Self::bot_move`] nhưng trả cả thống kê tìm kiếm:
    /// `{"move", "player", "iterations", "moves": [{"move", "visits", "value"}]}`.
    /// Bot ngẫu nhiên và nút may rủi có `iterations = 0`, `moves = []`.
    pub fn bot_search(&self, state_json: &str, bot: &str, seed: u64) -> Result<String, ApiError> {
        let state = self.playable(state_json)?;
        let spec = parse_bot(bot)?;
        let result = match spec {
            BotSpec::Mcts {
                iterations,
                exploration,
            } if !state.is_chance_node() => MctsBot::new(MctsConfig {
                exploration,
                ..MctsConfig::new(iterations, seed)
            })
            .search(&state),
            _ => {
                let best = if state.is_chance_node() {
                    state.sample_chance().expect("chance node has an outcome")
                } else {
                    gm_bot::Bot::choose(&mut RandomBot::new(seed), &state)
                };
                SearchResult {
                    best,
                    player: state.current_player().unwrap_or(0),
                    iterations: 0,
                    moves: vec![],
                }
            }
        };
        serde_json::to_string(&result).map_err(err("search result"))
    }

    fn playable(&self, state_json: &str) -> Result<State, ApiError> {
        let state = self.state(state_json)?;
        if state.is_terminal() {
            return Err(ApiError("bot: game is over".into()));
        }
        Ok(state)
    }
}

/// Mô tả bot: `random|easy|medium|hard|mcts:N[:C]` hoặc JSON `{"kind":"mcts","iterations":N,"exploration":C}`.
pub fn parse_bot(text: &str) -> Result<BotSpec, ApiError> {
    let t = text.trim();
    if t.starts_with('{') {
        return serde_json::from_str(t).map_err(err("bad bot JSON"));
    }
    BotSpec::parse(t).map_err(ApiError)
}

/// Seed riêng cho bot ở ghế `seat` của ván có seed `game_seed`, giống `gm-bot::sim`
/// (`derive(game_seed, 1000 + seat)`), để ván trên web khớp mô phỏng hàng loạt.
pub fn bot_seed(game_seed: u64, seat: u8) -> u64 {
    gm_bot::rng::derive(game_seed, 1000 + u64::from(seat))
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

// ---------------------------------------------------------------------------------------------
// Biến thể cấu trúc (ADR 0006)
// ---------------------------------------------------------------------------------------------

/// Áp diff lên spec gốc bằng `gm_core::diff::apply_diff` (kiểm `base`, `base_hash`, schema, biên dịch mọi
/// preset) và trả JSON của spec kết quả, nạp được bằng [`GameHandle::from_spec`].
pub fn apply_diff(base_spec_json: &str, diff_json: &str) -> Result<String, ApiError> {
    let base = parse_spec(base_spec_json)?;
    let diff = gm_core::diff::SpecDiff::from_json(diff_json).map_err(err("bad diff"))?;
    let spec = gm_core::diff::apply_diff(&base, &diff).map_err(err("apply_diff"))?;
    serde_json::to_string(&spec).map_err(err("spec"))
}

/// Mã băm của spec *như đã viết* (chưa giải tham số), tức giá trị mà `base_hash` của diff ghim.
/// Khác [`GameHandle::spec_hash`] (mã băm sau khi giải biến thể, dùng trong GameRecord).
pub fn spec_hash(spec_json: &str) -> Result<String, ApiError> {
    Ok(gm_core::variant::spec_hash(&parse_spec(spec_json)?))
}

// ---------------------------------------------------------------------------------------------
// Ký hiệu ghi ván GMN1 (ADR 0005)
// ---------------------------------------------------------------------------------------------

fn parse_spec(spec_json: &str) -> Result<gm_core::RuleSpec, ApiError> {
    serde_json::from_str(spec_json).map_err(err("bad spec"))
}

fn notation_failure(e: &gm_core::notation::NotationError) -> serde_json::Value {
    json!({"ok": false, "code": e.code(), "message": e.to_string()})
}

/// Ghi `record_json` (GameRecord) thành ký hiệu GMN1. `options_json`: `{"chance":"auto|explicit|seed",
/// "pretty":bool,"names":{"0":".."},"tags":{"D":".."}}` (rỗng = mặc định). Trả
/// `{"ok":true,"text":".."}` hoặc `{"ok":false,"code","message"}`; ném lỗi chỉ khi spec/biến thể/JSON hỏng.
pub fn notation_encode(
    spec_json: &str,
    variant_json: &str,
    record_json: &str,
    options_json: &str,
) -> Result<String, ApiError> {
    let spec = parse_spec(spec_json)?;
    let variant = parse_variant(variant_json)?;
    let record: GameRecord = serde_json::from_str(record_json).map_err(err("bad record JSON"))?;
    let opts: gm_core::notation::EncodeOptions = if options_json.trim().is_empty() {
        Default::default()
    } else {
        serde_json::from_str(options_json).map_err(err("bad options JSON"))?
    };
    Ok(
        match gm_core::notation::encode_with_variant(&spec, &variant, &record, &opts) {
            Ok(text) => json!({"ok": true, "text": text}),
            Err(e) => notation_failure(&e),
        }
        .to_string(),
    )
}

/// Đọc dòng đầu của ký hiệu (để chọn spec). Trả `{"ok":true,"header":{..}}` hoặc lỗi dạng `ok:false`.
pub fn notation_header(text: &str) -> String {
    match gm_core::notation::Header::parse(text) {
        Ok(h) => json!({"ok": true, "header": h}),
        Err(e) => notation_failure(&e),
    }
    .to_string()
}

/// Đọc ký hiệu bằng spec của game ghi trong header, phát lại toàn bộ bằng engine. Trả
/// `{"ok":true,"header","variant":{"preset","params"},"spec_hash","moves":[Move],"finished",
/// "record":GameRecord|null}` hoặc `{"ok":false,"code","message"}`; ném lỗi chỉ khi spec hỏng.
pub fn notation_decode(spec_json: &str, text: &str) -> Result<String, ApiError> {
    let spec = parse_spec(spec_json)?;
    Ok(match gm_core::notation::decode(&spec, text) {
        Ok(d) => {
            let moves: Vec<serde_json::Value> = d
                .moves
                .iter()
                .map(|m| serde_json::from_str(&m.to_json()).expect("Move::to_json is valid JSON"))
                .collect();
            json!({
                "ok": true,
                "header": d.header,
                "variant": d.header.variant(),
                "spec_hash": d.game.spec_hash(),
                "moves": moves,
                "finished": d.state.is_terminal(),
                "record": d.record(),
            })
        }
        Err(e) => notation_failure(&e),
    }
    .to_string())
}
