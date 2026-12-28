# ADR 0018: Bot tham lam và alpha-beta

- Trạng thái: chấp nhận
- Ngày: 2026-12-27
- Phạm vi: `crates/gm-bot` (`greedy.rs`, `alphabeta.rs`), `games/bots.json`, kế hoạch đấu trong `research/bot-ratings`
- Bổ sung cho ADR 0010, và xem lại phương án alpha-beta đã loại ở đó.

## Bối cảnh

Bảng xếp hạng bot cần thêm đối thủ tham chiếu rẻ và ổn định ở khoảng giữa bot ngẫu nhiên và mức Dễ. Ở game hai người không
may rủi, alpha-beta là cách tìm kiếm kinh điển và dùng lại được hàm đánh giá trong `bot.json`; ADR 0010 loại nó vì không
dùng chung được cho game nhiều người và có xúc xắc, chứ chưa đo sức mạnh.

## Quyết định

- **`greedy`** (major `3`): xét một nước, chọn thế được hàm đánh giá chấm cao nhất cho người đi; nước thắng ngay luôn được
  chọn. Chạy cho mọi số người chơi. Game không có `bot.json` thì chỉ biết thắng ngay và tránh thua ngay.
- **`alphabeta:N`** (major `4`): minimax có cắt tỉa, đào sâu dần, con có điểm cao xét trước. `N` là số thế được xét mỗi nước,
  không phải thời gian, nên cùng cấu hình và trạng thái ra cùng nước trên mọi máy. Lớp đầu luôn được xét đủ. Giá trị là số
  nguyên; kết quả thật nằm ngoài khoảng của hàm đánh giá, thắng sớm hơn đáng giá hơn.
- Người đang đi đọc từ trạng thái, không đổi lượt một cách máy móc, nên đúng với game được đi tiếp (Kalah, ăn liên tiếp).
- Game có may rủi hoặc từ 3 người: `alphabeta:N` chạy `guided` với tối đa số vòng của mức Khó.
- **Không tách bot minimax**: cùng độ sâu nó ra cùng giá trị với alpha-beta mà chậm hơn. Một minimax thuần viết trong
  `tests/alphabeta.rs` làm đáp án đối chiếu.
- Không mức nào trên web đổi bot. `greedy` đăng ký cho mọi game có `bot.json`; `alphabeta` đăng ký trước cho Cờ Mill, Đột
  phá và Congkak để đo. Quản trị viên chọn được các phiên bản này cho một mức.

## Hệ quả

- Kế hoạch đấu có thêm các bot này. Mã `gm-bot` đổi nên mọi thang đổi bản build.
- Chưa có bảng nhớ thế cờ (transposition table) và tìm tiếp ở thế đang ăn quân (quiescence). Thiếu hai thứ này,
  alpha-beta chưa đáng đem so ở các loại cờ vua và cờ đam; làm sau rồi đo lại.
- Trang `/play` ước lượng thời gian của `alphabeta:N` như `N / 5` vòng `guided`.
