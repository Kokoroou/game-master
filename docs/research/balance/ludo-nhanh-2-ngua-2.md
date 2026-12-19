# Báo cáo cân bằng v0: Cờ cá ngựa

- Game: `ludo` (bonus_roll_on_capture=0, bonus_roll_on_six=1, enter_on_one=0, exact_finish=1, no_jump=1, pieces=2, safe_cells=0, six_limit=3), 2 người, spec `8823dd62f6ac`
- Seed 20261219, giới hạn 10000 nước/ván. Khoảng trong ngoặc là khoảng tin cậy 95% (Wilson).

## Lợi thế người đi trước

3000 ván, mọi ghế là bot `random`.

| Ghế | Tỉ lệ thắng |
| --- | --- |
| 0 | 51.1% (49.3% – 52.9%) |
| 1 | 48.9% (47.1% – 50.7%) |
| Hoà | 0.0% (0.0% – 0.1%) |

Ghế 0 lệch +1.1 điểm % so với phần công bằng 50.0%.

## Độ dài ván

Số nước của người chơi (bot `random`): trung bình 184.6, trung vị 181, p95 246, ngắn nhất 100, dài nhất 372. Kết quả may rủi trung bình 92.45 lần/ván.

## Kỹ năng so với may rủi

`mcts:100` đấu 1 bot `random` trong 100 ván (luân phiên ghế).

- Tỉ lệ thắng: 57.0% (47.2% – 66.3%) (phần công bằng 50.0%)
- Hoà: 0.0% (0.0% – 3.7%)
- Elo hơn `random`: +49 (-19 – +117), điểm 0.570 (57 thắng, 0 hoà, 43 thua)
- Độ dài ván: trung bình 179.51, trung vị 175, p95 238

Tỉ lệ thắng càng xa phần công bằng thì kỹ năng càng quyết định; gần phần công bằng nghĩa là may rủi lấn át (hoặc bot còn yếu).

## Tính kết thúc

Ván chạm giới hạn 10000 nước: 0.0% (0.0% – 0.1%) với bot `random`, 0.0% (0.0% – 3.7%) với `mcts:100`.
