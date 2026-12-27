# ADR 0003: MCTS cho N người có nút may rủi

- Trạng thái: chấp nhận (GĐ1)
- Ngày: 2026-12-19
- Phạm vi: `crates/gm-bot`, `crates/gm-cli` (`gm sim`, `gm report`)
- Trả lời câu hỏi thiết kế: "MCTS cho 3–4 người có may rủi: max^n, paranoid, hay UCT mỗi người một giá trị?"

## Bối cảnh

Bot bậc 2 phải chạy cho mọi game sinh từ Rule Spec, không có mã riêng cho game nào. GĐ1 có caro (2 người, không may
rủi) và cờ cá ngựa (2–4 người, xúc xắc). Engine đã có nút may rủi tường minh (`is_chance_node`, `chance_outcomes` với
trọng số nguyên, `sample_chance` theo seed của ván; xem ADR 0002). `returns` trả một số nguyên cho từng ghế theo
`scoring {win, loss, draw}`. Bot chạy cả native (mô phỏng hàng loạt, MCP) lẫn wasm32 trong trình duyệt, và cùng
cấu hình + seed + trạng thái phải ra cùng nước trên mọi nền tảng.

Các lựa chọn cho nhiều người:

| Cách | Ý tưởng | Ưu | Nhược |
| --- | --- | --- | --- |
| max^n UCT (mỗi người một giá trị) | Mỗi nút giữ vector phần thưởng; ở nút của ghế p, chọn con tối đa thành phần p | Không giả định liên minh; 2 người tổng-không trùng UCT thường; tổng quát cho game không tổng-không; dễ ghép nút may rủi (trung bình vector) | Có thể "ngây thơ" khi đối thủ thực sự liên kết; kingmaking không được mô hình hoá riêng |
| Paranoid | Coi mọi đối thủ là một liên minh muốn hạ mình (quy về 2 người) | Bảo thủ, cắt tỉa tốt trong alpha-beta | Bi quan quá mức với 3–4 người; giá trị phụ thuộc người đang tìm kiếm nên cây không dùng lại được cho ghế khác; với MCTS không có lợi thế cắt tỉa |
| Best-reply search (BRS) | Chỉ cho một đối thủ mạnh nhất đáp lại | Sâu hơn trong game nhiều người | Sinh chuỗi nước không hợp lệ với game có lượt cố định và may rủi; khó tổng quát từ spec |

## Quyết định

1. **max^n UCT với vector phần thưởng.** Mỗi nút lưu `visits` và tổng phần thưởng `i64` cho từng ghế. Tại nút quyết
   định của ghế p: `UCB = mean_p(con) + c * sqrt(ln N(cha) / N(con))`, `c = 1.0` mặc định (phần thưởng trong `[0, 1]`).
   Với 2 người tổng-không, đây đúng là UCT thường.
2. **Nút may rủi:** lấy mẫu kết quả theo trọng số `chance_outcomes` bằng RNG riêng của bot (không bao giờ dùng
   `sample_chance`, vì đó là xúc xắc *tương lai* của ván, dùng là gian lận). Mỗi kết quả có một nút con riêng, tạo khi
   gặp lần đầu; giá trị của nút may rủi là trung bình (theo số lần thăm, tức theo trọng số) của các con. Không duyệt
   hết các kết quả vì số mô phỏng là ngân sách cố định; lấy mẫu cho kỳ vọng không lệch.
3. **Phần thưởng số nguyên:** `returns` được kẹp vào `[min, max]` của `scoring` rồi đổi sang `0..=1_000_000`
   (`REWARD_SCALE`). Ván rollout chạm `max_rollout_moves` (mặc định 2.000 nước) tính như hoà.
4. **Rollout ngẫu nhiên đều**, nút may rủi trong rollout cũng lấy mẫu theo trọng số bằng RNG của bot.
5. **Chọn nước:** con của gốc được thăm nhiều nhất; hoà thì giá trị trung bình cao hơn, rồi thứ tự mở rộng. Thứ tự
   mở rộng là danh sách nước hợp lệ xáo theo RNG của bot (tránh thiên vị ô đầu bàn). Chỉ có một nước hợp lệ thì trả
   ngay, không tìm kiếm.
6. **Độ khó theo số mô phỏng** (`Level`): Random = bot ngẫu nhiên, Easy = 100, Medium = 1.000, Hard = 5.000 mô phỏng
   mỗi nước. Có thêm `MctsBot::search_timed` (giới hạn thời gian, chỉ native) nhưng **không tất định**: số mô phỏng
   phụ thuộc máy, nên không dùng cho báo cáo hay kiểm chứng. Các con số này chỉ áp dụng cho bot họ MCTS; thuật toán
   không tìm kiếm theo vòng (ví dụ [ADR 0017](0017-bot-theory.md)) có thể đứng ở một mức mà không có số vòng.

### Tất định đa nền tảng

- RNG duy nhất là `ChaCha8Rng`: bot ngẫu nhiên dùng luồng 2, MCTS luồng 3 (luồng 0 là may rủi của ván, luồng 1 là
  `gm_core::playout::bot_rng`). RNG được suy lại ở **mỗi lần gọi** từ seed của bot, số nước đã đi và ghế đang đi
  (SplitMix64), nên `choose` là hàm thuần của (cấu hình, trạng thái): web có thể khôi phục ván giữa chừng mà bot vẫn đi
  y hệt.
- Lấy mẫu chỉ dùng số nguyên (nhân-dịch 128 bit). Cây là `Vec` đánh chỉ số, không `HashMap`.
- UCB dùng `f64` với `+ - * /` và `sqrt` (IEEE-754 làm tròn đúng trên mọi nền tảng, Rust không tự gộp FMA).
  `ln` **không** gọi libm mà dùng `detmath::ln` (tách mũ bằng bit, chuỗi atanh 14 hạng chỉ có `+ - * /`), sai số
  ~1e-15 so với `f64::ln` nhưng giống hệt nhau từng bit trên mọi nền tảng. Elo trong báo cáo cũng dùng `detmath`.
- CI chạy `examples/determinism.rs` native và trên `wasm32-wasip1` (Node WASI), so sánh đầu ra (chuỗi nước caro,
  tic-tac-toe, game may rủi 3 người, thống kê tìm kiếm và một báo cáo cân bằng đầy đủ). `wasm32-unknown-unknown`
  (đích của web) dùng cùng codegen số học với `wasm32-wasip1`.

### Mô phỏng hàng loạt

Ván thứ `i` dùng seed `derive(seed, i)`, bot ở ghế `s` dùng `derive(seed_ván, 1000 + s)`. Các ván độc lập, chạy song
song bằng rayon (feature `parallel`, mặc định bật, chỉ native) và gom theo thứ tự chỉ số, nên kết quả không phụ thuộc
số luồng (có test 1 luồng so với 4 luồng).

## Hệ quả

- Một bot dùng cho caro, cá ngựa và mọi game sau này mà không sửa mã; 3–4 người chạy ngay.
- 2 người: kết quả như UCT chuẩn. Đo trên tic-tac-toe: Hard (5.000) không thua trong 250 ván với Random và hoà với
  chính nó; Easy (100) thắng Random ~92%.
- Bàn lớn (caro 15×15, 225 nước) Easy gần như chỉ đánh giá mỗi nước bằng một rollout (100 < 225), nên yếu; Medium
  thắng Random rõ rệt; Hard tốn ~1,7 giây/nước native một lõi (wasm chậm hơn). Muốn mạnh hơn cần chính sách rollout
  hoặc thu hẹp nước (vùng quanh quân đã đặt), hoặc mạng giá trị ở GĐ3; không thuộc phạm vi ADR này.
- max^n không mô hình liên minh hay kingmaking. Khi GĐ3 đo kingmaking, có thể thêm biến thể paranoid làm đối chứng
  sau cùng interface `Bot`.
- Kết quả may rủi ở nút gốc không bao giờ do bot chọn: `choose` ở nút may rủi trả `sample_chance` của ván.
