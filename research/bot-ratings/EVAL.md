# Kế hoạch đánh giá bot theo mức độ

Đánh giá đi từ game nhỏ tới game khó. Bậc sau chỉ chạy khi bậc trước đạt, vì lỗi ở engine, bot hay cách đo lộ ra ở game
nhỏ với chi phí thấp hơn nhiều. Cách chạy và cách tính điểm ở [README.md](README.md); các cặp đấu ở
[plan.json](plan.json).

## Câu hỏi của mỗi bậc

Với mỗi thang điểm, trả lời theo thứ tự:

1. **Đúng:** ván luôn kết thúc; tỉ lệ ván chạm giới hạn nước là bao nhiêu.
2. **Hơn ngẫu nhiên:** Dễ thắng rõ bot ngẫu nhiên (cận dưới khoảng tin cậy 95% của điểm số trên 50%), ở cả hai ghế.
3. **Các mức tách nhau:** Trung bình hơn Dễ, Khó hơn Trung bình, khoảng tin cậy không chứa 50%.
4. **Hàm đánh giá có ích:** ở cùng số mô phỏng, `guided` không thua `mcts`.
5. **Dùng được trên web:** p90 thời gian mỗi nước không quá 10 giây.

Một game không đạt ở mục 2 tới 4 thì sửa bot (`bot.json` hoặc số mô phỏng), đăng ký **phiên bản mới** trong
`games/bots.json` rồi đấu lại phiên bản đó. Không sửa cấu hình của phiên bản đã đo. Sửa `bot.json` thì mọi
kết quả của thang game đó được tính lại từ đầu.

## Các bậc

| Bậc | Đặc điểm | Thang (`GAME` của job) | Điều kiện qua bậc ngoài năm câu hỏi |
| --- | --- | --- | --- |
| 1 | Rất nhỏ, có đáp án để đối chiếu | `tictactoe`, `tictactoe-misere`, `tictactoe-no-diagonal`, `tictactoe-center-first`, `nim` | Mức Khó gần như không thua ở tic-tac-toe; ở Nim bên có nước thắng theo lý thuyết thì thắng |
| 2 | Nhỏ, thông tin đầy đủ | `gravity-four`, `kalah`, `o-an-quan`, `congkak`, `oware`, `dots-and-boxes`, `co-ganh`, `alquerque`, `fox-and-hounds` | Mỗi bot đã đăng ký đạt trạng thái "đã xếp hạng" |
| 3 | Có may rủi | `ludo`, `royal-game-of-ur`, `harvest` | Đủ ván để khoảng tin cậy tách được các mức; may rủi cần nhiều ván hơn bậc 2 |
| 4 | Cỡ vừa, hoặc hai bên không cân | `gomoku`, `gomoku-exact`, `reversi`, `nine-mens-morris`, `draughts`, `breakthrough`, `fanorona`, `bagh-chal`, `fox-and-geese` | Game hai bên không cân: đấu theo cặp đổi ghế, báo điểm riêng từng ghế |
| 5 | Bàn lớn hoặc nhánh rộng | `caro-19`, `chess`, `xiangqi`, `shatranj`, `makruk`, `tafl` | Báo tỉ lệ ván chạm giới hạn nước; nhiều ván bỏ dở thì chưa dùng điểm để chỉnh mức |

Không đo `snakes-and-ladders` và `game-of-the-goose`: người chơi chỉ gieo xúc xắc nên các mức bot chơi giống nhau.

Chỗ cần xem trước khi đọc điểm:

- `fox-and-geese`: bot còn yếu khi cầm ngỗng, nhiều khả năng trượt câu hỏi 3 ở ghế này.
- `bagh-chal`, `tafl`: ván ngẫu nhiên lệch hẳn một phía, nên chỉ nhìn điểm chung sẽ che mất bot yếu ở phía kia.
- `tafl`: mức Khó đang tắt trên web vì thời gian ước lượng; đo p90 thật để quyết định lại.

## Chia job

Mỗi job một game, chạy độc lập trên Kaggle, Colab hoặc máy riêng, không dùng Output của job khác làm Input: đặt `GAME`
trong [kaggle.ipynb](kaggle.ipynb) rồi chạy. Game bậc 5 chạy cùng một `GAME` ở nhiều phiên; máy chủ không giao trùng ván.
Các job cùng bậc chạy song song được. Thời gian của từng job chưa đo cho các game mới; số ván cần đấu và tiến độ hiện ở
trang quản trị.

Máy riêng:

```sh
GM_API_KEY=... python3 research/bot-ratings/run.py --only nim --dispatch --upload --hours 10
```
