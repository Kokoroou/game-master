# Máy chạy đánh giá của Studio

`/studio` xếp việc đánh giá cân bằng vào hàng đợi trên máy chủ; bot không chạy trong Worker. Script này nhận từng việc,
chạy `gm report` (ván ngẫu nhiên, và bot MCTS đấu bot ngẫu nhiên) cùng `gm sim` (các bot MCTS đấu nhau, ghế cố định), rồi
nộp báo cáo. Số ván và số mô phỏng giảm theo cỡ bàn.

```sh
export GM_API_KEY=...                       # khoá API của tài khoản quản trị; trên Kaggle dùng Secret cùng tên
python3 research/studio-eval/run.py         # làm hết việc đang chờ rồi thoát
python3 research/studio-eval/run.py --wait  # chờ việc mới
```

Trên Kaggle: notebook bật Internet, gắn secret `GM_API_KEY`, clone repo, cài Rust như
[kaggle.ipynb](../bot-ratings/kaggle.ipynb) rồi chạy lệnh trên.

- Spec là dữ liệu do người dùng viết: mỗi việc có hạn giờ (`--job-seconds`, mặc định 30 phút) và mỗi tiến trình `gm` có trần
  bộ nhớ 6 GB (Linux, macOS).
- Lượt giữ việc dài 10 phút và được gia hạn khi đang chạy. Máy tắt giữa chừng thì việc trở lại hàng đợi; quá 3 lần thì
  đánh hỏng và hoàn credit.
- Quá giờ thì thử lại một lần với số ván ít hơn. Phần bot đấu nhau quá giờ thì báo cáo nộp không có phần đó.
