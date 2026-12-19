# gm-bot

Bot cho mọi game sinh từ Rule Spec (chỉ dùng API public của `gm-core`), mô phỏng hàng loạt, Elo và báo cáo cân bằng
v0. Quyết định thiết kế: [ADR 0003](../../docs/adr/0003-mcts-multiplayer.md).

## Interface (ổn định cho WASM, MCP, web)

```rust
pub trait Bot: Send {
    /// state chưa kết thúc (panic nếu đã kết thúc). Ở nút may rủi trả state.sample_chance().
    fn choose(&mut self, state: &State) -> Move;
}

pub struct RandomBot { pub seed: u64 }                 // bậc 0
impl RandomBot { pub fn new(seed: u64) -> RandomBot }

pub struct MctsConfig {                                // bậc 2
    pub iterations: u32,          // số mô phỏng mỗi nước
    pub exploration: f64,         // c của UCT, mặc định 1.0
    pub seed: u64,
    pub max_rollout_moves: u32,   // mặc định 2000; quá thì tính hoà
}
impl MctsConfig { pub fn new(iterations: u32, seed: u64) -> MctsConfig }
pub struct MctsBot { pub config: MctsConfig }
impl MctsBot {
    pub fn new(config: MctsConfig) -> MctsBot;
    pub fn search(&self, state: &State) -> SearchResult;            // tất định
    pub fn search_timed(&self, state: &State, budget: Duration) -> SearchResult; // chỉ native, KHÔNG tất định
}
pub struct SearchResult { pub best: Move /* JSON: "move" */, pub player: u8, pub iterations: u32, pub moves: Vec<MoveStat> }
pub struct MoveStat { pub mv: Move /* JSON: "move" */, pub visits: u32, pub value: f64 /* [0,1] cho người đi */ }

pub enum Level { Random, Easy, Medium, Hard }          // serde: "random" | "easy" | "medium" | "hard"
impl Level {
    pub fn iterations(self) -> u32;                    // 0, 100, 1000, 5000
    pub fn spec(self) -> BotSpec;
    pub fn bot(self, seed: u64) -> Box<dyn Bot>;
    pub fn parse(s: &str) -> Option<Level>;
}

pub enum BotSpec { Random, Mcts { iterations: u32, exploration: f64 } } // serde tag "kind"
impl BotSpec {
    pub fn build(&self, seed: u64) -> Box<dyn Bot>;
    pub fn parse(s: &str) -> Result<BotSpec, String>; // random|easy|medium|hard|mcts:N[:C]
    pub fn label(&self) -> String;
}
```

`choose` là hàm thuần của (cấu hình, trạng thái): RNG được suy lại mỗi lần gọi từ seed, số nước đã đi và ghế đang đi.
Gọi lại trên cùng trạng thái (kể cả trạng thái khôi phục từ JSON) luôn ra cùng nước.

| Level | Bot | Mô phỏng/nước | Tic-tac-toe | Caro 15×15 (native, 1 lõi) |
| --- | --- | --- | --- | --- |
| `random` | `RandomBot` | 0 | tức thì | tức thì |
| `easy` | `MctsBot` | 100 | ~0,1 ms/nước | ~20 ms/nước (yếu: ít mô phỏng hơn số ô) |
| `medium` | `MctsBot` | 1.000 | ~1 ms/nước | ~0,3 s/nước |
| `hard` | `MctsBot` | 5.000 | ~4 ms/nước | ~1,7 s/nước |

## Mô phỏng và báo cáo

```rust
pub fn play_game(game: &Game, seed: u64, bots: &mut [Box<dyn Bot>], max_decisions: u32) -> Result<PlayedGame, RuleError>;
pub struct SeriesConfig { pub lineup: Vec<BotSpec>, pub games: u64, pub seed: u64, pub rotate_seats: bool, pub max_decisions: u32 }
pub fn run_series(game: &Game, cfg: &SeriesConfig) -> Result<Vec<GameSummary>, RuleError>; // song song, không phụ thuộc số luồng
pub fn sim::run_one(game: &Game, cfg: &SeriesConfig, index: u64) -> Result<GameSummary, RuleError>;

pub struct ReportConfig { pub players: u8, pub games: u64, pub skill_games: u64, pub seed: u64,
                          pub max_decisions: u32, pub baseline: BotSpec, pub skill_bot: BotSpec }
impl ReportConfig { pub fn new(players: u8, games: u64, seed: u64) -> ReportConfig }
pub fn balance_report(game: &Game, cfg: &ReportConfig) -> Result<BalanceReport, RuleError>;
impl BalanceReport { pub fn to_json_pretty(&self) -> String; pub fn to_markdown(&self) -> String }
```

`stats`: `wilson`, `Proportion` (tỉ lệ + Wilson 95%), `elo_estimate` (Elo từ điểm số, khoảng tin cậy là Wilson của
điểm số đổi sang Elo), `length_summary` (trung bình, trung vị, p95 nearest-rank).

Báo cáo v0 gồm: lợi thế theo ghế (bot ngẫu nhiên tự đấu, tỉ lệ thắng từng ghế + hoà, khoảng 95%), độ dài ván (số nước
của người chơi), kỹ năng so với may rủi (bot kỹ năng đấu N−1 bot ngẫu nhiên, luân phiên ghế, so với phần công bằng
1/N; Elo khi 2 người), tính kết thúc (tỉ lệ ván chạm giới hạn nước).

CLI:

```
gm report --game mnk --preset tictactoe --games 2000 --seed 1 [--skill-bot easy] [--skill-games 200] [--format md|json|both] [--out bao-cao]
gm sim --game mnk --preset tictactoe --bots hard,random --games 200 --seed 1 [--no-rotate] [--json]
gm play --preset tictactoe --bot medium
```

Số luồng: biến môi trường `RAYON_NUM_THREADS` (kết quả không đổi).

## Tất định và wasm32

- `cargo build --target wasm32-unknown-unknown -p gm-bot` build được; rayon chỉ là phụ thuộc native (feature
  `parallel`, mặc định bật), trên wasm32 mô phỏng chạy tuần tự.
- Không dùng `ln`/`exp`/`powf` của libm trong đường quyết định: `detmath::ln` chỉ dùng `+ - * /`.
- CI chạy `examples/determinism.rs` native và trên `wasm32-wasip1` qua Node WASI rồi `diff` đầu ra:

```
cargo run --release -p gm-bot --example determinism > native.txt
cargo build --release -p gm-bot --example determinism --target wasm32-wasip1
node --no-warnings crates/gm-bot/scripts/run-wasi.mjs target/wasm32-wasip1/release/examples/determinism.wasm > wasm.txt
diff native.txt wasm.txt
```

## Test

`cargo test -p gm-bot` (nhanh, chạy trong CI); `cargo test --release -p gm-bot -- --ignored` cho test nặng.
Game đồ chơi có may rủi, 2–4 người: `tests/fixtures/gamble_race.json`.
