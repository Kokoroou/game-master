# Mô phỏng hàng loạt trên Kaggle

- `run_batch.sh <thư-mục> quick|full`: build `gm` rồi chạy báo cáo cân bằng cho game gốc và 10 biến thể cấu trúc,
  bot tự đấu ghế cố định (lợi thế đi trước khi chơi có kỹ năng) và thang Elo của Mùa vụ. Chạy được ở máy cá nhân
  lẫn Kaggle; kết quả tất định theo seed `20261219`, không phụ thuộc số luồng.
- `gm_batch.ipynb`: notebook Kaggle (chỉ CPU) gói các bước trên; hướng dẫn nằm ở ô đầu.

Ước lượng (đo trên 4 lõi): `quick` ~3 phút; `full` khoảng 2–3 giờ. Việc nặng nhất là bot `hard` (5.000 mô phỏng mỗi
nước): Mùa vụ 2 người ~3 giây CPU mỗi ván. Cá ngựa với bot `hard` ở mọi ghế tốn hàng chục phút CPU mỗi ván nên không
có trong đợt này.

GPU chưa cần: chỉ cần ở GĐ3 (mạng giá trị học qua self-play).

Đánh giá bot (Elo, OpenSkill) và báo cáo cân bằng theo dòng game: xem [docs/research/bot-ratings](../../docs/research/bot-ratings/README.md#chạy-trên-kaggle).
