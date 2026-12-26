# ADR 0016: Năm game săn vây chỉ bằng spec: Alquerque, Fanorona, Cáo và ngỗng, Cờ hổ và dê, Tafl

- Trạng thái: chấp nhận
- Ngày: 2026-12-26
- Phạm vi: `games/alquerque`, `games/fanorona`, `games/fox-and-geese`, `games/bagh-chal`, `games/tafl`
- Dùng primitive của ADR 0002, 0008, 0009, 0011; không thêm primitive nào

## Bối cảnh

Năm game này có luật gốc không đầy đủ hoặc nhiều dị bản. ADR ghi lại bản luật đã chọn, những chỗ phải giản lược vì
engine, và hợp đồng dữ liệu cho người làm giao diện. Cả năm: 2 người, `returns` 1 / -1 / 0, luật diễn đạt bằng lời của
dự án, phần Rust duy nhất thay đổi là danh sách spec đi kèm và test.

## Quyết định

Bốn game đầu dùng bàn đồ thị, ô = hàng × số cột + cột. Trên bàn có đường chéo, chỉ điểm có hàng + cột chẵn nối chéo và
`dir` đánh số như Cờ gánh (ADR 0012): 0 = phải, 1 = xuống, 2 = xuống phải, 3 = xuống trái, 4 = trái, 5 = lên,
6 = lên trái, 7 = lên phải.

| Game | Bàn | Ghế 0 (đi trước) | Ghế 1 | Hành động |
| --- | --- | --- | --- | --- |
| `alquerque` | 5×5 điểm | Đen, phía trên | Trắng | `step`, `jump` `{from, dir}` |
| `fanorona` | 5×9 điểm | Trắng, phía dưới | Đen | `step`, `approach`, `withdraw` `{from, dir}`; `stop` |
| `fox-and-geese` | chữ thập 33 điểm trong khung 7×7 | 13 `goose` | `fox` ở điểm 24 | `step`, `jump` `{from, dir}`; `stop` |
| `bagh-chal` | 5×5 điểm | 20 `goat` đặt dần | 4 `tiger` ở bốn góc | `place {cell}`; `step`, `jump` `{from, dir}` |
| `tafl` | lưới 11×11 | 24 `attacker` | 12 `defender`, `king` ở ô 60 | `move {from, to}` |

- **Ăn liên tiếp**: mỗi lần ăn là một nước. Pha `chain` và biến `chain` cho biết quân đang ăn tiếp. Alquerque buộc ăn
  tới khi hết; Fanorona và cáo được `stop`.
- **Alquerque**: luật cổ không ghi đủ, các bản phục dựng khác nhau ở chỗ ai đi trước và có được lùi không; ở đây Đen đi trước, đi mọi hướng.
- **Fanorona**: biến `visited`, `sweep`, `last_dir` giữ luật không quay lại điểm cũ và không đi hai bước liền cùng hướng.
  Luật riêng cho ván sau một trận thua (vela) không có trong spec.
- **Cáo và ngỗng**: `dir` 0 = phải, 1 = xuống, 2 = trái, 3 = lên. Tham số `geese_needed` (mặc định 4): còn ít hơn số ngỗng
  này thì cáo thắng, vì không điểm nào vây kín cáo được bằng ít hơn 4 quân.
- **Cờ hổ và dê**: biến `hand` (dê chờ đặt), `captured` (dê đã bị ăn). Nhiều nơi cấm lặp thế cờ cũ; `repetition` chưa dùng
  được trong `postcondition`, nên thay bằng luật hoà khi lặp ba lần.
- **Tafl**: gần luật Fetlar. Ô góc và ngai trống tính là thù địch; vua bị bắt khi bốn phía là quân công, hoặc ba phía và
  ngai trống. Phe công cũng thắng khi vây kín phe thủ: spec loang từ các quân thủ bằng vòng lặp có chặn và mảng `seen`,
  `stack`. `quiet`, `taken` cho giao diện đọc; các biến khác là biến tạm.
- **Kết thúc**: cả năm hoà khi một thế cờ lặp lần thứ ba, hoặc sau `quiet_limit` nước liền không có tiến triển (60; Cờ hổ
  và dê, Tafl: 100). Vì số quân ăn được, số ngỗng tiến được và số dê đặt được đều có hạn, ván nào cũng kết thúc.

## Kiểm thử

- `games/<id>/<id>.ref.json` cho từng game.
- `crates/gm-core/tests/hunt_capture_reference.rs`: mỗi game có một bản cài đặt thứ hai viết thẳng bằng Rust từ lời luật,
  chơi song song với engine và so số nút perft. Tafl có thêm ván bắt đầu từ thế cờ ngẫu nhiên quanh vua, vì ván ngẫu nhiên
  từ thế mở đầu gần như không bao giờ bắt được vua.

## Số đo ban đầu

2.000 ván ngẫu nhiên mỗi game, tất cả đều kết thúc:

| Game | Ghế 0 thắng | Ghế 1 thắng | Hoà | Số nước trung bình |
| --- | --- | --- | --- | --- |
| Alquerque | 44,4% | 55,1% | 0,5% | 39 |
| Fanorona | 47,7% | 50,2% | 2,0% | 56 |
| Cáo và ngỗng | 0,1% | 42,0% | 58,0% | 207 |
| Cờ hổ và dê | 1,6% | 98,3% | 0,1% | 51 |
| Tafl | 1,0% | 46,0% | 53,0% | 400 |

Hệ số trong `bot.json` mới thử bằng loạt đấu rất ngắn (6 đến 12 ván mỗi cặp), chưa chỉnh. Bot cầm ngỗng còn yếu: ở 300
vòng, bot tự đấu chưa ván nào ngỗng thắng. Sức các mức bot chưa được đo trên thang xếp hạng.

## Hệ quả

- Fanorona vượt trần chi phí chung của bộ kiểm spec (`check_spec`), như Cờ vua, vì `step` hỏi `has_moves` cho từng nước.
  Biến thể tạo từ Fanorona trong Studio dùng trần nới theo game gốc; một spec viết mới giống hệt thì bị từ chối.

## Phương án đã loại

- **Một hành động cho cả chuỗi ăn**: số bước của chuỗi không cố định, không liệt kê thành đối số được.
- **Cáo và ngỗng có đường chéo hoặc 15, 17 ngỗng**: là dị bản, thêm sau bằng spec-diff.
