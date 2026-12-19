# Báo cáo cân bằng v0: Cờ caro m,n,k

- Game: `mnk` (k=5, m=15, n=15), 2 người, spec `51ff0cfebd10`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

2000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 48.8% (46.6% – 51.0%) |
| 1 | 51.2% (49.0% – 53.4%) |
| Hoà | 0.0% (0.0% – 0.2%) |

Ghế 0 lệch -1.2 điểm % so với phần công bằng 50.0%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 109.29, trung vị 111, p95 148, ngắn nhất 31, dài nhất 184. Kết quả may rủi trung bình 0 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 1 bot `random` trong 100 ván (luân phiên ghế).

- Tỉ lệ thắng: 73.0% (63.6% – 80.7%) (phần công bằng 50.0%)
- Hoà: 0.0% (0.0% – 3.7%)
- Elo hơn `random`: +173 (+97 – +249), điểm 0.730 (73 thắng, 0 hoà, 27 thua)
- Độ dài ván: trung bình 97.63, trung vị 102, p95 131

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.2%) với bot `random`, 0.0% (0.0% – 3.7%) với `mcts:100`.
