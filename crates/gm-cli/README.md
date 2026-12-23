# gm-cli

Dòng lệnh `gm` của Game Master. Xem mọi lệnh và tuỳ chọn bằng `gm --help`, `gm <lệnh> --help`.

```
cargo build --release -p gm-cli
# binary: target/release/gm
```

| Lệnh | Việc |
| --- | --- |
| `play` | chơi với bot trong terminal |
| `simulate`, `sim` | ván ngẫu nhiên, ván giữa các bot |
| `report` | báo cáo cân bằng |
| `ratings` | thang điểm của bot |
| `replay`, `bench`, `reftest` | phát lại bản ghi, đo tốc độ, chạy test tham chiếu |
| `schema`, `lineage`, `variant apply\|diff` | JSON Schema, phả hệ game, biến thể cấu trúc |
| `tool` | các công cụ của máy chủ MCP |

## `gm tool`: cùng bộ lệnh với MCP

```
gm tool <tên> ['<JSON>' | -] [--session <tệp>]
```

`<tên>` là tên công cụ của [gm-mcp](../gm-mcp/README.md): `list_games`, `load_variant`, `explain_rules`,
`analyze_variant`, `new_game`, `legal_moves`, `play`, `suggest_move`, `get_state`, `get_record`. JSON vào và ra giống
máy chủ MCP (mặc định `{}`; `-` đọc từ stdin). Lỗi in ra stderr và thoát với mã khác 0. Chỉ dùng được game có sẵn và
diff trên chúng, như MCP.

```
gm tool analyze_variant '{"game":"mnk","preset":"tictactoe","seed":1}'
gm tool new_game '{"game":"mnk","preset":"tictactoe"}' --session van.json
gm tool play '{"game_id":"g1","move":{"action":"place","args":{"cell":4}}}' --session van.json
gm tool suggest_move '{"game_id":"g1","level":"hard"}' --session van.json
```

Mỗi lần gọi là một tiến trình mới, nên ván và biến thể được giữ trong tệp `--session` (tự tạo): tệp ghi các lần gọi
`load_variant`, `new_game`, `play` thành công và được chạy lại ở lần gọi sau. Engine tất định nên trạng thái giống hệt;
tệp cũ có thể không nạp lại được nếu luật của game đã đổi. Các công cụ về ván bắt buộc có `--session`. Không chạy đồng
thời hai lệnh trên cùng một tệp.
