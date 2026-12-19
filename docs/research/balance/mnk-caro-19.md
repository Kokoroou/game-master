# Báo cáo cân bằng v0: Cờ caro m,n,k

- Game: `mnk` (k=5, m=19, n=19), 2 người, spec `e48be998192a`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

2000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 49.4% (47.2% – 51.5%) |
| 1 | 50.6% (48.5% – 52.8%) |
| Hoà | 0.0% (0.0% – 0.2%) |

Ghế 0 lệch -0.7 điểm % so với phần công bằng 50.0%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 153.73, trung vị 155, p95 211, ngắn nhất 37, dài nhất 252. Kết quả may rủi trung bình 0 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 1 bot `random` trong 60 ván (luân phiên ghế).

- Tỉ lệ thắng: 75.0% (62.8% – 84.2%) (phần công bằng 50.0%)
- Hoà: 0.0% (0.0% – 6.0%)
- Elo hơn `random`: +191 (+91 – +291), điểm 0.750 (45 thắng, 0 hoà, 15 thua)
- Độ dài ván: trung bình 149.12, trung vị 149.5, p95 203

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.2%) với bot `random`, 0.0% (0.0% – 6.0%) với `mcts:100`.
