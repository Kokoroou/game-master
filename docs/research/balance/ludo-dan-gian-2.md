# Báo cáo cân bằng v0: Cờ cá ngựa

- Game: `ludo` (bonus_roll_on_capture=0, bonus_roll_on_six=1, enter_on_one=0, exact_finish=1, no_jump=1, pieces=4, safe_cells=0, six_limit=3), 2 người, spec `a8742cce3abf`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

3000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 52.2% (50.4% – 53.9%) |
| 1 | 47.8% (46.1% – 49.6%) |
| Hoà | 0.0% (0.0% – 0.1%) |

Ghế 0 lệch +2.2 điểm % so với phần công bằng 50.0%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 392.66, trung vị 387, p95 492, ngắn nhất 256, dài nhất 762. Kết quả may rủi trung bình 196.65 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 1 bot `random` trong 100 ván (luân phiên ghế).

- Tỉ lệ thắng: 79.0% (70.0% – 85.8%) (phần công bằng 50.0%)
- Hoà: 0.0% (0.0% – 3.7%)
- Elo hơn `random`: +230 (+147 – +313), điểm 0.790 (79 thắng, 0 hoà, 21 thua)
- Độ dài ván: trung bình 376.27, trung vị 370.5, p95 473

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.1%) với bot `random`, 0.0% (0.0% – 3.7%) với `mcts:100`.
