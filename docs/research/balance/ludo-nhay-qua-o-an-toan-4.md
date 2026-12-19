# Báo cáo cân bằng v0: Cờ cá ngựa

- Game: `ludo` (bonus_roll_on_capture=1, bonus_roll_on_six=1, enter_on_one=0, exact_finish=1, no_jump=0, pieces=4, safe_cells=1, six_limit=3), 4 người, spec `62c334ba8d9d`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

3000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 24.4% (22.9% – 25.9%) |
| 1 | 26.7% (25.1% – 28.3%) |
| 2 | 24.3% (22.8% – 25.9%) |
| 3 | 24.6% (23.1% – 26.2%) |
| Hoà | 0.0% (0.0% – 0.1%) |

Ghế 0 lệch -0.6 điểm % so với phần công bằng 25.0%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 782.45, trung vị 771, p95 1007, ngắn nhất 417, dài nhất 1444. Kết quả may rủi trung bình 392.01 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 3 bot `random` trong 100 ván (luân phiên ghế).

- Tỉ lệ thắng: 42.0% (32.8% – 51.8%) (phần công bằng 25.0%)
- Hoà: 0.0% (0.0% – 3.7%)
- Độ dài ván: trung bình 781.73, trung vị 759.5, p95 1009

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.1%) với bot `random`, 0.0% (0.0% – 3.7%) với `mcts:100`.
