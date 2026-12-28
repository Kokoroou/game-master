# gm-bot

Bot cho mọi game sinh từ Rule Spec (chỉ dùng API public của `gm-core`), mô phỏng hàng loạt, Elo và báo cáo cân bằng
v0. Quyết định thiết kế: [ADR 0003](../../docs/adr/0003-mcts-multiplayer.md),
[ADR 0010](../../docs/adr/0010-bot-heuristics.md) (hàm đánh giá trong `games/<id>/bot.json`).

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

pub struct GuidedBot { pub iterations: u32, pub exploration: Option<f64>, pub seed: u64 } // có hàm đánh giá
impl GuidedBot {                                       // game không có bot.json: y hệt MctsBot
    pub fn new(iterations: u32, seed: u64) -> GuidedBot;
    pub fn search(&self, state: &State) -> SearchResult;
    pub fn search_with(&self, heuristic: &Heuristic, state: &State) -> SearchResult; // thử bot.json khác
}

pub enum Level { Random, Easy, Medium, Hard }          // serde: "random" | "easy" | "medium" | "hard"
impl Level {
    pub fn iterations(self) -> u32;                    // 0, 100, 1000, 5000
    pub fn spec(self) -> BotSpec;                      // MCTS thuần (dùng cho báo cáo)
    pub fn spec_for(self, game: &Game) -> BotSpec;     // Theory ở mức Khó nếu có theory.json; Guided nếu có bot.json; không thì MCTS thuần
    pub fn bot(self, seed: u64) -> Box<dyn Bot>;
    pub fn parse(s: &str) -> Option<Level>;
}

pub enum BotSpec {                                     // serde tag "kind"
    Random,
    Mcts { iterations: u32, exploration: f64 },
    Guided { iterations: u32, exploration: Option<f64> },
    Theory,
    Greedy,
    AlphaBeta { nodes: u32 },                          // tag "alphabeta"
    Expectiminimax { nodes: u32 },
    Retro { positions: u32 },
}
impl BotSpec {
    pub fn build(&self, seed: u64) -> Box<dyn Bot>;
    pub fn parse(s: &str) -> Result<BotSpec, String>; // random|easy|medium|hard|theory|greedy|alphabeta:N|expectiminimax:N|retro:N|mcts:N[:C]|guided:N[:C]
    pub fn parse_for(s: &str, game: &Game) -> Result<BotSpec, String>; // tên mức chọn theo game (spec_for)
    pub fn search(&self, seed: u64, state: &State) -> SearchResult;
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

## Tham lam và alpha-beta

```rust
pub struct GreedyBot { pub seed: u64 }                 // xét một nước, mọi số người chơi
pub struct AlphaBetaBot { pub nodes: u32, pub seed: u64 } // số thế được xét mỗi nước; game 2 người không may rủi
impl AlphaBetaBot { pub fn search(&self, state: &State) -> SearchResult } // game khác: như GuidedBot
```

Cả hai dùng hàm đánh giá trong `bot.json` và không đứng ở mức nào trên web. Xem
[ADR 0018](../../docs/adr/0018-bot-greedy-alphabeta.md).

## Expectiminimax và phân tích ngược

```rust
pub struct ExpectiminimaxBot { pub nodes: u32, pub seed: u64 } // game 2 người, trung bình theo xác suất; 3+ người: GuidedBot
pub struct RetroBot { pub positions: u32, pub seed: u64 }      // giải chính xác khi còn ≤ positions thế, không thì GuidedBot mức Khó
```

Không đứng ở mức nào trên web. Xem [ADR 0019](../../docs/adr/0019-bot-expectiminimax-retro.md).

## Lý thuyết: `games/<id>/theory.json`

Game đã có lời giải toán học (hiện có Nim) khai báo trong `theory.json`; `TheoryBot` đi đúng mọi thế thắng được, không
tìm kiếm. Xem [ADR 0017](../../docs/adr/0017-bot-theory.md).

## Hàm đánh giá: `games/<id>/bot.json`

```json
{
  "bot_version": "0",
  "game": "kalah",
  "description": "Số hạt trong kho của mình.",
  "exploration_percent": 15,
  "score": {"var": "board", "index": {"add": [{"mul": [{"arg": "seat"}, {"add": [{"param": "pits"}, 1]}]}, {"param": "pits"}]}},
  "scale": 8
}
```

- `score`: điểm của một ghế, viết bằng `IntExpr` của Rule Spec. `{"arg": "seat"}` là số ghế, `"each"` là ghế đó khi cần
  một người chơi; `{"param": ..}` lấy giá trị của biến thể đang chơi.
- `scale`: khoảng dẫn điểm đáng giá nửa đường từ cân bằng tới thắng. `exploration_percent`: hằng số `c` của UCT nhân 100.
- Thêm game: tạo file, thêm một dòng vào danh sách ở `src/heuristic_games.rs`, đo bằng `examples/duel.rs` (ví dụ bên dưới), chỉ giữ
  file nếu nó thắng MCTS thuần. Đổi file không đổi `spec_hash`.

```
cargo run --release -p gm-bot --example duel -- kalah - guided:100 mcts:100 100 1          # cùng số vòng tìm kiếm
cargo run --release -p gm-bot --example duel -- kalah - guided@20 mcts@20 100 1 moi.json   # cùng 20 ms/nước, thử file khác
```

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

`ratings`: thang Elo của các bot trong từng game (`BotRegistry` đọc `games/bots.json`, `RatingPlan`, `Ladder`, `Ratings`).
Mỗi ván có seed riêng suy từ thang, hai bot và số thứ tự, nên đấu được theo phần, chạy tiếp và gộp lại; cách đo ở
[research/bot-ratings](../../research/bot-ratings/README.md).

Báo cáo v0 gồm: lợi thế theo ghế (bot ngẫu nhiên tự đấu, tỉ lệ thắng từng ghế + hoà, khoảng 95%), độ dài ván (số nước
của người chơi), kỹ năng so với may rủi (bot kỹ năng đấu N−1 bot ngẫu nhiên, luân phiên ghế, so với phần công bằng
1/N; Elo khi 2 người), tính kết thúc (tỉ lệ ván chạm giới hạn nước).

CLI:

```
gm report --game mnk --preset tictactoe --games 2000 --seed 1 [--skill-bot easy] [--skill-games 200] [--format md|json|both] [--out bao-cao]
gm sim --game mnk --preset tictactoe --bots hard,random --games 200 --seed 1 [--no-rotate] [--json]
gm play --preset tictactoe --bot medium
gm ratings [--only chess] [--shard 1/4] [--time-limit 3600] [--merge a.json,b.json] [--no-play] [--out ratings]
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
