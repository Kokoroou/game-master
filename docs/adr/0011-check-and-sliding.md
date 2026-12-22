# ADR 0011: Cách đi của quân, ô bị tấn công, điều kiện sau nước đi; Cờ vua và Cờ tướng

- Trạng thái: chấp nhận
- Ngày: 2026-12-22
- Phạm vi: `crates/gm-core`, `crates/gm-mcp` (`explain`), `games/chess`, `games/xiangqi`

## Bối cảnh

[ADR 0009](0009-board-primitives.md) có ô kề, quét theo hướng và loại quân. Cờ vua và cờ tướng cần thêm: tập ô mà một quân
đi tới được (đi trượt, nhảy, bị cản, pháo có ngòi), "ô này có bị tấn công không", và "nước này có để vua bị chiếu không".
Điều kiện cuối phụ thuộc thế cờ **sau** nước đi, thứ mà điều kiện trước (`precondition`) không xét được.

Ràng buộc: không có code riêng cho game nào, số nguyên, tất định, mọi vòng lặp có chặn; `spec_hash`, JSON trạng thái và
ván phát lại của game cũ không đổi; hình `Move` không đổi.

## Quyết định

### 1. Primitive mới (đều là trường tuỳ chọn, bỏ qua khi không dùng)

| Primitive | Ý nghĩa |
| --- | --- |
| `pieces[].moves` | Danh sách mẫu đi của loại quân; cách đi là hợp của các mẫu. |
| miền đối số `{"reach": {"from"}}` | Các ô quân đứng ở `from` đi tới được theo `moves`, tăng dần. |
| điều kiện `{"attacked": {"cell", "by"}}` | Có quân của `by` ăn được quân (giả định) đứng ở `cell`. Ô trống vẫn xét được. Không xét nước ăn đó có hợp lệ không, nên quân bị ghim vẫn tấn công. |
| `actions[].postcondition` | Điều kiện trên thế cờ ngay sau `effects`. Nước đi chỉ hợp lệ khi chúng đúng. |
| biểu thức `{"find_piece": {"piece", "owner"}}` | Ô nhỏ nhất có quân loại đó của người đó, `-1` nếu không có. |
| `board.grid.tags` | Nhóm ô có tên trên bàn lưới (như bàn đồ thị đã có): cung, hàng phong cấp… |
| `state.fields[].position` | Biến này là một phần của thế cờ khi xét `repetition`. |

**Mẫu đi** (`MovePattern`) gồm đúng một trong hai dạng, số hướng theo ADR 0009:

- `slide: [hướng…]`: đi thẳng tới khi gặp quân. `max` giới hạn số ô; `screens: n` buộc nhảy qua đúng `n` quân bất kỳ rồi
  mới được dừng.
- `leap: [[hướng, …], …]`: đi theo chuỗi hướng, dừng ở ô cuối. Mặc định bỏ qua quân ở các ô giữa; `clear_path` đòi các ô
  giữa phải trống.

Kèm các giới hạn tuỳ chọn: `landing` (`any` mặc định, `empty`, `capture`), `target` (chỉ ăn loại quân này), `seat`,
`from_tag`, `to_tag`.

| Luật | Cách khai báo |
| --- | --- |
| Xe, tượng, hậu cờ vua | `slide` |
| Vua, tướng | `slide` với `max: 1`; tướng thêm `to_tag` cung |
| Pháo | `slide` + `landing: empty`, và `slide` + `screens: 1` + `landing: capture` |
| Mã cờ vua / mã cờ tướng | `leap` thẳng rồi chéo; cờ tướng thêm `clear_path` (chân mã) |
| Tượng cờ tướng | `leap` hai bước chéo + `clear_path` (mắt tượng) + `to_tag` (không qua sông) |
| Hai tướng đối mặt | tướng `slide` dọc, `landing: capture`, `target: general` |

**Điều kiện sau nước đi.** Engine thử nước đi trên một bản sao rồi xét `postcondition`. Sau `end_turn`, `last_mover` là
người vừa đi, `current` là đối thủ; "không để vua bị chiếu" là
`not attacked(find_piece(king, last_mover), by: current)`. Bắt tốt qua đường, nhập thành, phong cấp đều được kiểm đúng mà
không cần luật riêng. Giới hạn: hành động có `postcondition` không dùng được `repetition`; `has_moves` phải nêu tên hành
động, và phụ thuộc giữa các hành động (tính cả trong `effects`) không được thành vòng, nên việc xét luôn kết thúc.

**Lặp thế cờ.** ADR 0009 không đưa biến nào vào khoá thế cờ. Nay spec đánh dấu từng biến cần tính bằng `position`. Khoá
của game không đánh dấu biến nào giữ nguyên.

### 2. Tốc độ

- Điều kiện trước được xét ngay khi đủ đối số nó cần, thay vì sau khi đã chọn hết đối số. Thứ tự nước đi không đổi.
- `attacked` quét từ ô bị xét ra ngoài theo các mẫu đảo ngược, không duyệt từng quân.
- Khi thử nước đi, engine bỏ các hiệu ứng ghi sổ mà `postcondition` không đọc tới (tính lúc nạp spec); khi đi thật vẫn
  chạy đủ. Property test kiểm hai đường cho cùng kết quả.

### 3. Hai game (chỉ là dữ liệu)

Cả hai: 2 người, `returns` 1 / -1 / 0, một pha `main`. Mọi hành động đều có `from` và `to` là chỉ số ô; giao diện chỉ cần
lọc danh sách nước hợp lệ theo `from`, rồi theo `to`. Số hướng của cả hai bàn: 0 xuống, 1 phải, 2 xuống phải, 3 xuống
trái, 4 lên, 5 trái, 6 lên trái, 7 lên phải.

**Cờ vua** (`games/chess`). Ô = hàng × 8 + cột; hàng 0 là hàng 8 của bàn cờ, nên vẽ theo thứ tự ô thì Trắng ở dưới:
a8 = 0, h8 = 7, e8 = 4, a1 = 56, e1 = 60, h1 = 63. Ghế 0 = Trắng, đi trước. Quân: `king`, `queen`, `rook`, `bishop`,
`knight`, `pawn`.

| Hành động | Đối số | Ghi chú |
| --- | --- | --- |
| `move` | `from`, `to` | Mọi nước thường, kể cả ăn quân và tốt tiến hai ô |
| `promote` | `from`, `to`, `into` | Tốt tới hàng cuối; `into`: 0 hậu, 1 xe, 2 tượng, 3 mã. `move` không nhận nước này |
| `en_passant` | `from`, `to` | `to` là ô trống; tốt bị bắt đứng cùng hàng với `from`, cùng cột với `to` |
| `castle` | `from`, `to` | Ô đi và ô đến của vua (e1→g1, e1→c1, e8→g8, e8→c8); xe tự đi theo |

| Biến | Ý nghĩa |
| --- | --- |
| `castle_short`, `castle_long` (mỗi người) | 1 khi còn quyền nhập thành phía vua / phía hậu (vua và xe chưa đi, xe chưa bị bắt) |
| `ep` | Ô bắt được qua đường, `-1` khi không có. Chỉ khác `-1` khi thật sự có nước `en_passant` hợp lệ |
| `quiet` | Số nước liền không bắt quân và không đi tốt |

Ba biến đầu được đánh dấu `position`. Vì `ep` chỉ được đặt khi có nước bắt hợp lệ (xét cả tốt bị ghim), hai thế cờ chỉ khác
nhau ở một "ô qua đường" không dùng được vẫn là một thế, đúng luật lặp ba lần. Tham số `quiet_limit` (10–300, mặc định
100). Không bị chiếu mà hết nước thì hoà.

**Cờ tướng** (`games/xiangqi`). Ô = hàng × 9 + cột, 10 hàng; hàng 0 là hàng cuối của Đen, Đỏ ở dưới. Tướng Đen ở ô 4,
tướng Đỏ ở ô 85; sông nằm giữa hàng 4 và hàng 5. Ghế 0 = Đỏ, đi trước. Quân: `general`, `advisor`, `elephant`, `horse`,
`chariot`, `cannon`, `soldier`. Chỉ có hành động `move {from, to}`; biến `quiet` đếm số nước liền không bắt quân. Tham số
`quiet_limit` (10–400, mặc định 120). Hết nước thì thua, dù có bị chiếu hay không.

Trạng thái không ghi "đang bị chiếu". Giao diện muốn tô vua bị chiếu phải tự suy ra từ bàn cờ.

### 4. Giản lược so với luật thi đấu

- Cờ vua: hoà do lặp ba lần và do 50 nước được tính ngay, không cần yêu cầu. Hoà do không đủ lực chỉ nhận ra khi còn: hai
  vua; hai vua và một tượng hoặc một mã; hai vua và các tượng cùng màu ô. Các thế chết khác (ví dụ tốt khoá kín) kết thúc
  nhờ hai luật trên.
- Cờ tướng: lặp ba lần thì hoà. **Chưa** phân xử chiếu dai và đuổi dai, nên bên chiếu liên tục được hoà thay vì bị xử thua.
  Hoà khi hai bên không còn xe, mã, pháo, tốt. Giới hạn 120 nước là lựa chọn của dự án; các bộ luật đặt con số khác nhau.

## Kiểm thử

Số nút perft khớp giá trị đã công bố (Chess Programming Wiki):

| Thế cờ | Độ sâu 1, 2, 3, … |
| --- | --- |
| Cờ vua, thế đầu | 20, 400, 8902, 197281, *4865609* |
| Kiwipete | 48, 2039, 97862, *4085603* |
| Thế 3 | 14, 191, 2812, 43238, *674624* |
| Thế 4 | 6, 264, 9467, *422333* |
| Thế 5 | 44, 1486, 62379, *2103487* |
| Thế 6 | 46, 2079, 89890 |
| Cờ tướng, thế đầu | 44, 1920, 79666, *3290240* |

Số in nghiêng nằm trong test `#[ignore]`, chạy bằng
`cargo test --release -p gm-core --test chess_reference -- --ignored`. Ngoài ra có: bộ test tham chiếu
`games/<id>/<id>.ref.json`; thế cờ dựng sẵn cho từng luật; property test (ván ngẫu nhiên luôn kết thúc, phát lại và ký
hiệu ván khứ hồi, `apply` nhận đúng các nước trong `legal_moves`); mã băm của chín game có trước không đổi.

## Phương án đã loại

- **Hiệu ứng `castle`, `en_passant`, `check` có sẵn**: là mã riêng cho cờ vua.
- **Điều kiện `after {do, holds}` lồng trong precondition**: spec phải viết lại các hiệu ứng của nước đi, dễ lệch với
  `effects` thật. `postcondition` dùng chính `effects`.
- **Viết cách đi bằng `ray` và `neighbor` trong precondition**: được, nhưng phải thử mọi cặp ô, và "ô bị tấn công" phải viết
  lại lần nữa theo chiều ngược.
- **Gộp phong cấp, nhập thành, bắt qua đường vào `move`**: `move` cần thêm đối số luôn có mặt, và luật của nước thường bị trộn
  với ba trường hợp riêng.
- **Đưa mọi biến vào khoá thế cờ**: bộ đếm nước làm mọi thế khác nhau.
