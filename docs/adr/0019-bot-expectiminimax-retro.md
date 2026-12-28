# ADR 0019: Bot expectiminimax và phân tích ngược

- Trạng thái: chấp nhận
- Ngày: 2026-12-28
- Phạm vi: `crates/gm-bot` (`expectiminimax.rs`, `retro.rs`), `crates/gm-core` (`State::identity`), `games/bots.json`,
  kế hoạch đấu trong `research/bot-ratings`
- Bổ sung cho ADR 0018.

## Bối cảnh

Game có xúc xắc chưa có bot tìm kiếm kinh điển nào để so với UCT, và không thang nào có đối thủ chơi hoàn hảo ngoài Nim
(cần công thức riêng). Cả hai thuật toán dưới đây không cần huấn luyện và chạy được bằng dữ liệu đã có.

## Quyết định

- **`expectiminimax:N`** (major `6`): minimax hai người, nút may rủi lấy trung bình theo trọng số của luật; bot liệt kê mọi
  kết quả, không đọc seed của ván. Đào sâu dần theo số nước quyết định; `N` là số thế được xét, lớp đầu luôn xét đủ, lớp
  dở dang bị bỏ. Thắng sớm và thua muộn được điểm cao hơn; hoà luôn tính nửa điểm, bất kể bảng điểm của luật.
  Không cắt tỉa (Star1/Star2 làm sau nếu cần). Từ 3 người thì chạy `guided`.
- **`retro:N`** (major `5`): liệt kê mọi thế đi tới được từ thế hiện tại (gộp thế trùng theo `State::identity`), rồi gán
  thắng/thua lùi từ các thế kết thúc; phần không gán được là hoà. Bên thắng đi đường ngắn nhất, bên thua kéo dài nhất.
  Khi quá `N` thế (hoặc game có may rủi, từ 3 người) thì chạy `guided` mức Khó. Không lưu bảng ra file: mỗi nước giải lại,
  nên bot không cần dữ liệu riêng cho từng game và đúng với mọi biến thể.
- `State::identity` gồm mọi thứ quyết định diễn biến về sau (bàn, biến, quân trên đường đua, lượt, pha, ô và người đi
  cuối, lịch sử lặp thế), và số nước khi luật có đọc nó. Không gồm seed.
- Không mức nào trên web đổi bot.
- `expectiminimax` đăng ký cho Cờ hoàng gia Ur. Cờ cá ngựa và Mùa vụ chưa có `bot.json` nên mọi lá đều hoà; Rắn và thang,
  Trò con ngỗng không có nước để chọn.
- `retro` đăng ký cho các game mà nó giải được ở thế đầu (tic-tac-toe và biến thể, Nim) hoặc nhiều nước cuối (Kalah, Nối
  điểm tạo ô, Cờ lật, Congkak).
- `alphabeta:N` đăng ký thêm cho các game hai người có `bot.json` còn thiếu, trừ cờ đam và các loại cờ vua (ADR 0018).

## Đo

Số nước cuối giải được với `retro:50000`, ba ván `guided:100` mỗi game: tic-tac-toe 27/27, Nim 29/29, Congkak 28/78,
Nối điểm tạo ô 25/72, Cờ lật 31/181, Kalah 9/118. Các game còn lại dưới 13 nước mỗi ba ván nên không đăng ký.

Sức mạnh của các bot mới đo bằng kế hoạch đấu; chưa có số.

## Hệ quả

- Kế hoạch đấu dài thêm. Mã `gm-core` và `gm-bot` đổi nên mọi thang đổi bản build.
- Ở game không giải được sớm, `retro` tốn thời gian liệt kê tới `N` thế trước khi bỏ cuộc; bot này để đo, chưa đặt cho
  mức nào.
