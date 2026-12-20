# Báo cáo cân bằng v0: Mùa vụ

- Game: `harvest` (actions_per_turn=3, max_producers=4, max_rounds=30, target=10, trade_rate=3), 2 người, spec `caebdd7d0ab3`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

3000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 52.5% (50.7% – 54.3%) |
| 1 | 47.5% (45.7% – 49.3%) |
| Hoà | 0.0% (0.0% – 0.1%) |

Ghế 0 lệch +2.5 điểm % so với phần công bằng 50.0%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 57.02, trung vị 55, p95 84, ngắn nhất 20, dài nhất 123. Kết quả may rủi trung bình 16.81 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 1 bot `random` trong 200 ván (luân phiên ghế).

- Tỉ lệ thắng: 98.5% (95.7% – 99.5%) (phần công bằng 50.0%)
- Hoà: 0.0% (0.0% – 1.9%)
- Elo hơn `random`: +727 (+538 – +916), điểm 0.985 (197 thắng, 0 hoà, 3 thua)
- Độ dài ván: trung bình 37.27, trung vị 36, p95 51

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.1%) với bot `random`, 0.0% (0.0% – 1.9%) với `mcts:100`.
