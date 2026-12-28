# ADR 0015: Dữ liệu đấu bot ở R2

Trạng thái: đã chấp nhận.

## Bối cảnh

Sổ kết quả đấu bot ghi một dòng D1 cho mỗi ván (kèm một index), và mỗi lần tải xếp hạng lưu cả file JSON (tới 1 MiB) vào
một dòng. Cả hai chỉ lớn lên, nằm trong database D1 dùng chung với ứng dụng khác, và trang quản trị chỉ cần số tổng hợp.

## Quyết định

- **Vị trí:** bucket `game-master`, thư mục `bot-data/`.
- **D1 giữ:** điểm (Elo, OpenSkill) và tốc độ đi nước của từng bot theo bản tải lên, tổng thắng/hoà/thua của từng cặp, khoá
  R2 kèm SHA-256, và bảng chia việc (campaigns, pairs, lots). Kết quả ván của người chơi không đổi.
- **R2 giữ:** JSON tải lên nguyên văn, chuỗi kết quả từng ván (một object mỗi seed + thang + bộ luật), biểu đồ thời gian
  đi nước (một object mỗi seed + thang).
- **Object bất biến:** khoá chứa SHA-256. Ghi object mới, rồi trong một batch D1 đổi con trỏ với điều kiện con trỏ vẫn như
  lúc đọc; bị ghi chen thì làm lại.
- **Chuyển tiếp:** lần đầu tạo object cho một khoá, dữ liệu cũ của khoá đó được gộp vào. Đọc lấy tổng theo cặp cho khoá đã
  có con trỏ, và bảng cũ cho khoá chưa có, nên không cộng hai lần dù chuyển dở.
- **Binding tuỳ chọn:** `BOT_DATA` không khai trong `wrangler.toml`; workflow deploy chỉ thêm khi mở được bucket. Không có
  binding thì Worker ghi như cũ, trừ khi D1 đã trỏ tới R2 (khi đó trả `503`, và workflow không deploy bản thiếu binding).
- **Xoá không nằm trong migration:** `0016` chỉ thêm bảng. Dọn bản sao là script chạy tay với allowlist
  ([scripts/r2](../../apps/api/scripts/r2/README.md)). Bảng cũ được giữ lại (rỗng).
- **Dữ liệu cá nhân:** object chỉ chứa số liệu của bot, không id người tải lên, không tên máy đấu; `uploaded_by` chỉ ở D1
  và được xoá khi xoá tài khoản.

## Hệ quả

- Trang quản trị ghép xếp hạng theo từng thang (bản tải lên mới nhất có ván của thang đó), nên mỗi máy đấu một game được.
- Mỗi lô nộp tạo phiên bản object mới; bản cũ không bị xoá tự động.
- `game_master_bot_pairs.results` (bảng chia việc) vẫn ở D1: đó là trạng thái đang chạy, một dòng mỗi cặp.
- Sau khi dọn, lùi về Worker cũ sẽ không thấy dữ liệu đã chuyển cho tới khi khôi phục.
