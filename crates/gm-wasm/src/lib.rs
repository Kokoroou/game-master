//! Binding wasm-bindgen mỏng quanh `gm-core`: không có logic luật riêng.
//!
//! Mọi dữ liệu trao đổi là chuỗi JSON theo hợp đồng của ADR 0002 (Move, State, GameRecord).
//! Lõi (`api`) là Rust thuần, kiểm thử được trên máy native; lớp `wasm_bindgen` chỉ đổi lỗi
//! sang `JsError` và `seed` sang `u64`.
//!
//! Bot (`gm-bot`): `botMove`, `botSearch`, `botSeed`.

pub mod api;
pub mod check;

use wasm_bindgen::prelude::*;

fn js<T>(r: Result<T, api::ApiError>) -> Result<T, JsError> {
    r.map_err(|e| JsError::new(&e.to_string()))
}

/// Đọc seed u64 từ BigInt hoặc số nguyên an toàn của JS (<= 2^53-1) hoặc chuỗi số thập phân.
fn seed_from_js(v: &JsValue) -> Result<u64, JsError> {
    let text = if let Some(n) = v.as_f64() {
        if !(n.is_finite() && n >= 0.0 && n.fract() == 0.0 && n <= 9_007_199_254_740_991.0) {
            return Err(JsError::new(
                "seed must be a non-negative safe integer; pass a BigInt or decimal string for larger values",
            ));
        }
        format!("{}", n as u64)
    } else if let Some(s) = v.as_string() {
        s
    } else if let Some(b) = v.dyn_ref::<js_sys::BigInt>() {
        String::from(
            b.to_string(10)
                .map_err(|_| JsError::new("bad BigInt seed"))?,
        )
    } else {
        return Err(JsError::new(
            "seed must be a BigInt, number or decimal string",
        ));
    };
    text.trim()
        .parse::<u64>()
        .map_err(|_| JsError::new("seed does not fit in u64"))
}

/// Một game đã nạp (spec + biến thể). State luôn là chuỗi JSON do engine sinh ra.
#[wasm_bindgen]
pub struct WasmGame {
    inner: api::GameHandle,
}

#[wasm_bindgen]
impl WasmGame {
    /// `variantJson`: `{"preset":"tictactoe","params":{"k":3}}`; chuỗi rỗng hoặc `{}` = mặc định.
    #[wasm_bindgen(js_name = fromSpec)]
    pub fn from_spec(spec_json: &str, variant_json: &str) -> Result<WasmGame, JsError> {
        Ok(WasmGame {
            inner: js(api::GameHandle::from_spec(spec_json, variant_json))?,
        })
    }

    #[wasm_bindgen(js_name = specHash)]
    pub fn spec_hash(&self) -> String {
        self.inner.spec_hash()
    }

    /// `seed`: BigInt (khuyến nghị), số nguyên an toàn hoặc chuỗi thập phân. Trả State JSON.
    #[wasm_bindgen(js_name = newGame)]
    pub fn new_game(&self, seed: JsValue, players: u8) -> Result<String, JsError> {
        let seed = seed_from_js(&seed)?;
        js(self.inner.new_game(seed, players))
    }

    /// Mảng JSON các Move (tại nút may rủi: các kết quả may rủi; ván xong: `[]`).
    #[wasm_bindgen(js_name = legalMoves)]
    pub fn legal_moves(&self, state_json: &str) -> Result<String, JsError> {
        js(self.inner.legal_moves(state_json))
    }

    /// Mảng JSON các State trung gian của một nước đi, để vẽ hoạt ảnh.
    pub fn trace(&self, state_json: &str, move_json: &str) -> Result<String, JsError> {
        js(self.inner.trace(state_json, move_json))
    }

    /// Mảng JSON `[{"code","move"}]`: nước hợp lệ kèm mã nước GMN1 (ADR 0005), cùng thứ tự với `legalMoves`.
    #[wasm_bindgen(js_name = codedMoves)]
    pub fn coded_moves(&self, state_json: &str) -> Result<String, JsError> {
        js(self.inner.coded_moves(state_json))
    }

    /// Nước → mã. Trả `{"ok":true,"coded":{"code","move"}}` hoặc `{"ok":false,"code":"illegal_move","message"}`.
    #[wasm_bindgen(js_name = moveCode)]
    pub fn move_code(&self, state_json: &str, move_json: &str) -> Result<String, JsError> {
        js(self.inner.move_code(state_json, move_json))
    }

    /// Mã → nước. Trả `{"ok":true,"coded":{"code","move"}}` hoặc `{"ok":false,"code":"bad_token","message"}`.
    #[wasm_bindgen(js_name = moveFromCode)]
    pub fn move_from_code(&self, state_json: &str, code: &str) -> Result<String, JsError> {
        js(self.inner.move_from_code(state_json, code))
    }

    /// Trả State JSON mới; ném lỗi JS nếu nước đi hoặc state không hợp lệ.
    pub fn apply(&self, state_json: &str, move_json: &str) -> Result<String, JsError> {
        js(self.inner.apply(state_json, move_json))
    }

    #[wasm_bindgen(js_name = isTerminal)]
    pub fn is_terminal(&self, state_json: &str) -> Result<bool, JsError> {
        js(self.inner.is_terminal(state_json))
    }

    /// Mảng JSON điểm số nguyên từng chỗ ngồi (toàn 0 khi chưa kết thúc).
    pub fn returns(&self, state_json: &str) -> Result<String, JsError> {
        js(self.inner.returns(state_json))
    }

    #[wasm_bindgen(js_name = isChanceNode)]
    pub fn is_chance_node(&self, state_json: &str) -> Result<bool, JsError> {
        js(self.inner.is_chance_node(state_json))
    }

    /// Move may rủi do seed quyết định (JSON), hoặc `undefined` nếu không ở nút may rủi.
    #[wasm_bindgen(js_name = sampleChance)]
    pub fn sample_chance(&self, state_json: &str) -> Result<Option<String>, JsError> {
        js(self.inner.sample_chance(state_json))
    }

    /// Nước của bot (Move JSON) cho người đang đi. `bot`: `random|easy|medium|hard|theory|greedy|alphabeta:N|expectiminimax:N|retro:N|mcts:N[:C]|guided:N[:C]`
    /// hoặc JSON BotSpec. Tất định theo (bot, seed, state). Ở nút may rủi trả kết quả theo seed ván.
    #[wasm_bindgen(js_name = botMove)]
    pub fn bot_move(&self, state_json: &str, bot: &str, seed: JsValue) -> Result<String, JsError> {
        let seed = seed_from_js(&seed)?;
        js(self.inner.bot_move(state_json, bot, seed))
    }

    /// Như `botMove` nhưng trả JSON `{"move","player","iterations","moves":[{"move","visits","value"}]}`.
    #[wasm_bindgen(js_name = botSearch)]
    pub fn bot_search(
        &self,
        state_json: &str,
        bot: &str,
        seed: JsValue,
    ) -> Result<String, JsError> {
        let seed = seed_from_js(&seed)?;
        js(self.inner.bot_search(state_json, bot, seed))
    }
}

/// Seed của bot ở ghế `seat` (chuỗi thập phân u64), giống mô phỏng hàng loạt của `gm-bot`.
#[wasm_bindgen(js_name = botSeed)]
pub fn bot_seed(game_seed: JsValue, seat: u8) -> Result<String, JsError> {
    Ok(api::bot_seed(seed_from_js(&game_seed)?, seat).to_string())
}

/// Phát lại một ván. Trả `{"ok":true,"spec_hash":"..","result":{..}}` hoặc
/// `{"ok":false,"code":"..","message":".."}`; chỉ ném lỗi JS khi spec/biến thể không nạp được.
#[wasm_bindgen]
pub fn replay(spec_json: &str, variant_json: &str, record_json: &str) -> Result<String, JsError> {
    js(api::replay(spec_json, variant_json, record_json))
}

/// Áp diff của biến thể cấu trúc (`games/<gốc>/variants/<id>.json`, ADR 0006) lên spec gốc, trả JSON spec
/// đầy đủ để nạp bằng `WasmGame.fromSpec`. Ném lỗi JS nếu JSON hỏng, sai spec gốc hoặc kết quả không hợp lệ.
#[wasm_bindgen(js_name = applyDiff)]
pub fn apply_diff(base_spec_json: &str, diff_json: &str) -> Result<String, JsError> {
    js(api::apply_diff(base_spec_json, diff_json))
}

/// Mã băm của spec như đã viết (giá trị `base_hash` của diff ghim); khác `WasmGame.specHash()` (đã giải biến thể).
#[wasm_bindgen(js_name = specHash)]
pub fn spec_hash(spec_json: &str) -> Result<String, JsError> {
    js(api::spec_hash(spec_json))
}

/// Ghi GameRecord thành ký hiệu GMN1 (ADR 0005). Trả `{"ok":true,"text"}` hoặc `{"ok":false,"code","message"}`.
#[wasm_bindgen(js_name = notationEncode)]
pub fn notation_encode(
    spec_json: &str,
    variant_json: &str,
    record_json: &str,
    options_json: &str,
) -> Result<String, JsError> {
    js(api::notation_encode(
        spec_json,
        variant_json,
        record_json,
        options_json,
    ))
}

/// Ghi các nước đã đi thành GMN1, kể cả khi ván chưa kết thúc. `movesJson`: mảng Move từ đầu ván (gồm nước bắt buộc
/// và kết quả may rủi). Trả như `notationEncode`.
#[wasm_bindgen(js_name = notationEncodeMoves)]
pub fn notation_encode_moves(
    spec_json: &str,
    variant_json: &str,
    seed: JsValue,
    players: u8,
    moves_json: &str,
    options_json: &str,
) -> Result<String, JsError> {
    js(api::notation_encode_moves(
        spec_json,
        variant_json,
        seed_from_js(&seed)?,
        players,
        moves_json,
        options_json,
    ))
}

/// Header của ký hiệu GMN1: `{"ok":true,"header":{game,preset,params,hash,players,seed,..}}`.
#[wasm_bindgen(js_name = notationHeader)]
pub fn notation_header(text: &str) -> String {
    api::notation_header(text)
}

/// Đọc và kiểm ký hiệu GMN1 bằng engine; xem `api::notation_decode` cho hình JSON trả về.
#[wasm_bindgen(js_name = notationDecode)]
pub fn notation_decode(spec_json: &str, text: &str) -> Result<String, JsError> {
    js(api::notation_decode(spec_json, text))
}

/// Kiểm một spec không tin cậy, trả JSON `{"ok","errors","warnings","info"}` (xem `check::check_spec`).
#[wasm_bindgen(js_name = checkSpec)]
pub fn check_spec(spec_json: &str, max_step_cost: f64) -> String {
    // `as` từ f64 bão hoà: số âm và NaN thành 0 (trần mặc định).
    check::check_spec(spec_json, max_step_cost as u64)
}
