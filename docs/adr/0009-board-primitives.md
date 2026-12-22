# ADR 0009: Primitive bàn cờ (hướng, ô kề, loại quân, lịch sử thế cờ) và ba game Cờ Mill, Cờ lật, Cờ đam

- Trạng thái: chấp nhận (GĐ2)
- Ngày: 2026-12-22
- Phạm vi: `crates/gm-core` (spec, biên dịch, trình thông dịch, JSON trạng thái), `crates/gm-mcp` (`explain_rules`),
  `games/nine-mens-morris`, `games/reversi`, `games/draughts`, `games/schema`, `games/families.json`
- Bổ sung cho ADR 0002, 0004, 0007, 0008; là bước C và D của [kế hoạch danh mục](../catalog-plan.md)

## Bối cảnh

Ba game cổ điển hai người cần những thứ Rule Spec v0 chưa có: bàn có quân sẵn lúc đầu ván, ô kề và quét theo hướng
(cả trên lưới lẫn đồ thị), phân biệt loại quân trên ô, đổi màu và di chuyển quân, đếm quân, "còn nước đi không", và
hoà do lặp thế cờ. Ràng buộc chung giữ nguyên: khai báo, tất định, chỉ số nguyên, vòng lặp có chặn trên, không có dòng
Rust riêng cho game nào.

## Quyết định

### 1. Primitive mới (cộng thêm; spec cũ, mã băm và JSON trạng thái của game cũ không đổi)

| Phần | JSON | Ý nghĩa |
| --- | --- | --- |
| Quân đầu ván | `components.setup: [{"piece", "owner", "cells": [..]}]` | đặt sẵn quân; `owner` là số ghế, phải nhỏ hơn `players.min` |
| Hướng trên đồ thị | `board.graph.directions: [{"name", "links": [[a, b], ..]}]` | cạnh có hướng; chiều ngược lại tự có. Mỗi ô có tối đa một ô kề trước và một ô kề sau theo mỗi hướng; tối đa 64 hướng. `line` cũng chạy theo các hướng này |
| Hết nước thì thua | `turn.no_moves: "lose"` | chỉ cho game hai người: tới lượt mà không có nước hợp lệ thì người kia thắng |
| `IntExpr` | `{"neighbor": {"cell", "dir", "steps"?}}` | ô cách `steps` bước (mặc định 1) theo hướng; `-1` nếu ra ngoài bàn; `steps` âm là đi ngược |
| | `{"ray": {"from", "dir", "bind", "while"}}` | số ô liên tiếp, tính từ ô ngay sau `from`, mà `while` còn đúng; `{"arg": bind}` là ô đang xét |
| | `{"count": {"bind", "from", "to", "where"}}` | số giá trị trong `from..=to` thoả `where` |
| | `{"count_cells": {"owner"?, "piece"?}}` | số quân trên bàn theo chủ và loại |
| `Cond` | `{"adjacent": {"a", "b"}}` | hai ô kề nhau theo một hướng nào đó |
| | `{"cell_piece": {"cell", "piece", "player"?}}` | ô có quân loại đó (của người đó) |
| | `{"has_moves": {"player"?, "action"?}}` | người đó còn nước hợp lệ (của một hành động, hoặc của pha đầu lượt) |
| | `{"repetition": n}` | thế cờ hiện tại đã xuất hiện ít nhất `n` lần |
| `Effect` | `{"move_cell": {"from", "to"}}` | dời quân, giữ loại và chủ; `last_cell` = `to` |
| | `{"set_owner": {"cell", "player"}}` | đổi chủ quân (lật quân); không đổi `last_cell` |
| | `"clear_history"` | xoá lịch sử thế cờ, dùng sau nước không thể đảo ngược |

**Số hướng.** Với `D` hướng khai báo, `d` trong `0..D` là chiều xuôi và `D + d` là chiều ngược. Vì vậy một nước đi có
hướng chỉ là một đối số nguyên và luật có thể tính trên hướng.

**Chặn trên.** `ray` dừng sau tối đa số ô của bàn, `count` quá `65536` giá trị là lỗi luật, lồng nhau tối đa 8 tên
(đối số và tên ràng buộc) trong một phạm vi. Tên ràng buộc không được trùng tên đối số.

**`has_moves` không đệ quy vô hạn.** Trong điều kiện hoặc miền đối số của hành động, `has_moves` phải nêu tên một hành
động, và chu trình phụ thuộc giữa các hành động bị từ chối khi nạp spec. Ví dụ `step` của Cờ đam đòi
`not has_moves(jump)`, còn `jump` không phụ thuộc `step`.

**Hoà do lặp.** Thế cờ gồm quân trên bàn, quân đua, người đi và pha; **không gồm biến**. Luật nào cần phân biệt theo
biến thì gọi `clear_history` khi biến đó đổi. Cờ Mill xoá lịch sử khi đặt và khi bắt quân, Cờ đam khi ăn và khi đi
quân thường.

### 2. JSON của `State` và `Move`

`State` có thêm khoá `history`, **chỉ ở game có dùng `repetition`** (Cờ Mill, Cờ đam); game khác không có khoá này:

```json
{"history": ["0f3a9c51d2e47b86", "a81c04be97f3d265"]}
```

Mỗi phần tử là khoá FNV-1a 64 bit của một thế cờ (16 chữ số hex), cũ trước mới sau. Khi khôi phục, thiếu khoá hoặc
mảng rỗng được hiểu là chỉ có thế cờ hiện tại; phần tử sai dạng, hoặc khoá xuất hiện ở game không lưu lịch sử, là lỗi.
Khoá băm chỉ để so thế cờ, không phải biện pháp bảo mật. Hình `Move` không đổi.

### 3. Ba game (chỉ là dữ liệu)

Cả ba: 2 người, `returns` 1 / -1 / 0. Luật diễn đạt bằng lời của dự án.

**Cờ Mill** (`games/nine-mens-morris`). Bàn đồ thị 24 điểm, đánh số từ trái sang phải, từ trên xuống dưới:

```text
 0-----------1-----------2
 |   3-------4-------5   |
 |   |   6---7---8   |   |
 9--10--11      12--13--14
 |   |  15--16--17   |   |
 |  18------19------20   |
21----------22----------23
```

(Đường dọc giữa nối 1-4-7 và 16-19-22.) Hai hướng `ngang` và `doc`. Pha `main` có `place {cell}` và `move {from, to}`;
xếp được cối thì cùng người đó sang pha `remove` với `remove {cell}`. Không bắt quân trong cối, trừ khi mọi quân của
đối thủ đều trong cối. Hai cối cùng lúc vẫn chỉ bắt một quân. Còn dưới 3 quân (bàn cộng tay) hoặc hết nước đi thì
thua; hoà khi thế cờ lặp lần thứ ba hoặc đủ `quiet_limit` nước không bắt quân. Tham số `pieces` (3–11, mặc định 9),
`flying` (0/1, mặc định 1), `quiet_limit` (10–1000, mặc định 100); preset `chuan`, `khong-bay`.

**Cờ lật** (`games/reversi`). Lưới vuông cạnh `2·half` (`half` 2–8, mặc định 4); ô = hàng × số cột + cột. Bốn quân đặt
chéo ở giữa, ghế 0 (Đen) đi trước. `place {cell}` phải lật ít nhất một dãy; không đặt được thì `pass`; cả hai cùng bí
thì đếm quân. Preset `chuan`, `6x6`, `10x10`. Các biến toàn cục `d`, `k`, `i` chỉ là biến lặp, giao diện bỏ qua.

**Cờ đam** (`games/draughts`, 8×8 kiểu Anh/Mỹ). Ô = hàng × 8 + cột, chơi trên ô có hàng + cột lẻ. Ghế 0 (Đen) ở ba
hàng trên, đi trước và đi xuống. `step {from, dir}` đi một ô, `jump {from, dir}` nhảy qua quân đối thủ; `dir` 0 = xuống
phải, 1 = xuống trái, 2 = lên trái, 3 = lên phải. Còn nước ăn thì không được `step`. Ăn tiếp được thì vào pha `chain`,
biến `chain` là ô của quân phải ăn tiếp (`-1` khi không có); mỗi lần nhảy là một nước. Được chọn đường ăn bất kỳ,
không bắt buộc đường ăn nhiều nhất. Quân thường tới hàng cuối thì phong vua và hết lượt; vua đi và ăn một ô theo bốn
hướng. Hoà khi thế cờ lặp lần thứ ba hoặc đủ `quiet_limit` nước (10–1000, mặc định 80) không ăn và không đi quân thường.

### 4. Kiểm thử

- `games/<id>/<id>.ref.json`: bộ test tham chiếu cho từng game (`gm reftest`).
- `crates/gm-core/tests/board_reference.rs`: perft Cờ lật độ sâu 1–5 khớp giá trị đã công bố (4, 12, 56, 244, 1396);
  thế cờ dựng sẵn cho ăn liên tiếp, vua ăn lùi, hết nước, hoà do lặp và do giới hạn; property test (ván luôn kết thúc,
  phát lại và JSON khứ hồi); test cho từng primitive và lỗi nạp spec; mã băm của sáu game có trước không đổi.
- `mcts:100` thắng cả 20 ván với bot ngẫu nhiên ở mỗi game (luật mặc định, seed 0). Mẫu nhỏ, chỉ cho thấy bot
  chạy được, không phải phép đo sức cờ.

### 5. Phả hệ

`nine-mens-morris`, `reversi`, `draughts` chuyển từ mục họ game không có luật (`games/families.json`) thành spec, id giữ
nguyên. Tên hiển thị "Cờ lật (Reversi)" dùng tên gọi chung, không dùng nhãn hiệu.

## Phương án đã loại

- **Liệt kê từng cặp ô kề trong điều kiện**: viết được với bàn nhỏ, nhưng spec dài, dễ sai và không dùng lại được.
- **Hiệu ứng "lật quân" hay "nhảy ăn" có sẵn**: là mã riêng cho một họ luật. `ray` + `set_owner` và
  `neighbor` + `move_cell` diễn đạt được cả hai và dùng lại được cho game khác.
- **Đưa biến vào khoá thế cờ**: bộ đếm nước làm mọi thế cờ khác nhau, lặp không bao giờ xảy ra.
- **Lưu cả thế cờ trong lịch sử**: JSON phình theo độ dài ván. Khoá 64 bit đủ cho vài trăm thế cờ của một ván; hai thế
  khác nhau trùng khoá là có thể về lý thuyết nhưng xác suất không đáng kể.
- **Cả chuỗi ăn là một nước**: cần đối số độ dài thay đổi. Mỗi lần nhảy một nước giữ nguyên hình `Move`.
