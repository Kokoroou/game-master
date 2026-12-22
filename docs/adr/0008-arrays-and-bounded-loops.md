# ADR 0008: Biến mảng, vòng lặp có chặn và ba game rải hạt / nối điểm

- Trạng thái: chấp nhận (GĐ2)
- Ngày: 2026-12-22
- Phạm vi: `crates/gm-core` (spec, biên dịch, trình thông dịch, JSON trạng thái), `games/kalah`,
  `games/o-an-quan`, `games/dots-and-boxes`, `games/schema`, `games/families.json`
- Bổ sung cho ADR 0002, 0004, 0007; là bước B của [kế hoạch danh mục](../catalog-plan.md)

## Bối cảnh

Các game họ mancala (Kalah, Ô ăn quan) và Dots and Boxes cần ba thứ Rule Spec v0 chưa có:

1. **Ô chứa số đếm.** Một hố chứa nhiều hạt; một cạnh đã nối hay chưa; một ô thuộc ai. Bàn hiện tại mỗi ô giữ tối đa
   một quân đặt, còn biến trạng thái chỉ là vô hướng (toàn cục hoặc theo người chơi), không đánh chỉ số được bằng một
   biểu thức (ví dụ "hố mà hạt cuối rơi vào").
2. **Vòng lặp.** Rải `k` hạt là lặp `k` lần; rải tiếp ở Ô ăn quan là lặp tới khi gặp điều kiện dừng; dồn hạt cuối
   ván hay kiểm ô vừa khép là duyệt một dãy ô. `for_each_player` (ADR 0007) chỉ lặp theo ghế.
3. **Số học vòng.** Đi quanh một vòng ô theo cả hai chiều cần phép chia lấy dư không âm.

Ràng buộc chung (CLAUDE.md): khai báo, tất định, chỉ số nguyên, không duyệt `HashMap`/`HashSet`, mọi vòng lặp có chặn
trên rõ ràng, không có dòng Rust riêng cho game nào.

## Quyết định

### 1. Primitive mới (cộng thêm; spec cũ, mã băm và JSON trạng thái của game cũ không đổi)

| Phần | JSON | Ý nghĩa |
| --- | --- | --- |
| Biến mảng | `{"name", "scope": "global", "init", "size", "init_at"?: [{index, value}]}` | `size` phần tử nguyên (hằng, `1..=4096`), mọi phần tử bắt đầu bằng `init`, rồi áp `init_at` theo thứ tự. Chỉ cho `global` |
| Đọc phần tử | `{"var": "board", "index": IntExpr}` | ngoài `0..size` là lỗi luật |
| Ghi phần tử | `set_var` / `add_var` có thêm `"index"` | như trên |
| `IntExpr` | `{"sum": {"var", "from", "to"}}` | tổng các phần tử `from..=to` của một mảng (`0` khi `from > to`) |
| | `{"mod": [a, b]}` | `a.rem_euclid(b)`, luôn trong `0..b`; `b <= 0` là lỗi luật |
| | `{"div": [a, b]}` | `a.div_euclid(b)`; `b <= 0` là lỗi luật |
| `Effect` | `{"repeat": {"times", "do": [..]}}` | chạy `do` đúng `times` lần (tính một lần lúc vào vòng; `<= 0` thì không chạy) |
| | `{"for_range": {"var", "from", "to", "do": [..]}}` | gán biến vô hướng toàn cục `var` lần lượt `from..=to` (cận tính một lần) rồi chạy `do` |
| | `{"while": {"cond", "max", "do": [..]}}` | chạy `do` khi `cond` còn đúng, **tối đa `max` vòng** (`max` là hằng viết trong spec, `1..=65536`) |

Quy tắc kiểm khi nạp spec: mảng phải có `index`, biến vô hướng không được có `index`; `sum` chỉ nhận mảng; biến lặp
của `for_range` phải là vô hướng toàn cục; xúc xắc không gieo vào mảng; `while.max` trong khoảng cho phép; `init_at`
cần `size` và chỉ số trong khoảng. Các vòng lặp lồng nhau được.

**Chặn trên.** Mỗi vòng có giới hạn riêng: `repeat` và `for_range` quá `MAX_LOOP_ITERATIONS = 65536` vòng là lỗi luật
(lỗi của spec, không phải nước đi sai), `while` dừng sau `max` vòng kể cả khi điều kiện còn đúng. Vì độ sâu lồng bị
chặn bởi kích thước spec, tổng số bước của một nước đi luôn hữu hạn và biết trước. Vòng nào cũng dừng ngay khi ván kết
thúc (`end_game`), giống danh sách hiệu ứng thường.

**Tất định.** Mảng nằm trong vector biến của `State` (sau các biến theo người chơi, theo thứ tự khai báo); không có
cấu trúc băm nào; thứ tự duyệt luôn tăng dần.

### 2. Hình JSON của `State`

`vars` có thêm khoá `arrays` (bị bỏ khi game không có mảng, nên JSON của caro, cá ngựa, Mùa vụ giữ nguyên):

```json
{
  "vars": {
    "global": {"pos": 6, "hand": 0, "i": 0},
    "per_player": {},
    "arrays": {"board": [4, 4, 0, 5, 5, 5, 1, 4, 4, 4, 4, 4, 4, 0]}
  }
}
```

`State::from_json` kiểm đủ mảng, đúng độ dài, không thừa khoá. Hình `Move` không đổi.

### 3. Ba game (chỉ là dữ liệu)

Cả ba: 2 người, `returns` 1 / -1 / 0 (như caro), bàn kiểu `graph` chỉ để ghi số ô và nhãn; trạng thái chơi nằm trong
mảng. Luật diễn đạt bằng lời của dự án.

**Kalah** (`games/kalah`, tham số `pits` 1–12 mặc định 6, `seeds` 1–12 mặc định 4; preset `chuan`, `3-hat`, `6-hat`).
Mảng `board` dài `2·pits + 2`: ghế 0 có hố `0..pits-1` và kho `pits`; ghế 1 có hố `pits+1..2·pits` và kho `2·pits+1`;
rải theo chiều tăng chỉ số (vòng). Hố đối diện của hố `i` là `2·pits − i`. Nước đi `sow {pit}` với `pit` tính từ hố
đầu phía mình theo chiều rải. Luật chọn: bỏ qua kho đối thủ; rải vòng thì rải cả vào hố xuất phát; hạt cuối vào kho
mình thì đi thêm lượt; hạt cuối vào hố trống phía mình **và hố đối diện có hạt** thì ăn cả hai vào kho; sau mỗi nước,
nếu một bên hết hạt thì mỗi bên dồn hạt phía mình vào kho mình và ván kết thúc; kho nhiều hơn thắng, bằng thì hoà.

**Ô ăn quan** (`games/o-an-quan`). Bộ luật cụ thể dự án chọn (một trong nhiều bộ luật dân gian):

- Mảng `cells` 12 ô theo vòng: ô 0 và 6 là ô quan, ô 1–5 của ghế 0, ô 7–11 của ghế 1. Mảng `quan` 12 phần tử, chỉ ô 0
  và 6 có thể là 1 (quan còn trên bàn). Mỗi ô dân 5 dân (`dan_per_cell`), ô quan 0 dân + 1 quan.
- Nước đi `sow {cell, dir}`: `cell` 0..4 là ô dân phía mình (theo chiều tăng chỉ số), `dir` = 1 (chiều tăng chỉ số) hoặc
  −1. Không bốc ô quan.
- Rải mỗi ô một dân, kể cả ô quan. Rải xong xét ô kế tiếp theo hướng rải: ô dân còn quân → bốc rải tiếp; ô quan còn
  quân → dừng lượt; ô trống → nếu ô sau nó có quân thì ăn hết (dân và quan), rồi lặp lại "một ô trống rồi một ô có
  quân" để ăn liên tiếp; gặp hai ô trống liền hoặc một ô có quân thì dừng.
- **Quan non**: ô quan còn quan mà có ít hơn `quan_non` dân (mặc định 5) thì chưa được ăn; chuỗi ăn dừng ở đó.
  `quan_non = 0` bỏ luật này (preset `khong-quan-non`).
- **Quy đổi**: một quan bằng `quan_value` dân (mặc định 10). Tổng điểm của ván chuẩn là 50 + 2·10 = 70.
- **Rải lại khi hết dân bên mình**: kiểm ngay khi chuyển lượt. Người sắp đi mà 5 ô phía mình trống thì đặt một dân vào
  từng ô, lấy từ số dân đã ăn; thiếu thì vay đối thủ (ghi nợ `debt`). Nếu cả hai bên cộng lại không còn dân nào để
  rải thì ván kết thúc. Quan đã ăn không đổi ra dân để rải.
- **Kết thúc**: khi cả hai ô quan không còn quân (không quan, không dân), hoặc khi đủ `max_turns` lượt (mặc định 300;
  bảo đảm ván hữu hạn). Mỗi bên nhận dân còn trên phía mình; dân còn trong ô quan (chỉ có thể xảy ra khi hết lượt hoặc
  không rải lại được) không tính cho ai; nợ được trả. Điểm = dân + `quan_value` × số quan; nhiều hơn thắng, bằng thì hoà.
- Rải tiếp dùng `while` với `max` 1000 lần bốc mỗi lượt; đo 120.000 ván ngẫu nhiên (nhiều bộ tham số), nhiều nhất là
  33 lần bốc trong một lượt và 181 lượt một ván, nên cả hai chặn chỉ là bảo hiểm.

**Dots and Boxes** (`games/dots-and-boxes`, tên hiển thị "Nối điểm tạo ô"; tham số `rows`, `cols` 1–8 ô, mặc định
3×3; preset `chuan`, `2x2`, `5x5`). Mảng `edges` dài `(rows+1)·cols + rows·(cols+1)`: cạnh ngang (hàng `r`, cột `c`)
là `r·cols + c`, cạnh dọc (hàng `r`, cột `c`) là `(rows+1)·cols + r·(cols+1) + c`; giá trị 0 = chưa nối, `ghế + 1` =
người nối. Mảng `boxes` dài `rows·cols`: 0 = chưa ai giành, `ghế + 1` = chủ ô. Ô `b` (hàng `b div cols`) có các cạnh
`b`, `b + cols`, `H + b + b div cols` và cạnh đó `+ 1` (`H` = số cạnh ngang). Sau mỗi nét, `for_range` duyệt mọi ô:
ô chưa có chủ mà đủ bốn cạnh thì thuộc người vừa đi; khép được ít nhất một ô thì đi tiếp. Nối hết cạnh thì kết thúc.

### 4. Kiểm thử

- `games/<id>/<id>.ref.json`: bộ test tham chiếu viết tay cho game gốc (cùng khung `gm reftest`; `variant` = `base` =
  id game): đi thêm lượt, ăn hố đối diện và trường hợp không ăn, bỏ qua kho đối thủ, dồn hạt và kết thúc, hoà; rải tiếp,
  ăn qua ô trống, quan non, gặp ô quan thì dừng; khép ô đi tiếp, một nét khép hai ô, kết thúc, hoà.
- `crates/gm-core/tests/sowing_reference.rs`: thế cờ dựng sẵn cho ăn liên tiếp (cả ô quan), rải lại bằng quân đã ăn,
  vay quân, trả nợ cuối ván, không rải lại được, giới hạn lượt; property test (bảo toàn số hạt/quân, ván luôn kết
  thúc, kết quả khớp điểm, phát lại và GMN1 khứ hồi, JSON trạng thái khứ hồi); test cho từng primitive và lỗi nạp/chạy.
- Bot ngẫu nhiên và MCTS chạy được (`gm report`, tool `suggest_move` của MCP). `mcts:100` thắng bot ngẫu nhiên 100%
  ở Kalah và Ô ăn quan, 92% ở Dots and Boxes 3×3 (100 ván mỗi game, seed 7).

### 5. Phả hệ

`kalah`, `o-an-quan`, `dots-and-boxes` chuyển từ mục họ game không có luật (`games/families.json`) thành spec; id
giữ nguyên nên liên kết ngoài (`games/links.json`) và bản dịch tên trên web vẫn dùng được. Kalah và Ô ăn quan là
`variant_of: mancala`; Dots and Boxes là gốc mới.

## Phương án đã loại

- **Đặt số hạt lên bàn** (mỗi ô một bộ đếm thay cho quân): đổi nghĩa `cell_empty`, `place`, `board_full` và hình
  `board.cells` mà web, Worker, MCP đang đọc. Mảng biến là phần cộng thêm, không đụng tới những thứ đó.
- **Mảng theo người chơi** (`per_player` + `size`): chưa game nào cần; để dành, lúc đó thêm vào cùng chỗ.
- **Vòng `while` không chặn, chỉ dựa vào luật để dừng**: không chứng minh được với mọi spec (nhất là spec do LLM sinh ở
  GĐ2). Bắt buộc viết `max` làm giới hạn hiện ra trong dữ liệu.
- **Lỗi khi `while` chạm `max`**: một nước hợp lệ trong `legal_moves` sẽ bị `apply` từ chối, làm bot dừng. Dừng
  vòng là hành vi rõ ràng, tất định; spec tự chọn `max` đủ lớn.
- **Biến lặp ẩn (không khai báo)**: gọn hơn nhưng phải thêm phạm vi tên cho biểu thức. Dùng biến trạng thái có sẵn
  thì không cần cơ chế mới, và giá trị cuối cùng hiện trong JSON trạng thái (dễ gỡ lỗi).
