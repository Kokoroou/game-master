# Xếp hạng bot

Mỗi bot có Elo và điểm OpenSkill, đo bằng cách cho các bot đấu với nhau. Điểm chỉ dành cho quản trị viên: repo và web không
chứa file kết quả, trang quản trị đọc bản admin đã tải lên máy chủ (`GET /api/admin/bots`).

Thứ tự đánh giá từ game đơn giản tới phức tạp và tiêu chí đạt ở [EVAL.md](EVAL.md).

## Tên, phiên bản, tag

[`games/bots.json`](../../games/bots.json) ghi các bot của từng game. Tên là `<tên game tiếng Anh> GM Bot <phiên bản>`,
ví dụ "Chess GM Bot 11.2".

- Số major là thuật toán, giống nhau ở mọi game, đánh theo năm ra đời (không phải theo độ mạnh). Số minor là cấu hình.

  | Major | Cấu hình | Thuật toán | Mốc |
  | --- | --- | --- | --- |
  | 0 | `random` | Ngẫu nhiên | mốc đối chứng |
  | 1 | `theory` | Lý thuyết (Bouton) | 1901 |
  | 2 | `minimax:N` | Minimax | 1928 |
  | 3 | `greedy` | Tham lam | 1956 |
  | 4 | `alphabeta:N` | Alpha-beta | 1958 |
  | 5 | `retro:N` | Phân tích ngược: giải chính xác phần còn lại của ván | 1965 |
  | 6 | `expectiminimax:N` | Expectiminimax | 1966 |
  | 7 | `td:N:model` | Học TD | 1992 |
  | 8 | `pns:N` | Proof-number search | 1994 |
  | 9 | `mcts:N` | MCTS | 2006 |
  | 10 | `cfr:N:model` | CFR | 2007 |
  | 11 | `guided:N` | MCTS dùng hàm đánh giá | khoảng 2008 |
  | 12 | `alphazero:N:model` | AlphaZero | 2017 |
  | 13 | `nnue:N:model` | Alpha-beta với NNUE | 2018 |
  | 14 | `muzero:N:model` | MuZero | 2019 |

  Đã cài: `random`, `theory`, `greedy`, `alphabeta`, `retro`, `expectiminimax`, `mcts`, `guided`; các mã khác giữ chỗ cho
  thuật toán chưa cài. `N` là ngân sách mỗi nước (vòng hoặc thế cờ), `model` là tên bộ trọng số (đổi trọng số là cấu hình mới).

- Một phiên bản luôn là một cấu hình (`random`, `mcts:N`, `guided:N`, `theory`, `greedy`, `alphabeta:N`,
  `retro:N`, `expectiminimax:N`). Cấu hình mới lấy số kế tiếp, không dùng lại số cũ.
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

Kết quả từng ván được lưu trong `<out>.json` (`results`: `a`/`b` thắng, `d` hoà, `t` chạm giới hạn nước, `-` chưa đấu),
ghi ra mỗi 30 giây, nên ngắt giữa chừng thì chạy lại lệnh cũ là tiếp tục. Mỗi ván có seed riêng suy từ seed của kế hoạch, thang,
hai bot và số thứ tự: đấu ở máy nào, theo thứ tự nào, bao nhiêu luồng cũng ra cùng kết quả. Riêng `--time-limit` quyết định
đấu được bao nhiêu ván.

Không đặt `--out` thì `gm ratings` ghi `ratings.json`, `ratings.md` vào thư mục này. Hai file được `.gitignore`; đừng commit.

## Chạy trên Kaggle, Colab hoặc máy riêng

Engine và bot là Rust chạy bằng CPU, **GPU không làm nhanh hơn**: dùng notebook CPU.

Mỗi job đấu một game và độc lập với các job khác: máy chủ giữ kết quả, giao việc theo lô (`--dispatch`) và nhận từng lô, nên
không cần Output của lần chạy trước làm Input.

1. Tải [kaggle.ipynb](kaggle.ipynb) lên Kaggle hoặc Colab, bật Internet.
2. Tạo khoá API bằng tài khoản admin, lưu vào Secrets của notebook với tên `GM_API_KEY`.
3. Đặt `GAME` (một thang của [plan.json](plan.json)) rồi chạy. Trang quản trị (tab "Lô đấu", hoặc trang của từng game) ghi
   sẵn lệnh, tiến độ và số job nên chạy song song.

Game nặng thì chạy cùng một `GAME` ở nhiều phiên. Máy riêng:

```sh
GM_API_KEY=... python3 research/bot-ratings/run.py --only chess --dispatch --upload --hours 10
```

Trang quản trị ghép xếp hạng theo từng thang, nên job của game này không làm mất số của game khác.

Notebook gọi [run.py](run.py), chạy được trên máy bất kỳ có Rust và Python 3 (đặt khoá trong biến môi trường `GM_API_KEY`).
Khoá không bị in ra hay ghi vào file. Máy chủ chỉ nhận khoá của tài khoản admin (`POST /api/admin/bot-ratings`).

```sh
python3 research/bot-ratings/run.py --line tictactoe --hours 10 --upload
```

Kết quả trong thư mục `--out` (kèm bản nén `.tar.gz`):

| File | Nội dung |
| --- | --- |
| `bot-ratings.json`, `.md` | Xếp hạng và kết quả từng ván; giữ riêng, không đưa vào repo. Chạy tiếp thì cần file này |
| `balance/<game>-<preset>.json`, `.md` | Báo cáo cân bằng; chép vào [docs/research/balance](../../docs/research/balance/) rồi chạy `python3 research/balance/strip_elo.py` để công bố |
| `run.txt` | Commit và số CPU của lần chạy |

- Ước tính cho dòng `tictactoe`: khoảng 26 giờ CPU, tức 6 tới 7 giờ trên 4 CPU nhanh; Kaggle có thể chậm hơn và cần lần chạy
  thứ hai. Phần lớn là gomoku và caro 19×19. Ván đầu của mọi cặp được đấu trước, nên dừng sớm vẫn phủ đều.
- Với `--dispatch`, mỗi lô xong được nộp ngay: phiên bị ngắt đột ngột chỉ mất lô đang dở. Không có `--dispatch` thì phải giữ
  Output để chạy tiếp.
- Tải lên lỗi không làm hỏng lần chạy; gửi lại bằng cùng lệnh với `--hours 0`.
- Mã engine hoặc bot đổi giữa hai lần chạy thì cùng seed có thể ra ván khác. Nối tiếp bằng cùng một commit; nếu khác, ván
  đã có được giữ nguyên, chỉ ván còn thiếu được đấu bằng bản mới.
- Dòng `classic` gồm các game còn lại (`--line classic`), mỗi bot gặp ít nhất 10 đối thủ. Chưa đo thời gian; Cờ vua và
  Cờ tướng là phần nặng nhất.

### Chia việc qua máy chủ

Với `--dispatch` (notebook luôn dùng) máy chủ giao việc theo lô, thay cho `--shard`:

- Mỗi lô là một dải ván của một cặp bot, cỡ khoảng `--lot-seconds` giây; xong lô nào nộp lô đó. Mất phiên chỉ mất lô đang dở.
- Lô bị khoá 20 phút và được gia hạn khi còn chạy. Muốn lấy lại sớm: nút "Huỷ khoá" ở tab "Lô đấu" của trang quản trị, hoặc
  `run.py --release` (thêm `--worker <tên>` để chỉ huỷ của một máy).
- Mỗi thang có mã bản build riêng: engine và bot dùng chung (`crates/gm-core`, `gm-bot`, `gm-cli`, `Cargo.lock`) cộng
  thư mục của game trong `games/`. Máy chủ chỉ giao một thang cho đúng mã đã chốt. Thêm game mới không đụng tới thang
  khác; sửa game đang đấu hoặc mã dùng chung thì bấm "Đổi bản build" ở trang quản trị.
- Kết quả cũ của một thang chỉ bị bỏ khi luật hoặc `bot.json` của game đó đổi. Đổi thuật toán tìm kiếm thì đăng ký phiên
  bản bot mới trong `games/bots.json` với cấu hình khác, nếu không ván cũ và mới bị tính chung.
- Cuối đợt, mỗi máy gộp kết quả của mọi máy rồi mới tải xếp hạng lên.
