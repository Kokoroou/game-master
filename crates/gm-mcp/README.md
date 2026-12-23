# gm-mcp

Máy chủ [MCP](https://modelcontextprotocol.io) (qua stdio) để một AI agent chơi cờ caro / cờ cá ngựa bằng công cụ,
với luật chính xác do engine `gm-core` xác nhận. Dùng SDK Rust chính thức `rmcp` (ghim `=3.16.0`).
Một tiến trình giữ nhiều ván song song trong bộ nhớ; mất khi tiến trình dừng.

## Build

```
cargo build --release -p gm-mcp
# binary: target/release/gm-mcp
```

## Cài vào Claude Code

```
claude mcp add gm -- /đường/dẫn/tới/target/release/gm-mcp
```

## Cài vào Claude Desktop

Thêm vào `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/`, Windows: `%APPDATA%\Claude\`),
rồi khởi động lại ứng dụng:

```json
{
  "mcpServers": {
    "gm": { "command": "/đường/dẫn/tới/target/release/gm-mcp" }
  }
}
```

## Công cụ

Mọi đầu vào/đầu ra là JSON có schema (xem `tools/list`). Nước đi luôn có dạng
`{"action": "place", "args": {"cell": 4}}` hoặc `{"action": "roll"}`; hãy chép từ `legal_moves`.

| Tool | Đầu vào | Kết quả |
| --- | --- | --- |
| `list_games` | không | id, tên, số người, tham số, preset của từng game |
| `load_variant` | `game?`, `diff?`, `preset?`, `params?` | `variant_id`, `spec_id`, `name`, `description`, `spec_hash`, `params`, số người, `changes` |
| `explain_rules` | `game` hoặc `variant_id`; `preset?`, `params?`, `topic?`, `action?`, `query?` | `spec_id`, `spec_hash`, `actions`, `clauses` (`id`, `topic`, `action`, `text`) |
| `analyze_variant` | `game`, `variant_id` hoặc `diff`; `preset?`, `params?`, `players?`, `seed?`, `games?`, `skill_games?`, `max_decisions?` | `valid`, `errors`, `warnings`, `variant`, `size`, `limits`, `report`, `summary` |
| `new_game` | `game` hoặc `variant_id`; `preset?`, `params?`, `players?`, `seed?` | `game_id`, `to_move`, `legal_moves`, `description`, `state` |
| `legal_moves` | `game_id` | `to_move`, `legal_moves` |
| `play` | `game_id`, `move` | trạng thái mới như `new_game`; kèm `chance` nếu có xúc xắc tự gieo |
| `suggest_move` | `game_id`, `level?` (`random`/`easy`/`medium`/`hard`) | `move` gợi ý + `stats` MCTS (`visits`, `value` 0..1) |
| `get_state` | `game_id` | như `new_game`: mô tả bằng chữ (lưới ký tự, vị trí ngựa) + JSON |
| `get_record` | `game_id` | `GameRecord` của ván đã kết thúc (để phát lại / gửi lên web) |

Ghi chú:

- Agent điều khiển mọi ghế; `to_move` cho biết tới lượt ghế nào.
- Nước sai trả lỗi công cụ (`isError`) kèm danh sách nước hợp lệ.
- Xúc xắc được gieo tự động bằng bộ sinh có seed (`sample_chance`) ngay sau nước đi; kết quả ở `chance`
  (`{"event":"d6","outcome":3,"value":4}`). Cùng `seed` và cùng chuỗi nước thì ra cùng ván.
- `seed` mặc định là số thứ tự ván trong tiến trình (0, 1, 2, ...); kết quả luôn nằm trong `new_game`.
- Cờ caro: ô `cell = hàng * số_cột + cột` (đếm từ 0); hãy dùng preset `tictactoe` (3×3) hoặc `gomoku-freestyle` (15×15).
- Cờ cá ngựa: tung xúc xắc bằng `{"action":"roll"}`, sau đó `enter`/`move` với `piece` là số thứ tự ngựa, hoặc `pass`.
- Mô tả hành động trong `description` lấy từ Rule Spec nên bằng tiếng Việt; tên tool và trường bằng tiếng Anh.

## Biến thể

`load_variant` nhận một trong hai loại (hoặc cả hai, `preset`/`params` áp sau diff):

- biến thể tham số: `{"game":"mnk","params":{"m":6,"n":7,"k":4}}`;
- biến thể cấu trúc: `{"diff":{...}}`, đúng định dạng và phép kiểm của `gm variant apply`
  ([ADR 0006](../../docs/adr/0006-structural-variants.md), mẫu ở `games/*/variants/`). Gốc phải là game có sẵn.

`variant_id` suy từ mã băm của luật đã áp tham số, nên cùng luật cho cùng id; biến thể được giữ trong bộ nhớ của tiến
trình. `new_game {"variant_id":"v-..."}` dùng lại đúng luật đó (không kèm `preset`/`params`). Bản ghi ván của biến thể
cấu trúc chỉ phát lại được với spec đã áp diff (`gm variant apply`).

## Hỏi luật

`explain_rules` trả các mệnh đề luật (tiếng Việt) sinh tất định từ spec, không gọi mô hình ngôn ngữ và không dùng mạng.
Tham số đã được thay giá trị, điều kiện luôn đúng hoặc luôn sai được rút gọn.

- `topic`: `overview`, `setup`, `turn`, `actions`, `chance`, `end`, `changes` (khác biệt so với game gốc).
- `action`: id hành động (danh sách ở `actions`).
- `query`: từ khoá hoặc câu hỏi ngắn; trả các mệnh đề khớp nhiều từ nhất (khớp nguyên từ, phân biệt dấu).
- Không lọc gì thì trả toàn bộ luật; không khớp thì `clauses` rỗng.

## Phân tích biến thể

`analyze_variant` trả lời "biến thể này có chạy được không, to cỡ nào, có cân không" bằng ván bot mô phỏng, không gọi
mô hình ngôn ngữ. Cùng luật và cùng đầu vào cho cùng kết quả trên mọi máy.

- `valid` / `errors`: luật nạp được và các ván mô phỏng không gặp lỗi. Preset, tham số hay diff sai cho `valid: false`;
  yêu cầu sai (game không có, vượt giới hạn) là lỗi công cụ.
- `size`: số ô, kích thước lưới (`null` với bàn đồ thị), số loại hành động, số người, số nước hợp lệ đầu tiên.
- `report` (JSON) và `summary` (Markdown): báo cáo cân bằng v0, cùng định dạng với `gm report`; bot kỹ năng là `easy`.

| Đầu vào | Mặc định | Giới hạn |
| --- | --- | --- |
| `games` (bot ngẫu nhiên đấu nhau) | 200 | 1 – 2000 |
| `skill_games` (`easy` đấu bot ngẫu nhiên) | 40 | 1 – 200 |
| `max_decisions` (số nước tối đa mỗi ván) | 1000 | 1 – 2000 |
| `seed` | 0 | |

Thời gian chạy được chặn bằng ngân sách 20 triệu nước engine (ước lượng từ 8 ván ngẫu nhiên, không dùng đồng hồ): game
đắt thì số ván bị giảm, ghi ở `limits` và `warnings`. Mỗi loạt vẫn giữ một số ván tối thiểu, nên biến thể rất lớn có thể
vượt ngân sách (cũng có cảnh báo). Trên máy 4 lõi, bản release: tic-tac-toe dưới 0,1 giây, gomoku khoảng 20 giây, cờ vua
và cờ tướng khoảng 1 phút; khi ít ván kỹ năng, khoảng tin cậy rất rộng. Nếu client MCP có hạn thời gian ngắn, giảm
`games`, `skill_games` hoặc `max_decisions`.

## Dùng từ dòng lệnh

`gm tool <tên> '<JSON>'` gọi đúng các công cụ trên với cùng đầu vào và đầu ra
([crates/gm-cli/README.md](../gm-cli/README.md)).

## Ví dụ hội thoại

> **Người dùng:** Chơi tic-tac-toe với tôi, tôi đi trước ở ô giữa.
>
> **Agent** gọi `new_game {"game":"mnk","preset":"tictactoe","players":2,"seed":1}` rồi
> `play {"game_id":"g1","move":{"action":"place","args":{"cell":4}}}`. Kết quả:
>
> ```
> Seat 1 to move (phase `main`).
> Board 3 rows x 3 cols; '.' empty; X = seat 0, O = seat 1.
>     0  1  2
>  0  .  .  .
>  1  .  X  .
>  2  .  .  .
> ```
>
> **Agent** gọi `suggest_move {"game_id":"g1","level":"hard"}` để chọn nước cho ghế 1 (hoặc chọn từ `legal_moves`),
> rồi `play` nước đó, và cứ thế tới khi `terminal` là `true`. Cuối cùng `get_record {"game_id":"g1"}` trả bản ghi
> ván để phát lại.
>
> Với cá ngựa: `new_game {"game":"ludo","players":2}`, `play {"game_id":"g2","move":{"action":"roll"}}` trả
> `chance: [{"event":"d6","outcome":3,"value":4}]` và danh sách nước `enter`/`move`/`pass` hợp lệ cho lần tung đó.

## Test

`cargo test -p gm-mcp`: test lớp xử lý (agent giả chơi hết ván caro 3×3 và cá ngựa 2 người, `get_record` phát lại
khớp bằng `gm-core`) và test chạy binary thật qua stdio (`initialize`, `tools/list`, `tools/call`, ván đầy đủ).

## Thiết kế

- `engine.rs`: bảng phiên (`BTreeMap`) và logic từng tool, không phụ thuộc MCP.
- `server.rs`: bọc `rmcp` (`#[tool_router]`), trả `Json<T>` để có `outputSchema`.
- `describe.rs`: mô tả trạng thái bằng chữ.
- `analyze.rs`: `analyze_variant` (giới hạn, ngân sách, dùng lại `gm_bot::balance_report`).
- Feature `server` (mặc định) chứa phần MCP; `gm-cli` tắt feature này và chỉ dùng logic công cụ.
- `explain.rs`: sinh mệnh đề luật từ spec và lọc theo khía cạnh, hành động, từ khoá.
- Danh sách spec nhúng sẵn dùng chung với `gm-cli`: `gm_core::builtin::BUILTIN`.
