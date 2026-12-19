# Báo cáo cân bằng v0: Cờ cá ngựa

- Game: `ludo` (bonus_roll_on_capture=0, bonus_roll_on_six=1, enter_on_one=0, exact_finish=1, no_jump=1, pieces=4, safe_cells=0, six_limit=3), 3 người, spec `a8742cce3abf`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

3000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 32.6% (31.0% – 34.3%) |
| 1 | 35.4% (33.7% – 37.2%) |
| 2 | 31.9% (30.3% – 33.6%) |
| Hoà | 0.0% (0.0% – 0.1%) |

Ghế 0 lệch -0.7 điểm % so với phần công bằng 33.3%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 669.2, trung vị 661, p95 859, ngắn nhất 345, dài nhất 1180. Kết quả may rủi trung bình 335.13 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 2 bot `random` trong 100 ván (luân phiên ghế).

- Tỉ lệ thắng: 56.0% (46.2% – 65.3%) (phần công bằng 33.3%)
- Hoà: 0.0% (0.0% – 3.7%)
- Độ dài ván: trung bình 657.29, trung vị 653, p95 835

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.1%) với bot `random`, 0.0% (0.0% – 3.7%) với `mcts:100`.
