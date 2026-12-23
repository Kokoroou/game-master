# Xếp hạng bot

Mỗi bot có Elo và điểm OpenSkill, đo bằng cách cho các bot đấu với nhau. Bảng số ở [ratings.md](ratings.md); trang quản trị đọc
[ratings.json](ratings.json), hoặc bản admin tải lên nếu có.

## Tên, phiên bản, tag

[`games/bots.json`](../../../games/bots.json) ghi các bot của từng game. Tên là `<tên game tiếng Anh> GM Bot <phiên bản>`,
ví dụ "Chess GM Bot 2.2".

- Số major là thuật toán, giống nhau ở mọi game: `0` ngẫu nhiên, `1` MCTS (`mcts:N`), `2` tìm kiếm có hàm đánh giá
  (`guided:N`). Thuật toán mới lấy major kế tiếp.

- Một phiên bản luôn là một cấu hình (`random`, `mcts:N`, `guided:N`). Cấu hình mới lấy số kế tiếp, không dùng lại số cũ.
- Trang quản trị chọn phiên bản cho từng mức trên web; muốn có cấu hình khác thì thêm bot vào file này.
- Tag cho biết bot đang được dùng ở đâu, và chuyển sang bot khác được: `easy`, `medium`, `hard` là mức trên web, `released`
  là bot của API. Một bot có thể có nhiều tag. API hiện chỉ gợi ý nước ngẫu nhiên, nên `released` nằm ở 0.1 của các game API
  hỗ trợ.

## Cách đo

- Mỗi game một thang riêng, bot ngẫu nhiên (0.1) cố định ở 1000. Elo của hai game khác nhau không so được với nhau.
- Mỗi thang là game hai người với một bộ luật (cột `preset`); Elo không áp dụng cho cỡ bàn hoặc luật khác.
- [plan.json](plan.json) ghi các cặp đấu và số ván. Hai bot đổi ghế sau mỗi ván. Ngoài các phiên bản đã đặt tên còn có vài
  bot trung gian (ví dụ `guided:10`) để nối các mức cách nhau quá xa.
- Elo khớp bằng mô hình Bradley–Terry trên mọi cặp của thang; hoà tính nửa điểm. Mỗi cặp đã đấu được cộng một ván hoà ảo
  để phép khớp luôn có nghiệm, nên khi ít ván Elo bị kéo nhẹ về gần nhau.
- Khoảng tin cậy 95% lấy từ thông tin Fisher. Nó chỉ tính sai số do số ván, và giả định Elo cộng dồn được qua các bước.
- "≥": ở một bước của thang, bot mạnh hơn thắng 100% số ván, nên không có cận trên; con số là cận dưới của khoảng 95%.
- "chưa đo": chưa nối được bot đó với bot ngẫu nhiên qua các cặp có ít nhất 20 ván. Cặp ít ván hơn vẫn nằm trong bảng kết
  quả nhưng không dùng để tính.

## OpenSkill và trạng thái

Cạnh Elo, mỗi bot có điểm OpenSkill Plackett-Luce (`mu`, `sigma`, khởi đầu 25 và 25/3, `tau = 0`). Bảng sắp theo
`ordinal = mu - 3·sigma`. Bot ngẫu nhiên không bị ghim mốc như ở Elo. Kết quả phụ thuộc thứ tự ván, nên ván được nạp theo
thứ tự cố định (số thứ tự ván, rồi cặp bot): cùng kết quả thì ra cùng số trên mọi máy.

| Trạng thái | Số ván | Đối thủ | Ván mỗi ghế |
| --- | --- | --- | --- |
| Chưa xếp hạng | dưới 40 | | |
| Tạm tính | từ 40 | ≥ 5 | ≥ 20 |
| Đã xếp hạng | từ 100 | ≥ 10 | ≥ 50 nếu đi trước có lợi thế |
| Đã xác lập | từ 200, `sigma` ≤ 2 | ≥ 10 | như trên |

**Lợi thế đi trước** của mỗi thang đo trên các ván không có bot ngẫu nhiên (cần ít nhất 40 ván): điểm của ghế đi trước lệch
khỏi 50% tối đa 3 điểm % là cân bằng, tới 15 là lợi nhẹ, tới 40 là lợi lớn, hơn nữa là gần như chắc thắng. Hai loại sau
được đấu theo cặp: hai ván đổi ghế (số thứ tự `2k` và `2k + 1`) tính thành một trận, bên nhiều điểm hơn thắng.

## Thời gian mỗi nước

Mỗi lần chạy ghi một biểu đồ tần suất thời gian đi nước cho từng bot (`timing`, ô theo thang log), từ đó lấy trung vị và
p90. Trước khi đấu, chương trình chạy một bài đo ngắn trên mọi luồng và quy thời gian về máy chuẩn (hệ số `speed`). Thời
gian không ảnh hưởng kết quả đấu hay điểm. Đây là thời gian của bản native, không phải trong trình duyệt.

## Thang của một dòng game

Trong [plan.json](plan.json), thang có `line` thuộc một dòng game được đánh giá cùng nhau. Dòng `tictactoe` gồm mọi biến
thể của cờ m,n,k: tic-tac-toe (thường, misère, không chéo, mở ở tâm), thả 4 quân, gomoku (tự do, đúng 5 quân) và caro 19×19.

- `round_robin`: mọi cặp của danh sách bot, mỗi cặp `games` ván; `games_with` giảm số ván cho cặp có bot chậm. Mỗi bot đã
  đăng ký gặp ít nhất 10 đối thủ, đủ để đạt "đã xếp hạng".
- `pairs`: cặp đấu kê riêng (số ván khác), không lặp lại trong `round_robin`.
- `report`: báo cáo cân bằng chạy kèm khi đánh giá cả dòng.

Thêm một dòng game mới: đăng ký thang trong `games/bots.json` rồi thêm các thang đó vào `plan.json` với cùng một `line`.

## Chạy lại hoặc đấu thêm

```sh
cargo run --release -p gm-cli -- ratings                    # đấu tiếp các ván còn thiếu trong plan.json
cargo run --release -p gm-cli -- ratings --only chess --time-limit 3600
cargo run --release -p gm-cli -- ratings --out part1 --shard 1/4       # chia cho 4 máy: 1/4 … 4/4
cargo run --release -p gm-cli -- ratings --merge part1.json,part2.json,part3.json,part4.json --no-play
```

Kết quả từng ván được lưu trong `ratings.json` (`results`: `a`/`b` thắng, `d` hoà, `t` chạm giới hạn nước, `-` chưa đấu),
ghi ra mỗi 30 giây, nên ngắt giữa chừng thì chạy lại lệnh cũ là tiếp tục. Mỗi ván có seed riêng suy từ seed của kế hoạch, thang,
hai bot và số thứ tự: đấu ở máy nào, theo thứ tự nào, bao nhiêu luồng cũng ra cùng kết quả. Riêng `--time-limit` quyết định
đấu được bao nhiêu ván.

## Chạy trên Kaggle

Engine và bot là Rust chạy bằng CPU, **GPU không làm nhanh hơn**: dùng notebook CPU (Accelerator: None).

1. Tải [kaggle.ipynb](kaggle.ipynb) lên Kaggle, bật Internet.
2. Tạo khoá API bằng tài khoản admin, lưu vào Add-ons → Secrets với tên `GM_API_KEY` và gắn vào notebook.
3. Save Version → Save & Run All. Chưa xong thì thêm Output của lần trước làm Input rồi chạy lại.

Hết `HOURS` thì script không nhận ván mới, đợi các ván đang dở, rồi vẫn gói Output và tải lên phần đã đấu. Muốn đấu một
game thì đặt `GAME` trong notebook (hoặc `--only caro-19`), khi đó chỉ sinh báo cáo cân bằng của game ấy.

Notebook gọi [run.py](run.py), chạy được trên máy bất kỳ có Rust và Python 3 (đặt khoá trong biến môi trường `GM_API_KEY`).
Khoá không bị in ra hay ghi vào file. Máy chủ chỉ nhận khoá của tài khoản admin (`POST /api/admin/bot-ratings`).

```sh
python3 docs/research/bot-ratings/run.py --line tictactoe --hours 10 --upload
```

Kết quả trong thư mục `--out` (kèm bản nén `.tar.gz`):

| File | Nội dung |
| --- | --- |
| `bot-ratings.json`, `.md` | Xếp hạng và kết quả từng ván; chép đè lên `ratings.json`, `ratings.md` ở đây để công bố |
| `balance/<game>-<preset>.json`, `.md` | Báo cáo cân bằng; chép vào [docs/research/balance](../balance/) để công bố |
| `run.txt` | Commit và số CPU của lần chạy |

- Ước tính cho dòng `tictactoe`: khoảng 26 giờ CPU, tức 6 tới 7 giờ trên 4 CPU nhanh; Kaggle có thể chậm hơn và cần lần chạy
  thứ hai. Phần lớn là gomoku và caro 19×19. Ván đầu của mọi cặp được đấu trước, nên dừng sớm vẫn phủ đều.
- Dừng giữa chừng không mất ván đã đấu: file được ghi mỗi 30 giây. Riêng phiên Kaggle bị ngắt đột ngột thì không có Output,
  nên để `HOURS` thấp hơn trần phiên.
- Tải lên lỗi không làm hỏng lần chạy; gửi lại bằng cùng lệnh với `--hours 0`.
- Mã engine hoặc bot đổi giữa hai lần chạy thì cùng seed có thể ra ván khác. Nối tiếp bằng cùng một commit; nếu khác, ván
  đã có được giữ nguyên, chỉ ván còn thiếu được đấu bằng bản mới.
- Toàn bộ kế hoạch (bỏ `--line`): thêm khoảng 8 tới 10 giờ cho các game còn lại, Cờ vua và Cờ tướng chiếm hơn một phần ba.

### Chia việc qua máy chủ

Thêm `--dispatch` (trong notebook: `MODE = '--dispatch'`) để máy chủ giao việc theo lô, thay cho `--shard`:

- Mỗi lô là một dải ván của một cặp bot, cỡ khoảng `--lot-seconds` giây; xong lô nào nộp lô đó. Mất phiên chỉ mất lô đang dở.
- Lô bị khoá 20 phút và được gia hạn khi còn chạy. Muốn lấy lại sớm: nút "Huỷ khoá" ở tab "Lô đấu" của trang quản trị, hoặc
  `run.py --release` (thêm `--worker <tên>` để chỉ huỷ của một máy).
- Máy chủ chỉ giao cho một bản build (engine, bot, luật). Đổi mã thì bấm "Đổi bản build" ở trang quản trị.
- Cuối đợt, mỗi máy gộp kết quả của mọi máy rồi mới tải xếp hạng lên.

## Nhận xét từ lần đo đầu

- Nhiều vòng tìm kiếm hơn không luôn mạnh hơn. Ở Cờ Mill, `guided:300` thua `guided:100` 88 trên 100 ván, và mức Trung bình
  (2.2) đo được thấp hơn mức Dễ (2.1). Ở Ô ăn quan, `guided:1000` thua `guided:300` 138 trên 200 ván.
- Ở Mùa vụ, 5.000 vòng không hơn 1.000 vòng (67 thắng, 83 thua). Tic-tac-toe gần như luôn hoà từ 1.000 vòng trở lên.
