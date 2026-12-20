# Báo cáo cân bằng v0: Mùa vụ

- Game: `harvest` (actions_per_turn=3, max_producers=4, max_rounds=30, target=10, trade_rate=3), 3 người, spec `caebdd7d0ab3`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

3000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 36.9% (35.2% – 38.7%) |
| 1 | 34.3% (32.7% – 36.0%) |
| 2 | 28.7% (27.1% – 30.4%) |
| Hoà | 0.0% (0.0% – 0.1%) |

Ghế 0 lệch +3.6 điểm % so với phần công bằng 33.3%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 69.83, trung vị 69, p95 100, ngắn nhất 26, dài nhất 138. Kết quả may rủi trung bình 19.55 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 2 bot `random` trong 200 ván (luân phiên ghế).

- Tỉ lệ thắng: 95.5% (91.7% – 97.6%) (phần công bằng 33.3%)
- Hoà: 0.0% (0.0% – 1.9%)
- Độ dài ván: trung bình 44.51, trung vị 44, p95 60

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.1%) với bot `random`, 0.0% (0.0% – 1.9%) với `mcts:100`.
