//! Lõi Rust thuần (không phụ thuộc wasm-bindgen) của binding.

use gm_bot::BotSpec;
use gm_core::notation::{self, CodedMove, EncodeOptions, NotationError};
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

    /// Mảng State: các thế trung gian của một nước đi (mỗi hạt rải, mỗi ô đổi), chỉ để vẽ hoạt ảnh.
    /// Thế sau nước đi lấy bằng [`Self::apply`].
    pub fn trace(&self, state_json: &str, move_json: &str) -> Result<String, ApiError> {
        let state = self.state(state_json)?;
        let mv: Move = serde_json::from_str(move_json).map_err(err("bad move JSON"))?;
        let (_, frames) = state.apply_traced(&mv).map_err(err("apply"))?;
        let frames: Vec<String> = frames.iter().map(State::to_json).collect();
        Ok(format!("[{}]", frames.join(",")))
    }

    /// Mảng `[{"code","move"}]` các nước hợp lệ kèm mã nước GMN1, cùng thứ tự với [`Self::legal_moves`].
    pub fn coded_moves(&self, state_json: &str) -> Result<String, ApiError> {
        let list = notation::coded_moves(&self.state(state_json)?).map_err(err("coded_moves"))?;
        serde_json::to_string(&list).map_err(err("coded_moves"))
    }

    /// Mã nước GMN1 của một nước tại `state`. Trả `{"ok":true,"coded":{"code","move"}}`, hoặc
    /// `{"ok":false,"code":"illegal_move","message"}`; ném lỗi chỉ khi JSON hỏng.
    pub fn move_code(&self, state_json: &str, move_json: &str) -> Result<String, ApiError> {
        let state = self.state(state_json)?;
        let mv: Move = serde_json::from_str(move_json).map_err(err("bad move JSON"))?;
        Ok(coded(
            notation::move_code(&state, &mv).map(|code| CodedMove { code, mv }),
        ))
    }

    /// Nước mà `code` chỉ tới tại `state`. Nhận cả dạng dài (`Ea`, `[enter]a`); `code` trong kết quả luôn là dạng
    /// ngắn nhất. Trả như [`Self::move_code`], lỗi là `bad_token`.
    pub fn move_from_code(&self, state_json: &str, code: &str) -> Result<String, ApiError> {
        let state = self.state(state_json)?;
        Ok(coded(notation::move_from_code(&state, code).and_then(
            |mv| {
                let code = notation::move_code(&state, &mv)?;
                Ok(CodedMove { code, mv })
            },
        )))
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
        let spec = parse_bot(bot, &self.game)?;
        Ok(spec.build(seed).choose(&state).to_json())
    }

    /// Như [`Self::bot_move`] nhưng trả cả thống kê tìm kiếm:
    /// `{"move", "player", "iterations", "moves": [{"move", "visits", "value"}]}`.
    /// Bot ngẫu nhiên và nút may rủi có `iterations = 0`, `moves = []`.
    pub fn bot_search(&self, state_json: &str, bot: &str, seed: u64) -> Result<String, ApiError> {
        let state = self.playable(state_json)?;
        let result = parse_bot(bot, &self.game)?.search(seed, &state);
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

/// Mô tả bot: `random|easy|medium|hard|theory|greedy|alphabeta:N|expectiminimax:N|retro:N|mcts:N[:C]|guided:N[:C]` hoặc JSON
/// `{"kind":"mcts","iterations":N,"exploration":C}`. Tên mức chọn bot hợp với `game`: có hàm đánh giá
/// (`games/<id>/bot.json`) thì dùng tìm kiếm có hàm đánh giá, không thì MCTS thuần. Mức Khó của game có
/// `games/<id>/theory.json` là bot lý thuyết (`theory`).
pub fn parse_bot(text: &str, game: &Game) -> Result<BotSpec, ApiError> {
    let t = text.trim();
    if t.starts_with('{') {
        return serde_json::from_str(t).map_err(err("bad bot JSON"));
    }
    BotSpec::parse_for(t, game).map_err(ApiError)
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

fn notation_failure(e: &NotationError) -> serde_json::Value {
    json!({"ok": false, "code": e.code(), "message": e.to_string()})
}

fn coded(r: Result<CodedMove, NotationError>) -> String {
    match r {
        Ok(c) => json!({"ok": true, "coded": c}),
        Err(e) => notation_failure(&e),
    }
    .to_string()
}

fn encoded(r: Result<String, NotationError>) -> String {
    match r {
        Ok(text) => json!({"ok": true, "text": text}),
        Err(e) => notation_failure(&e),
    }
    .to_string()
}

fn parse_options(json: &str) -> Result<EncodeOptions, ApiError> {
    if json.trim().is_empty() {
        return Ok(EncodeOptions::default());
    }
    serde_json::from_str(json).map_err(err("bad options JSON"))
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
    let opts = parse_options(options_json)?;
    Ok(encoded(notation::encode_with_variant(
        &spec, &variant, &record, &opts,
    )))
}

/// Ghi các nước đã đi (`moves_json`: mảng Move, gồm cả nước bắt buộc và kết quả may rủi) thành GMN1, dù ván đã xong
/// hay chưa. Ván chưa xong có trường `M<n>` để đọc lại đúng thế cờ. Tuỳ chọn và kết quả như [`notation_encode`].
pub fn notation_encode_moves(
    spec_json: &str,
    variant_json: &str,
    seed: u64,
    players: u8,
    moves_json: &str,
    options_json: &str,
) -> Result<String, ApiError> {
    let spec = parse_spec(spec_json)?;
    let variant = parse_variant(variant_json)?;
    let moves: Vec<Move> = serde_json::from_str(moves_json).map_err(err("bad moves JSON"))?;
    let opts = parse_options(options_json)?;
    Ok(encoded(notation::encode_moves(
        &spec, &variant, seed, players, &moves, &opts,
    )))
}

/// Đọc dòng đầu của ký hiệu (để chọn spec). Trả `{"ok":true,"header":{..}}` hoặc lỗi dạng `ok:false`.
pub fn notation_header(text: &str) -> String {
    match notation::Header::parse(text) {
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
    Ok(match notation::decode(&spec, text) {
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
