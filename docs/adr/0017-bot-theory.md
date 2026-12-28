# ADR 0017: Bot đi theo lý thuyết, khai báo bằng dữ liệu

- Trạng thái: chấp nhận
- Ngày: 2026-12-27
- Phạm vi: `crates/gm-bot` (`theory.rs`), `games/<id>/theory.json`, `games/bots.json`
- Bổ sung cho ADR 0003 và 0010.

## Bối cảnh

Một số game đã có lời giải toán học. Với Nim, định lý Bouton cho biết ngay thế nào thắng được và đi nước nào, nên tìm
kiếm cây (chỉ ước lượng) vừa tốn vừa có thể sai.

## Quyết định

- `games/<id>/theory.json` khai báo tên lý thuyết (`kind`) và cách đọc dữ liệu nó cần từ trạng thái bằng `IntExpr`. Với
  `nim`: kích thước từng đống và cờ luật ngược. Game mới cùng loại chỉ cần thêm file và một dòng trong
  `BUILTIN_THEORIES`, không viết mã riêng.
- `TheoryBot` (`theory`): thế thắng được thì chọn ngẫu nhiên (theo seed) trong các nước thắng; thế thua thì chọn nước bớt
  ít viên nhất để ván dài, đối thủ có nhiều dịp đi sai.
- Trước khi dùng công thức, bot kiểm rằng các nước hợp lệ đúng là nước Nim. Không đúng (spec đã sửa luật) thì dùng MCTS
  với số mô phỏng của mức Khó.
- Mức **Khó** của game có `theory.json` là `theory`; Dễ và Trung bình giữ nguyên. Số major của phiên bản là `1` (đánh theo năm ra đời của thuật toán).

## Hệ quả

- Ở mức Khó, người chơi chỉ thắng Nim khi đi đúng hoàn toàn từ một thế thắng được.
- Bước kiểm không xét luật kết thúc ván; người viết `theory.json` chịu trách nhiệm về điều đó, và test đối chiếu với
  duyệt hết cây (`crates/gm-bot/tests/theory.rs`).
- Game đã giải bằng duyệt hết nhưng không có công thức (ví dụ tic-tac-toe) không thuộc phạm vi ADR này.
