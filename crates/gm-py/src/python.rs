//! Lớp PyO3. Đối tượng đều bất biến nên dùng chung giữa các luồng được; việc nặng nhả GIL.

use std::collections::BTreeMap;
use std::hash::{Hash, Hasher};

use gm_bot::BotSpec;
use gm_bot::sim::play_game;
use gm_core::{Outcome, Variant};
use pyo3::create_exception;
use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;
use pyo3::types::{PyDict, PyTuple};

use crate::observation::observe;

create_exception!(gm_py, GameMasterError, PyValueError, "Lỗi chung của gm_py.");
create_exception!(
    gm_py,
    SpecError,
    GameMasterError,
    "Spec, biến thể hoặc diff không hợp lệ."
);
create_exception!(
    gm_py,
    RuleError,
    GameMasterError,
    "Nước đi, trạng thái hoặc cấu hình ván bị luật từ chối."
);
create_exception!(
    gm_py,
    ReplayError,
    GameMasterError,
    "Biên bản không phát lại được hoặc sai kết quả."
);

fn spec_err(e: impl std::fmt::Display) -> PyErr {
    SpecError::new_err(e.to_string())
}

fn rule_err(e: impl std::fmt::Display) -> PyErr {
    RuleError::new_err(e.to_string())
}

fn replay_err(e: impl std::fmt::Display) -> PyErr {
    ReplayError::new_err(e.to_string())
}

fn parse_spec(json: &str) -> PyResult<gm_core::RuleSpec> {
    serde_json::from_str(json).map_err(spec_err)
}

/// Một nước đi, hoặc một kết quả may rủi (`action == "chance"`).
#[pyclass(module = "gm_py", frozen, eq, hash, from_py_object)]
#[derive(Clone, PartialEq, Eq)]
struct Move(gm_core::Move);

impl Hash for Move {
    /// Không phụ thuộc thứ tự tham số, khớp với phép so sánh bằng.
    fn hash<H: Hasher>(&self, h: &mut H) {
        self.0.action.as_str().hash(h);
        let mut args: Vec<(&str, i64)> = self.0.args.iter().map(|(n, v)| (n.as_str(), v)).collect();
        args.sort_unstable();
        args.hash(h);
    }
}

#[pymethods]
impl Move {
    #[new]
    #[pyo3(signature = (action, args = None))]
    fn new(action: &str, args: Option<BTreeMap<String, i64>>) -> PyResult<Move> {
        let args = args.unwrap_or_default();
        let list: Vec<(&str, i64)> = args.iter().map(|(n, v)| (n.as_str(), *v)).collect();
        gm_core::Move::new(action, &list)
            .map(Move)
            .map_err(rule_err)
    }

    #[staticmethod]
    fn from_json(json: &str) -> PyResult<Move> {
        serde_json::from_str(json).map(Move).map_err(rule_err)
    }

    #[getter]
    fn action(&self) -> &'static str {
        self.0.action.as_str()
    }

    #[getter]
    fn args<'py>(&self, py: Python<'py>) -> PyResult<Bound<'py, PyDict>> {
        let d = PyDict::new(py);
        for (n, v) in self.0.args.iter() {
            d.set_item(n.as_str(), v)?;
        }
        Ok(d)
    }

    fn to_json(&self) -> String {
        self.0.to_json()
    }

    fn __repr__(&self) -> String {
        format!("Move({})", self.0)
    }

    fn __reduce__<'py>(&self, py: Python<'py>) -> PyResult<(Bound<'py, PyAny>, (String,))> {
        Ok((
            py.get_type::<Move>().getattr("from_json")?,
            (self.to_json(),),
        ))
    }
}

/// Biên bản ván đã xong: đủ để phát lại và kiểm kết quả.
#[pyclass(module = "gm_py", frozen, eq)]
#[derive(Clone, PartialEq, Eq)]
struct GameRecord(gm_core::GameRecord);

#[pymethods]
impl GameRecord {
    /// Tạo biên bản từ trạng thái cuối và toàn bộ nước (gồm kết quả may rủi). Các nước được phát lại để
    /// chắc chắn chúng dẫn tới đúng trạng thái đó.
    #[staticmethod]
    fn from_game(py: Python<'_>, final_state: &State, moves: Vec<Move>) -> PyResult<GameRecord> {
        let moves = moves.into_iter().map(|m| m.0).collect();
        let state = &final_state.0;
        let record = gm_core::GameRecord::new(state, moves)
            .ok_or_else(|| ReplayError::new_err("the game is not over"))?;
        let replayed = py
            .detach(|| gm_core::replay(state.game(), &record))
            .map_err(replay_err)?;
        if replayed != *state {
            return Err(ReplayError::new_err(
                "the moves do not lead to the final state",
            ));
        }
        Ok(GameRecord(record))
    }

    #[staticmethod]
    fn from_json(json: &str) -> PyResult<GameRecord> {
        serde_json::from_str(json)
            .map(GameRecord)
            .map_err(replay_err)
    }

    #[getter]
    fn game_id(&self) -> Option<&str> {
        self.0.game.as_deref()
    }

    #[getter]
    fn spec_hash(&self) -> &str {
        &self.0.spec_hash
    }

    #[getter]
    fn params(&self) -> BTreeMap<String, i64> {
        self.0.params.clone()
    }

    #[getter]
    fn seed(&self) -> u64 {
        self.0.seed
    }

    #[getter]
    fn players(&self) -> u8 {
        self.0.players
    }

    #[getter]
    fn moves(&self) -> Vec<Move> {
        self.0.moves.iter().copied().map(Move).collect()
    }

    #[getter]
    fn winner(&self) -> Option<u8> {
        self.0.result.winner
    }

    #[getter]
    fn returns(&self) -> Vec<i64> {
        self.0.result.returns.clone()
    }

    fn to_json(&self) -> PyResult<String> {
        serde_json::to_string(&self.0).map_err(replay_err)
    }

    fn __repr__(&self) -> String {
        format!(
            "GameRecord(game={:?}, seed={}, players={}, moves={}, returns={:?})",
            self.0.game.as_deref().unwrap_or("?"),
            self.0.seed,
            self.0.players,
            self.0.moves.len(),
            self.0.result.returns
        )
    }

    fn __reduce__<'py>(&self, py: Python<'py>) -> PyResult<(Bound<'py, PyAny>, (String,))> {
        Ok((
            py.get_type::<GameRecord>().getattr("from_json")?,
            (self.to_json()?,),
        ))
    }
}

/// Luật đã biên dịch: spec + biến thể tham số.
#[pyclass(module = "gm_py", frozen)]
#[derive(Clone)]
struct Game(gm_core::Game);

#[pymethods]
impl Game {
    #[new]
    #[pyo3(signature = (spec_json, *, preset = None, params = None))]
    fn new(
        spec_json: &str,
        preset: Option<String>,
        params: Option<BTreeMap<String, i64>>,
    ) -> PyResult<Game> {
        let variant = Variant {
            preset,
            params: params.unwrap_or_default(),
        };
        gm_core::Game::from_json(spec_json, &variant)
            .map(Game)
            .map_err(spec_err)
    }

    /// Game có sẵn trong gói (xem `builtin_games()`).
    #[staticmethod]
    #[pyo3(signature = (game_id, *, preset = None, params = None))]
    fn builtin(
        game_id: &str,
        preset: Option<String>,
        params: Option<BTreeMap<String, i64>>,
    ) -> PyResult<Game> {
        Game::new(builtin_spec(game_id)?, preset, params)
    }

    #[getter]
    fn id(&self) -> &str {
        self.0.id()
    }

    #[getter]
    fn spec_hash(&self) -> &str {
        self.0.spec_hash()
    }

    #[getter]
    fn params(&self) -> BTreeMap<String, i64> {
        self.0.params().clone()
    }

    #[getter]
    fn min_players(&self) -> u8 {
        self.0.player_range().0
    }

    #[getter]
    fn max_players(&self) -> u8 {
        self.0.player_range().1
    }

    #[getter]
    fn cell_count(&self) -> u32 {
        self.0.cell_count()
    }

    /// Spec đã giải biến thể; nạp lại bằng `Game(...)` ra cùng `spec_hash`.
    fn spec_json(&self) -> PyResult<String> {
        serde_json::to_string(self.0.spec()).map_err(spec_err)
    }

    fn new_game(&self, seed: u64, players: u8) -> PyResult<State> {
        gm_core::new_game(&self.0, seed, players)
            .map(State)
            .map_err(rule_err)
    }

    fn state_from_json(&self, json: &str) -> PyResult<State> {
        gm_core::State::from_json(&self.0, json)
            .map(State)
            .map_err(rule_err)
    }

    /// Phát lại biên bản, kiểm mã băm luật, từng nước và kết quả; trả trạng thái cuối.
    fn replay(&self, py: Python<'_>, record: &GameRecord) -> PyResult<State> {
        py.detach(|| gm_core::replay(&self.0, &record.0))
            .map(State)
            .map_err(replay_err)
    }

    /// Một ván đi ngẫu nhiên đều, giống `gm simulate`.
    fn random_playout(
        &self,
        py: Python<'_>,
        seed: u64,
        players: u8,
    ) -> PyResult<(State, Vec<Move>)> {
        let (state, moves) = py
            .detach(|| gm_core::playout::random_playout(&self.0, seed, players))
            .map_err(rule_err)?;
        Ok((State(state), moves.into_iter().map(Move).collect()))
    }

    /// Một ván giữa các bot, mỗi ghế một bot, seed bot là `bot_seed(seed, ghế)`. Dừng sau `max_decisions`
    /// quyết định của người chơi: khi đó trạng thái trả về chưa kết thúc.
    #[pyo3(signature = (bots, seed, *, max_decisions = 10_000))]
    fn play_bots(
        &self,
        py: Python<'_>,
        bots: Vec<String>,
        seed: u64,
        max_decisions: u32,
    ) -> PyResult<(State, Vec<Move>)> {
        let specs = bots
            .iter()
            .map(|b| parse_bot(b, &self.0))
            .collect::<PyResult<Vec<BotSpec>>>()?;
        let game = py
            .detach(|| {
                let mut bots: Vec<_> = (0u64..)
                    .zip(&specs)
                    .map(|(seat, b)| b.build(derive_bot_seed(seed, seat)))
                    .collect();
                play_game(&self.0, seed, &mut bots, max_decisions)
            })
            .map_err(rule_err)?;
        Ok((
            State(game.state),
            game.moves.into_iter().map(Move).collect(),
        ))
    }

    fn __repr__(&self) -> String {
        format!("Game(id={:?}, params={:?})", self.0.id(), self.0.params())
    }

    fn __reduce__<'py>(&self, py: Python<'py>) -> PyResult<(Bound<'py, PyAny>, (String,))> {
        Ok((py.get_type::<Game>().into_any(), (self.spec_json()?,)))
    }
}

type SearchStats = (Move, Vec<(Move, u32, f64)>);

/// Một thế cờ, bất biến: `apply` trả trạng thái mới.
#[pyclass(module = "gm_py", frozen, eq)]
#[derive(Clone, PartialEq, Eq)]
struct State(gm_core::State);

impl State {
    fn check_playable(&self) -> PyResult<()> {
        if self.0.is_terminal() {
            return Err(RuleError::new_err("the game is over"));
        }
        Ok(())
    }
}

#[pymethods]
impl State {
    #[getter]
    fn game(&self) -> Game {
        Game(self.0.game().clone())
    }

    #[getter]
    fn seed(&self) -> u64 {
        self.0.seed()
    }

    #[getter]
    fn players(&self) -> u8 {
        self.0.players()
    }

    /// Ghế đang đi; `None` khi hết ván.
    #[getter]
    fn current_player(&self) -> Option<u8> {
        self.0.current_player()
    }

    #[getter]
    fn move_count(&self) -> u32 {
        self.0.move_count()
    }

    /// Ghế thắng; `None` khi hoà hoặc chưa kết thúc.
    #[getter]
    fn winner(&self) -> Option<u8> {
        match self.0.outcome() {
            Some(Outcome::Winner(w)) => Some(w),
            _ => None,
        }
    }

    fn is_terminal(&self) -> bool {
        self.0.is_terminal()
    }

    fn is_chance_node(&self) -> bool {
        self.0.is_chance_node()
    }

    fn returns(&self) -> Vec<i64> {
        self.0.returns()
    }

    fn legal_moves(&self) -> Vec<Move> {
        self.0.legal_moves().into_iter().map(Move).collect()
    }

    fn apply(&self, mv: &Move) -> PyResult<State> {
        self.0.apply(&mv.0).map(State).map_err(rule_err)
    }

    /// Các kết quả may rủi kèm trọng số nguyên; rỗng nếu không ở nút may rủi.
    fn chance_outcomes(&self) -> Vec<(Move, u32)> {
        let outcomes = self.0.chance_outcomes();
        outcomes.into_iter().map(|(m, w)| (Move(m), w)).collect()
    }

    /// Kết quả may rủi do seed của ván quyết định; `None` nếu không ở nút may rủi.
    fn sample_chance(&self) -> Option<Move> {
        self.0.sample_chance().map(Move)
    }

    /// Nước của bot cho người đang đi; ở nút may rủi trả `sample_chance()`.
    fn bot_move(&self, py: Python<'_>, bot: &str, seed: u64) -> PyResult<Move> {
        self.check_playable()?;
        let spec = parse_bot(bot, self.0.game())?;
        Ok(Move(py.detach(|| spec.build(seed).choose(&self.0))))
    }

    /// Như `bot_move`, kèm `(nước, số lượt thăm, giá trị trung bình)` của các nước ở gốc cây tìm kiếm.
    fn bot_search(&self, py: Python<'_>, bot: &str, seed: u64) -> PyResult<SearchStats> {
        self.check_playable()?;
        let spec = parse_bot(bot, self.0.game())?;
        let result = py.detach(|| spec.search(seed, &self.0));
        let stats = result.moves.into_iter();
        Ok((
            Move(result.best),
            stats.map(|s| (Move(s.mv), s.visits, s.value)).collect(),
        ))
    }

    /// Vector số nguyên độ dài cố định; tên từng phần tử ở `observation_names()`.
    fn observation(&self) -> Vec<i64> {
        observe(&self.0).into_iter().map(|(_, v)| v).collect()
    }

    fn observation_names(&self) -> Vec<String> {
        observe(&self.0).into_iter().map(|(n, _)| n).collect()
    }

    fn to_json(&self) -> String {
        self.0.to_json()
    }

    fn clone(&self) -> State {
        Clone::clone(self)
    }

    fn __copy__(&self) -> State {
        Clone::clone(self)
    }

    fn __deepcopy__(&self, _memo: &Bound<'_, PyAny>) -> State {
        Clone::clone(self)
    }

    fn __repr__(&self) -> String {
        format!(
            "State(game={:?}, move_count={}, current_player={}, terminal={})",
            self.0.game().id(),
            self.0.move_count(),
            self.0
                .current_player()
                .map_or("None".to_string(), |p| p.to_string()),
            if self.0.is_terminal() {
                "True"
            } else {
                "False"
            }
        )
    }

    fn __reduce__<'py>(&self, py: Python<'py>) -> PyResult<(Bound<'py, PyAny>, (String,))> {
        let game = Bound::new(py, self.game())?;
        Ok((game.getattr("state_from_json")?, (self.to_json(),)))
    }
}

fn parse_bot(text: &str, game: &gm_core::Game) -> PyResult<BotSpec> {
    BotSpec::parse_for(text, game).map_err(GameMasterError::new_err)
}

fn derive_bot_seed(game_seed: u64, seat: u64) -> u64 {
    gm_bot::rng::derive(game_seed, 1000 + seat)
}

/// Seed của bot ở ghế `seat`, giống mô phỏng hàng loạt của `gm-bot` và gói WASM.
#[pyfunction]
fn bot_seed(game_seed: u64, seat: u8) -> u64 {
    derive_bot_seed(game_seed, u64::from(seat))
}

/// Mã các game có sẵn trong gói.
#[pyfunction]
fn builtin_games(py: Python<'_>) -> PyResult<Bound<'_, PyTuple>> {
    PyTuple::new(py, gm_core::builtin::BUILTIN.iter().map(|(id, _)| *id))
}

/// Spec JSON gốc (chưa giải biến thể) của game có sẵn.
#[pyfunction]
fn builtin_spec(game_id: &str) -> PyResult<&'static str> {
    gm_core::builtin::builtin_spec(game_id)
        .ok_or_else(|| SpecError::new_err(format!("unknown built-in game `{game_id}`")))
}

/// Áp diff của biến thể cấu trúc (ADR 0006) lên spec gốc, trả JSON của spec đầy đủ.
#[pyfunction]
fn apply_diff(base_spec_json: &str, diff_json: &str) -> PyResult<String> {
    let diff = gm_core::diff::SpecDiff::from_json(diff_json).map_err(spec_err)?;
    let spec = gm_core::diff::apply_diff(&parse_spec(base_spec_json)?, &diff).map_err(spec_err)?;
    serde_json::to_string(&spec).map_err(spec_err)
}

#[pymodule]
fn gm_py(m: &Bound<'_, PyModule>) -> PyResult<()> {
    let py = m.py();
    m.add("__version__", env!("CARGO_PKG_VERSION"))?;
    m.add_class::<Game>()?;
    m.add_class::<State>()?;
    m.add_class::<Move>()?;
    m.add_class::<GameRecord>()?;
    m.add("GameMasterError", py.get_type::<GameMasterError>())?;
    m.add("SpecError", py.get_type::<SpecError>())?;
    m.add("RuleError", py.get_type::<RuleError>())?;
    m.add("ReplayError", py.get_type::<ReplayError>())?;
    m.add_function(wrap_pyfunction!(bot_seed, m)?)?;
    m.add_function(wrap_pyfunction!(builtin_games, m)?)?;
    m.add_function(wrap_pyfunction!(builtin_spec, m)?)?;
    m.add_function(wrap_pyfunction!(apply_diff, m)?)?;
    Ok(())
}
