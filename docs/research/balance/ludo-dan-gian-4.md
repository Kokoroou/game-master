# Báo cáo cân bằng v0: Cờ cá ngựa

- Game: `ludo` (bonus_roll_on_capture=0, bonus_roll_on_six=1, enter_on_one=0, exact_finish=1, no_jump=1, pieces=4, safe_cells=0, six_limit=3), 4 người, spec `a8742cce3abf`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

3000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 24.2% (22.7% – 25.8%) |
| 1 | 25.5% (23.9% – 27.1%) |
| 2 | 24.9% (23.4% – 26.5%) |
| 3 | 25.4% (23.9% – 27.0%) |
| Hoà | 0.0% (0.0% – 0.1%) |

Ghế 0 lệch -0.8 điểm % so với phần công bằng 25.0%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 1034.86, trung vị 1022.5, p95 1357, ngắn nhất 549, dài nhất 1893. Kết quả may rủi trung bình 518.23 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 3 bot `random` trong 100 ván (luân phiên ghế).

- Tỉ lệ thắng: 37.0% (28.2% – 46.8%) (phần công bằng 25.0%)
- Hoà: 0.0% (0.0% – 3.7%)
- Độ dài ván: trung bình 1041.4, trung vị 1025, p95 1428

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.1%) với bot `random`, 0.0% (0.0% – 3.7%) với `mcts:100`.
