# ADR 0012: Bốn game chỉ bằng spec: Cờ gánh, Oware, Đột phá, Cáo và chó săn

- Trạng thái: chấp nhận (GĐ2)
- Ngày: 2026-12-22
- Phạm vi: `games/co-ganh`, `games/oware`, `games/breakthrough`, `games/fox-and-hounds`, danh sách game đi kèm
  (`crates/gm-core/src/builtin_games.rs`), `games/families.json`, `games/links.json`
- Dùng primitive của ADR 0002, 0008, 0009; không thêm primitive nào

## Bối cảnh

Tiêu chí của lộ trình là thêm game mới chỉ bằng dữ liệu, không sửa lõi engine. ADR 0008 và 0009 đã thêm mảng, vòng lặp
có chặn, hướng, đổi chủ quân và lịch sử thế cờ. ADR này kiểm tiêu chí đó bằng bốn game hai người có cách chơi khác nhau
và ghi lại hợp đồng dữ liệu cho người làm giao diện.

## Quyết định

Cả bốn game biểu đạt được bằng primitive có sẵn. Phần Rust duy nhất thay đổi là danh sách spec đi kèm và test.
Cả bốn: 2 người, `returns` 1 / -1 / 0, luật diễn đạt bằng lời của dự án.

### 1. Cờ gánh (`games/co-ganh`)

Bàn đồ thị 25 điểm, điểm = hàng × 5 + cột. Mọi điểm nối ngang và dọc; điểm có hàng + cột chẵn nối thêm đường chéo.

```text
 0---1---2---3---4        x x x x x
 | \ | / | \ | / |        x . . . x
 5---6---7---8---9        o . . . x
 | / | \ | / | \ |        o . . . o
10--11--12--13--14        o o o o o
 | \ | / | \ | / |
15--16--17--18--19        x = ghế 0 (đi trước)
 | / | \ | / | \ |        o = ghế 1
20--21--22--23--24
```

- **Hành động** `move {from, dir}`. `dir`: 0 = phải, 1 = xuống, 2 = xuống phải, 3 = xuống trái, 4 = trái, 5 = lên,
  6 = lên trái, 7 = lên phải.
- **Pha** `main` (tự do) và `forced` (phải gánh vào một điểm vừa mở).
- **Biến cho giao diện**: mảng `open[25]`, 1 ở điểm mà người tới lượt buộc phải chọn; `flips` = số quân vừa đổi màu;
  `quiet` = số nước liền nhau không quân nào đổi màu. `free`, `grew`, `i` là biến tạm, giao diện bỏ qua.
- **Tham số**: `must_open` (0/1, mặc định 1), `quiet_limit` (10–1000, mặc định 100), `max_moves` (20–5000, mặc định
  400). Preset `chuan`, `khong-mo`.

Luật cờ gánh có nhiều dị bản và không có bộ luật chính thức. Các bài phổ biến thống nhất về bàn, 8 quân, gánh và cách
thắng, nhưng nói sơ sài về phần còn lại. Dự án chọn như sau:

| Điểm khác nhau | Lựa chọn | Vì sao |
| --- | --- | --- |
| Xếp quân | Năm quân hàng cuối, hai quân ở hai đầu hàng thứ hai, một quân ở đầu trái hàng giữa (nhìn từ phía mình) | Cách xếp 8 quân được mô tả trong các bài hướng dẫn; hai bên đối xứng qua tâm |
| Đường chéo | Chỉ ở điểm có hàng + cột chẵn | Đúng hình bàn kẻ; quân chỉ đi theo đường kẻ |
| Gánh | Chỉ xảy ra khi chủ động đi vào giữa; nhiều đường cùng lúc được | Các nguồn thống nhất ("chầu 4", "chầu 6") |
| Chẹt (vây) | Xét **cả nhóm** quân nối nhau theo đường kẻ, sau khi gánh | Nhiều bài chỉ tả một quân. Nếu xét từng quân thì ngay thế mở đầu quân ở góc đã bị chẹt |
| Quân của người vừa đi hết đường | Không đổi màu | Chỉ người vừa đi được gánh hoặc chẹt |
| Mở | Chỉ chỗ gánh **mới xuất hiện** sau nước của đối thủ và đi vào được ngay mới bắt buộc; có nhiều chỗ thì được chọn | Các nguồn nói đối phương "bắt buộc phải gánh" khi bị mở nhưng không định nghĩa rõ |
| Hoà | Thế cờ lặp lần thứ ba, đủ `quiet_limit`, hoặc đủ `max_moves` | Các nguồn không nêu; cần để ván hữu hạn |

Phần giản lược: không có bản 10 quân mỗi bên, và không có hình phạt khi quên gánh (engine không cho đi nước khác).

Nguồn đối chiếu: bài "Cờ gánh" trên Wikipedia tiếng Việt, các trang hướng dẫn phổ thông tìm được qua công cụ tìm kiếm
(chỉ đọc được phần trích), và đặc tả của một phần mềm nguồn mở có luật mở theo kiểu so sánh trước và sau nước đi
(`tunv87/familygame` trên GitHub).

**Lặp thế cờ.** Khoá thế cờ gồm cả pha nhưng không gồm mảng `open`. Điều này không gây nhầm: ở pha `main` mọi `open` đều
bằng 0, còn sau pha `forced` chắc chắn có quân đổi màu nên lịch sử bị xoá.

### 2. Oware (`games/oware`)

Mảng `board` 12 hố theo vòng rải (ngược chiều kim đồng hồ): ghế 0 có hố 0–5, ghế 1 có hố 6–11. Hạt ăn được nằm ở biến
theo người chơi `score`, không nằm trên vòng rải.

```text
11 10  9  8  7  6     ghế 1
 0  1  2  3  4  5     ghế 0
```

- **Hành động** `sow {pit}`, `pit` 0–5 tính từ hố đầu phía mình theo chiều rải (hố trên mảng = 6 × ghế + `pit`).
- **Biến cho giao diện**: `board`, `score`, `pos` (hố nhận hạt cuối), `gain` (số hạt vừa ăn), `quiet`. `hand`, `k`, `i`
  là biến tạm.
- **Tham số**: `grand_slam` (0/1, mặc định 0), `quiet_limit` (10–1000, mặc định 100). Preset `chuan`, `an-sach`.

Luật theo kiểu Abapa: bỏ qua hố xuất phát kể cả khi rải hơn một vòng; ăn 2 hoặc 3 hạt dồn ngược trong hàng đối thủ; đối
thủ hết hạt thì phải đi nước đưa hạt sang nếu có. Hai chỗ các bộ luật khác nhau:

- **Ăn sạch (grand slam)**: mặc định nước đó hợp lệ nhưng không ăn hạt nào, là lựa chọn thường gặp ở giải đấu.
  `grand_slam = 1` cho ăn hết. Hai lựa chọn khác (cấm nước đó, hoặc trao số hạt còn lại cho đối thủ) không có trong spec.
- **Ván quẩn**: ngoài đời hai người tự thoả thuận dừng. Spec dừng sau `quiet_limit` nước không ăn; mỗi bên nhận hạt phía
  mình. Khi không nuôi được đối thủ cũng kết thúc theo cách đó.

### 3. Đột phá (`games/breakthrough`)

Bàn lưới 8×8, ô = hàng × 8 + cột. Ghế 0 (Đen) ở hàng 0–1, đi trước và đi xuống; ghế 1 (Trắng) ở hàng 6–7.

- **Hành động** `move {from, dir}`. Đen dùng 0 = xuống trái, 1 = xuống thẳng, 2 = xuống phải; Trắng dùng 3 = lên phải,
  4 = lên thẳng, 5 = lên trái. Ăn quân là cùng hành động đó khi đi chéo vào ô có quân đối thủ. Không có biến nào.
- **Bàn 6×6** là biến thể cấu trúc `games/breakthrough/variants/breakthrough-6x6.json`, không phải preset: danh sách ô
  trong `components.setup` có độ dài cố định nên số quân không phụ thuộc tham số được. Luật trong spec gốc không ghi cứng
  cỡ bàn, vì vậy biến thể chỉ đổi số hàng, số cột và hai danh sách ô.

### 4. Cáo và chó săn (`games/fox-and-hounds`)

Bàn lưới 8×8, chơi trên ô có hàng + cột lẻ, cách đánh số và số hướng giống Cờ đam (ADR 0009). Quân `fox` của ghế 0 ở hàng
7, đi trước; bốn quân `hound` của ghế 1 ở ô 1, 3, 5, 7.

- **Hành động** `move {from, dir}`: 0 = xuống phải, 1 = xuống trái, 2 = lên trái, 3 = lên phải; chó chỉ có 0 và 1.
- **Tham số** `fox_start` (0–3, mặc định 2): cáo xuất phát ở ô 56 + 2 × `fox_start`. Không có biến nào.
- Cáo thắng khi tới hàng 0 hoặc khi chó hết nước; chó thắng khi cáo hết nước. Giản lược: khi cáo đã vượt qua mọi con chó,
  ván vẫn đi tiếp tới khi cáo chạm hàng trên cùng.
- Hai bên không cân bằng. Duyệt hết cây ván cho thấy nếu cả hai chơi đúng thì chó thắng, với cả bốn ô xuất phát. Hai bot
  ngẫu nhiên thì ngược lại: cáo thắng khoảng 90% (1.000 ván).

### 5. Kiểm thử

- `games/<id>/<id>.ref.json` cho từng game và một bộ cho biến thể 6×6 (`gm reftest`).
- `crates/gm-core/tests/data_only_reference.rs`: mỗi game có một bản cài đặt thứ hai viết thẳng bằng Rust từ lời luật.
  Test chơi song song hai bản, so mọi nước hợp lệ, bàn, điểm và kết quả ở từng bước, và so số nút perft. Thêm thế cờ dựng
  sẵn, bảo toàn số quân và số hạt, ván luôn kết thúc, phát lại và GMN khứ hồi.
- Ván hữu hạn: Cờ gánh nhờ `max_moves`; Oware nhờ `quiet_limit` và tổng 48 hạt; hai game còn lại vì có quân chỉ tiến.

## Phương án đã loại

- **Bắt buộc mọi nước gánh (như ăn quân ở Cờ đam)**: đơn giản hơn, nhưng làm mất ý nghĩa của nước mở và khác các nguồn.
- **Hành động `move {from, to}`**: engine liệt kê tích các miền đối số, nên `from × to` có 625 đến 4096 tổ hợp mỗi thế cờ;
  `from × dir` chỉ có 192 đến 256.
- **Kho hạt nằm trong mảng `board` như Kalah**: hạt không bao giờ được rải vào kho, nên để riêng thì phép tính vòng gọn hơn.
- **Tham số cỡ bàn cho Đột phá**: cần primitive xếp quân theo vùng; chưa đủ lý do khi biến thể cấu trúc đã làm được.
