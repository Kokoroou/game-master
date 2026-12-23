# Báo cáo cân bằng (GĐ1)

Số liệu đo bằng `gm report` (crate `gm-bot`, xem `crates/gm-bot/README.md`) cho caro và cờ cá ngựa. Trang
`/guide/caro` và `/guide/ludo` import các file `.json` ở đây lúc build; không có gì được fetch lúc chạy.

- Sinh tại commit `9460278`. Kết quả tái tạo được trên mọi commit mà spec và bot không đổi (đối chiếu `spec_hash` trong
  từng JSON).
- Seed: `20261219` cho mọi báo cáo.
- Sinh lại tất cả (khoảng 8 phút, máy 4 lõi): `bash research/balance/generate.sh`. Kết quả tất định theo seed,
  không phụ thuộc số luồng (`RAYON_NUM_THREADS`).

| File | Lệnh (rút gọn từ `generate.sh`) | Ván ngẫu nhiên | Ván kỹ năng |
| --- | --- | --- | --- |
| `mnk-tictactoe` | `--game mnk --preset tictactoe --players 2 --skill-bot medium` | 5.000 | 500 |
| `mnk-gomoku-freestyle` | `--game mnk --preset gomoku-freestyle --players 2 --skill-bot easy` | 2.000 | 100 |
| `mnk-caro-19` | `--game mnk --preset caro-19 --players 2 --skill-bot easy` | 2.000 | 60 |
| `ludo-dan-gian-2/3/4` | `--game ludo --preset dan-gian --players 2/3/4 --skill-bot easy` | 3.000 | 100 |
| `ludo-nhay-qua-o-an-toan-4` | `--game ludo --preset nhay-qua-o-an-toan --players 4 --skill-bot easy` | 3.000 | 100 |
| `ludo-nhanh-2-ngua-2` | `--game ludo --preset nhanh-2-ngua --players 2 --skill-bot easy` | 3.000 | 100 |
| `harvest-chuan-2/3/4` | `--game harvest --preset chuan --players 2/3/4 --skill-bot easy` (GĐ2, game Mùa vụ) | 3.000 | 200 |

Mỗi lệnh đầy đủ có dạng `target/release/gm report --game G --preset P --players N --games A --skill-games B
--skill-bot BOT --seed 20261219 --format both --out docs/research/balance/<tên>` và ghi ra `<tên>.json` cùng `<tên>.md`.

Điểm Elo của bot chỉ dành cho quản trị viên nên không công bố ở đây: [`research/balance/generate.sh`](../../../research/balance/generate.sh) chạy `strip_elo.py` sau khi sinh. Báo cáo
chép từ nơi khác (ví dụ Output của Kaggle) thì chạy `python3 research/balance/strip_elo.py` trước khi commit.

## Cách đọc và giới hạn

- "Lợi thế đi trước" đo khi mọi ghế là bot **ngẫu nhiên**. Với caro nó phản ánh may rủi, không phải lợi thế khi chơi
  tốt (đã chứng minh có lợi thế ở gomoku tự do 15×15); đừng dùng để kết luận về người chơi giỏi.
- Phần "kỹ năng" dùng `mcts:100` (easy) hoặc `mcts:1000` (medium, chỉ 3×3): yếu so với giới hạn của game, nên chỉ là
  cận dưới của vai trò kỹ năng. Số ván kỹ năng ít (60–500) nên khoảng tin cậy rộng hơn hẳn phần ván ngẫu nhiên.
- Khoảng tin cậy là Wilson 95%. Số "nước" là số lượt đi của tất cả người chơi cộng lại (kèm lần gieo xúc xắc tính riêng).
