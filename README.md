# Game Master

Engine board game có biến thể. Luật là **dữ liệu** (Rule Spec dạng JSON), không phải mã riêng cho từng game; một lõi
Rust chạy được trong trình duyệt (WASM), trên Cloudflare Worker, ở dòng lệnh và như một máy chủ MCP cho trợ lý AI. Bot
MCTS chơi được mọi game viết bằng spec, và engine đo độ cân bằng của từng biến thể (có khoảng tin cậy).

- Chơi thử: <https://game.kokoroou.com> · luật chơi: [`/guide`](https://game.kokoroou.com/guide) · chơi:
  [`/play`](https://game.kokoroou.com/play) · phả hệ game: [`/guide/tree`](https://game.kokoroou.com/guide/tree)
- Lộ trình, kiến trúc và interface: [ROADMAP.md](ROADMAP.md)
- Đóng góp: [CONTRIBUTING.md](CONTRIBUTING.md)

*English summary at the end.*

## Game đang có

| Game | Người chơi | Biến thể có sẵn |
| --- | --- | --- |
| Cờ caro m,n,k (`games/mnk`) | 2 | tic-tac-toe 3×3, caro tự do 15×15, caro 19×19; đổi được kích thước bàn và số quân liền |
| Cờ cá ngựa (`games/ludo`) | 2–4 | luật dân gian, về đích tự do, ra quân bằng 1 hoặc 6, nhảy qua đầu và ô an toàn, 2 ngựa mỗi người |

Luật trong repo do dự án tự viết lại; repo không chứa nguyên văn rulebook có bản quyền.

## Tài khoản và dữ liệu ván

- Cần **tạo tài khoản và đăng nhập** để chơi, kể cả chơi với bot. Hiện đăng nhập bằng Google; đăng nhập bằng email sẽ có
  sau.
- **Ván với bot được giữ trên máy chủ tối đa 1 tuần** rồi tự xoá. Muốn giữ ván yêu thích thì tải về máy; file tải về có
  thể nhập lại để xem lại bất cứ lúc nào.
- Bot chạy ngay trong trình duyệt của bạn; máy chủ chỉ kiểm lại ván bằng cùng engine trước khi lưu.
- Chỉ ván người với người (máy chủ kiểm từng nước, tự gieo xúc xắc) mới tính bảng xếp hạng.

## Cấu trúc repo

```
crates/gm-core   lõi engine: đọc Rule Spec, luật, trạng thái, ghi và phát lại ván
crates/gm-bot    bot ngẫu nhiên và MCTS, mô phỏng hàng loạt, Elo, báo cáo cân bằng
crates/gm-cli    dòng lệnh `gm`
crates/gm-wasm   binding WASM cho web và Worker
crates/gm-mcp    máy chủ MCP (stdio) cho trợ lý AI
crates/gm-py     binding Python (PyO3) cho self-play và huấn luyện
games/           Rule Spec của từng game và biến thể
apps/web         trang web: Astro + React
apps/api         Cloudflare Worker (Hono) + D1: tài khoản, ván, xếp hạng
docs/adr/        quyết định kiến trúc
docs/research/   số liệu cân bằng đã công bố
research/        script chạy đo (đấu bot trên Kaggle hoặc máy riêng, sinh báo cáo cân bằng)
```

## Bắt đầu nhanh

Cần Rust stable; để chạy web thêm Node 22, target `wasm32-unknown-unknown` và `wasm-bindgen-cli` 0.2.130 (xem
[CONTRIBUTING.md](CONTRIBUTING.md#chuẩn-bị-môi-trường)).

```sh
# Engine: test và chơi trong terminal
cargo test --workspace
cargo run --release -p gm-cli -- play --game mnk --preset tictactoe --bot medium
cargo run --release -p gm-cli -- report --game ludo --preset dan-gian --players 4   # báo cáo cân bằng

# Web (http://localhost:4321)
cd apps/web && npm ci && npm run dev
```

API chạy cục bộ và cách cấu hình đăng nhập: [apps/api/README.md](apps/api/README.md). Dùng engine với trợ lý AI qua MCP:
[crates/gm-mcp/README.md](crates/gm-mcp/README.md). Dùng engine từ Python: [crates/gm-py/README.md](crates/gm-py/README.md).

## Tài liệu

| Muốn biết | Đọc |
| --- | --- |
| Giai đoạn, trạng thái, interface giữa các thành phần | [ROADMAP.md](ROADMAP.md) |
| Định dạng Rule Spec và interface engine | [ADR 0002](docs/adr/0002-rule-spec-v0.md), [ADR 0004](docs/adr/0004-ludo-primitives.md) |
| Bot MCTS cho nhiều người có may rủi | [ADR 0003](docs/adr/0003-mcts-multiplayer.md), [crates/gm-bot](crates/gm-bot/README.md) |
| API WASM | [crates/gm-wasm](crates/gm-wasm/README.md) |
| Web, API | [apps/web](apps/web/README.md), [apps/api](apps/api/README.md) |
| Số liệu cân bằng và cách sinh lại | [docs/research/balance](docs/research/balance/README.md) |
| Cách đo sức mạnh bot | [research/bot-ratings](research/bot-ratings/README.md) |

---

## English summary

Game Master is a board game engine where rules are data: each game and variant is a JSON Rule Spec read by one
deterministic Rust core. The same core runs in the browser (WASM), on a Cloudflare Worker (server-side replay
verification), on the command line and as an MCP server for AI assistants. A generic MCTS bot plays any spec, and the
engine produces balance reports with confidence intervals. Hosted games: m,n,k (tic-tac-toe, gomoku) and Ludo (Vietnamese
folk rules and variants). Play at <https://game.kokoroou.com>; an account is required, games against bots are kept on the
server for one week and can be downloaded and re-imported. Documentation is written in Vietnamese; contributions are
welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).
