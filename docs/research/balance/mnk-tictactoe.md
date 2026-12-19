# Báo cáo cân bằng v0: Cờ caro m,n,k

- Game: `mnk` (k=3, m=3, n=3), 2 người, spec `f6039692d93e`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

5000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 58.7% (57.4% – 60.1%) |
| 1 | 28.5% (27.2% – 29.7%) |
| Hoà | 12.8% (11.9% – 13.8%) |

Ghế 0 lệch +8.7 điểm % so với phần công bằng 50.0%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 7.6, trung vị 8, p95 9, ngắn nhất 5, dài nhất 9. Kết quả may rủi trung bình 0 lần/ván.

## Kỹ năng so với may rủi

`mcts:1000` đấu 1 bot `random` trong 500 ván (luân phiên ghế).

- Tỉ lệ thắng: 93.8% (91.3% – 95.6%) (phần công bằng 50.0%)
- Hoà: 6.0% (4.2% – 8.4%)
- Elo hơn `random`: +592 (+507 – +678), điểm 0.968 (469 thắng, 30 hoà, 1 thua)
- Độ dài ván: trung bình 6.06, trung vị 6, p95 9

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.1%) với bot `random`, 0.0% (0.0% – 0.8%) với `mcts:1000`.
