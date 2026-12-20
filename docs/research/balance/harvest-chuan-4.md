# Báo cáo cân bằng v0: Mùa vụ

- Game: `harvest` (actions_per_turn=3, max_producers=4, max_rounds=30, target=10, trade_rate=3), 4 người, spec `caebdd7d0ab3`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

3000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 29.0% (27.4% – 30.6%) |
| 1 | 26.7% (25.1% – 28.3%) |
| 2 | 22.7% (21.2% – 24.2%) |
| 3 | 21.7% (20.2% – 23.2%) |
| Hoà | 0.0% (0.0% – 0.1%) |

Ghế 0 lệch +4.0 điểm % so với phần công bằng 25.0%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 82.13, trung vị 81, p95 117, ngắn nhất 27, dài nhất 163. Kết quả may rủi trung bình 22.19 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 3 bot `random` trong 200 ván (luân phiên ghế).

- Tỉ lệ thắng: 97.0% (93.6% – 98.6%) (phần công bằng 25.0%)
- Hoà: 0.0% (0.0% – 1.9%)
- Độ dài ván: trung bình 53.32, trung vị 53, p95 74

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.1%) với bot `random`, 0.0% (0.0% – 1.9%) với `mcts:100`.
