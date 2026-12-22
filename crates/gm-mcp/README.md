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
- `explain.rs`: sinh mệnh đề luật từ spec và lọc theo khía cạnh, hành động, từ khoá.
- Danh sách spec nhúng sẵn dùng chung với `gm-cli`: `gm_core::builtin::BUILTIN`.
