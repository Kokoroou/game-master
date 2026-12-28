# ADR 0020: bot theo tier cho API v1

- Trạng thái: chấp nhận
- Ngày: 2026-12-28
- Phạm vi: `suggest` của `/api/v1`, cấu hình bot ở trang quản trị

## Bối cảnh

[ADR 0013](0013-integration-api.md) để `realtime`, `standard`, `deep` chưa mở vì Worker gói miễn phí chỉ có 10 ms CPU mỗi
request. Dự án vẫn ở gói miễn phí.

## Quyết định

- Đo CPU mỗi nước của từng bot đã đăng ký trong gói WASM (`apps/api/scripts/measure-api-bots.mjs`), ghi ở
  `games/api-bots.json`. Bot chạy được nếu p90 không quá 5 ms; phần còn lại cho xác thực, đọc ván, sinh nước và ghi phiên.
- Quản trị viên chọn bản cho `realtime` của từng game. Mặc định tắt: tier trả `tier_unavailable` như trước.
- `standard` và `deep` chưa mở: thời gian nghĩ cam kết của chúng vượt xa giới hạn CPU.
- Bàn lớn hơn bàn đã đo thì không chạy bot. Request gợi ý bằng bot nhận tối đa 2 nước mới.
- Bot chỉ được nạp khi có request cần tới. Tài liệu API nói rõ lần gọi đầu có thể gồm thời gian khởi động.

## Hệ quả

- Game có bàn 3×3 đến 15×15 dùng MCTS thuần chưa có bot nào đủ nhẹ.
- Số đo lấy trên máy phát triển, không phải máy Cloudflare. Request vượt CPU bị ngắt giữa chừng và credit đã trừ không
  được hoàn; ngân sách 5 ms để chừa khoảng an toàn. Đo lại khi đổi engine, bot hoặc luật.
- Muốn `standard`, `deep` cần nơi chạy có nhiều CPU hơn (Workers gói trả phí hoặc container, ADR 0013 mục 10); cổng
  `Suggester` không phải đổi.
