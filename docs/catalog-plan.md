# Kế hoạch mở rộng danh mục game

Tài liệu này xếp các board game dự kiến thêm vào theo **độ khó xây bot**, từ đơn giản tới phức tạp, và ghi rõ engine
còn thiếu gì cho từng game. Giai đoạn và trạng thái chính thức nằm ở [ROADMAP.md](../ROADMAP.md). Cách đóng góp ở
[CONTRIBUTING.md](../CONTRIBUTING.md).

## 1. Hiện trạng engine

Rule Spec v0 ([`spec.rs`](../crates/gm-core/src/spec.rs), ADR [0002](adr/0002-rule-spec-v0.md),
[0004](adr/0004-ludo-primitives.md), [0006](adr/0006-structural-variants.md),
[0007](adr/0007-harvest-and-for-each-player.md), [0008](adr/0008-arrays-and-bounded-loops.md),
[0009](adr/0009-board-primitives.md), [0011](adr/0011-check-and-sliding.md)) có: bàn lưới hoặc bàn đồ thị (nhãn ô, đường đua, hướng), quân đặt sẵn đầu ván,
mỗi ô một quân đặt hoặc nhiều quân đua, biến số nguyên (cả mảng đánh chỉ số), pha trong lượt, xúc xắc và sự kiện có
trọng số, điều kiện hàng thẳng, đá quân, `if`, `for_each_player`, vòng lặp có chặn (`repeat`, `for_range`, `while`),
`sum`, `div`, `mod`; ô kề và quét theo hướng (`neighbor`, `ray`, `adjacent`), loại quân trên ô (`cell_piece`), dời
quân và đổi chủ quân (`move_cell`, `set_owner`), đếm (`count`, `count_cells`), còn nước đi (`has_moves`, `no_moves`),
lặp thế cờ (`repetition`, `clear_history`); mẫu đi của quân (`moves`, `reach`), ô bị tấn công (`attacked`), điều kiện sau
nước đi (`postcondition`).

Đã chơi được:

| Game | Trạng thái |
| --- | --- |
| Tic-tac-toe | Preset `tictactoe` của `games/mnk` |
| Gomoku / caro | Preset `gomoku-freestyle`, `caro-19`; biến thể `mnk-exact` (đúng 5 quân) |
| Thả 4 quân (kiểu Connect Four) | Biến thể `mnk-gravity`, preset `connect-4` |
| Ludo / cờ cá ngựa | `games/ludo`, 2–4 người |
| Mùa vụ | `games/harvest` (game tự thiết kế) |
| Kalah | `games/kalah` |
| Ô ăn quan | `games/o-an-quan` |
| Dots and Boxes | `games/dots-and-boxes` |
| Cờ Mill (Nine Men's Morris) | `games/nine-mens-morris` |
| Cờ lật (Reversi) | `games/reversi` |
| Cờ đam 8×8 (checkers) | `games/draughts` |
| Cờ gánh | `games/co-ganh` |
| Oware | `games/oware` |
| Đột phá (Breakthrough) | `games/breakthrough`; biến thể 6×6 |
| Cáo và chó săn | `games/fox-and-hounds` |
| Nim (bốc sỏi) | `games/nim`; luật thường và luật ngược |
| Congkak | `games/congkak`, một vòng là một ván |
| Rắn và thang | `games/snakes-and-ladders`, 2–4 người |
| Trò chơi hoàng gia Ur | `games/royal-game-of-ur` |
| Trò con ngỗng | `games/game-of-the-goose`, 2–4 người |
| Alquerque, Fanorona | `games/alquerque`, `games/fanorona` |
| Cáo và ngỗng | `games/fox-and-geese`; 13 ngỗng, bàn 33 điểm |
| Cờ hổ và dê (Bagh-chal) | `games/bagh-chal` |
| Tafl (Hnefatafl) | `games/tafl`; bản 11×11 gần luật Fetlar |
| Cờ vua, Cờ tướng | `games/chess`, `games/xiangqi` |
| Shatranj, Cờ Thái (Makruk) | `games/shatranj`, `games/makruk` |

Khả năng biểu đạt của primitive hiện tại:

| Cơ chế | Hiện tại |
| --- | --- |
| Đặt quân, thả theo trọng lực, xếp hàng | Có |
| Đi quân theo đường đua, đá quân | Có (bàn đồ thị) |
| Di chuyển quân trên lưới, đồ thị | Có: `move_cell`; tối đa 4 đối số mỗi hành động |
| Phân biệt loại quân trên ô (vua, xe, mã…) | Có: `cell_piece` (ADR 0009) |
| Ô kề trên bàn đồ thị | Có: khai báo `directions`, dùng `neighbor`, `adjacent` |
| Lật quân, nhảy ăn, đi trượt theo hướng | Có: `ray`, `neighbor`, `set_owner`; `moves` với `slide`, `leap` (ADR 0011) |
| Rải hạt | Có: mảng số đếm, vòng lặp có chặn (ADR 0008) |
| Vùng liên thông (khí, vùng đất, đường dài nhất) | Chưa |
| Hoà do lặp thế cờ | Có: `repetition`, `clear_history` |
| Cấm nước lặp thế cờ (ko) | Chưa: `postcondition` chưa dùng được `repetition` |
| "Còn nước đi không" | Có: `has_moves`, `no_moves` |
| "Nước này để vua bị chiếu" | Có: `postcondition` với `attacked` (ADR 0011) |
| Thông tin ẩn, rút bài không hoàn lại | Chưa: mọi trạng thái đều công khai, trọng số sự kiện là hằng số |

## 2. Cách phân bậc

Bậc dựa trên bot, không dựa trên độ khó viết luật. Tiêu chí: hệ số rẽ nhánh, không gian trạng thái, may rủi, thông tin
ẩn, số người chơi, độ trễ của phần thưởng (bao lâu mới biết nước đi tốt hay dở). Độ khó của luật được ghi ở cột
"engine còn thiếu".

Số liệu dưới đây là **xấp xỉ**, lấy từ các con số thường được trích dẫn trong tài liệu về độ phức tạp game; chúng phụ
thuộc cách đếm và kích thước bàn. Ô trống nghĩa là không nêu số.

| Game | Hệ số rẽ nhánh | Không gian trạng thái |
| --- | --- | --- |
| Tic-tac-toe | ≤ 9 | ~10³ |
| Thả 4 quân 6×7 | ≤ 7 | ~10¹² |
| Kalah(6,4) | ≤ 6 | ~10¹³ |
| Nine Men's Morris | ~10 | ~10¹⁰ |
| Gomoku 15×15 | ~200 | ~10¹⁰⁵ |
| Reversi 8×8 | ~10 | ~10²⁸ |
| Checkers 8×8 | ~3 (khi tính cả ăn bắt buộc) | ~10²⁰ |
| Backgammon | vài trăm (tính cả xúc xắc) | ~10²⁰ |
| Chess | ~35 | ~10⁴⁵ |
| Xiangqi | ~40 | ~10⁴⁰ |
| Shogi | ~80 | ~10⁷⁰ |
| Go 19×19 | ~250 | ~10¹⁷⁰ |

Các phương pháp bot, theo thứ tự: **ngẫu nhiên** (mọi game) → **MCTS** (đã có: UCT, nút may rủi, max^n,
[ADR 0003](adr/0003-mcts-multiplayer.md)) → **MCTS + heuristic** (rollout có chính sách, lọc nước ứng viên, bảng chuyển
vị) → **mạng giá trị/chính sách học qua self-play** (GĐ3) → **phương pháp cho thông tin ẩn** (lấy mẫu xác định hoá,
IS-MCTS).

Tiêu chí xong chung cho mọi game:

1. Spec nạp được, có bộ test tham chiếu viết tay (`.ref.json`), ván ngẫu nhiên luôn kết thúc.
2. Phát lại đúng kết quả, native và WASM chọn cùng nước.
3. Có báo cáo cân bằng (`gm report`) và trang `/guide`; chơi được trên `/play`.

## 3. Các bậc

### Bậc 1: nhỏ, MCTS thuần là đủ

| Game | Engine còn thiếu | Bot | Xong khi (ngoài tiêu chí chung) |
| --- | --- | --- | --- |
| Tic-tac-toe | Không | MCTS | Mức Khó không thua |
| Thả 4 quân | Không (cần đưa biến thể lên web) | MCTS; thêm heuristic đe doạ | Mức Khó luôn chặn/thắng khi có nước thắng ngay; thắng áp đảo mức Ngẫu nhiên |

### Bậc 2: thông tin đầy đủ cỡ vừa, hoặc may rủi đơn giản

| Game | Engine còn thiếu | Bot | Xong khi |
| --- | --- | --- | --- |
| Ludo / cá ngựa | Không (đã xong) | MCTS; heuristic an toàn, đá quân | Thắng rõ rệt 3 bot ngẫu nhiên |
| Kalah | Ô chứa số hạt, rải hạt, đi thêm lượt, ăn ô đối diện | MCTS, sau đó heuristic chênh lệch kho | Thắng ≥ 95% bot ngẫu nhiên |
| Ô ăn quan | Như Kalah, thêm: chọn hướng rải, rải tiếp, ăn liên tiếp qua ô trống, ô quan, rải lại khi hết dân bên mình | MCTS + heuristic | Có test cho từng tình huống ăn, rải tiếp, vay quân |
| Dots and Boxes | Theo đọc primitive, bàn nhỏ cố định viết được (dài dòng); nên có vòng lặp qua danh sách ô | MCTS; heuristic về chuỗi ô | Không tự tạo ô thứ ba khi còn nước an toàn |
| Nine Men's Morris | Không (đã xong luật) | MCTS + heuristic số cối, độ cơ động | Đủ ba pha đặt, đi, bay; không ván nào kéo dài vô hạn |
| Gomoku | Không (đã xong luật tự do và đúng 5) | Lọc nước quanh quân đã đặt + heuristic mối đe doạ | Mức Vừa luôn chặn chuỗi bốn hở một đầu |

Ô ăn quan là game riêng trong họ mancala, không phải một preset của Kalah: luật rải và ăn khác nhau.

### Bậc 3: cần hàm đánh giá tốt

| Game | Engine còn thiếu | Bot | Xong khi |
| --- | --- | --- | --- |
| Reversi | Không (đã xong luật) | Heuristic góc và độ cơ động → mạng giá trị | Thắng ổn định MCTS thuần cùng số mô phỏng |
| Checkers | Không (đã xong luật 8×8 kiểu Anh/Mỹ) | Alpha-beta hoặc MCTS + heuristic → mạng giá trị | Không bao giờ bỏ qua luật ăn bắt buộc (test); thắng MCTS thuần |
| Backgammon | Đếm quân trên một ô (chặn điểm), dùng tối đa hai xúc xắc, nước đôi, đưa quân ra | MCTS có nút may rủi → mạng giá trị (hướng TD-Gammon) | Thắng ≥ 95% bot ngẫu nhiên; mạng thắng MCTS thuần |

### Bậc 4: thông tin ẩn hoặc nhiều người, tương tác phức tạp

| Game | Engine còn thiếu | Bot | Xong khi |
| --- | --- | --- | --- |
| Battleship | Quan sát riêng từng người, pha xếp tàu bí mật | Bản đồ xác suất; xác định hoá | Số phát bắn trung bình ít hơn hẳn bắn ngẫu nhiên |
| Cluedo | Bài ẩn, chia bài, hỏi và trả lời riêng tư | Suy luận ràng buộc + IS-MCTS | Không bao giờ tố cáo mâu thuẫn với thông tin đã thấy |
| Carcassonne | Túi mảnh rút không hoàn lại, bàn mở rộng, vùng liên thông, tính điểm | MCTS + heuristic điểm kỳ vọng | Tính điểm khớp bộ test; thắng bot ngẫu nhiên |
| Catan | Đỉnh/cạnh/ô kề nhau, đường dài nhất, giao thương nhiều bên, bài ẩn | Max^n + heuristic; chính sách giao thương | Đánh giá bằng quần thể đối thủ 3–4 người |

Với game thông tin ẩn, bot **không được** đọc trạng thái đầy đủ. MCTS hiện tại đọc toàn bộ `State`, nên phải có hàm
quan sát theo ghế trước khi làm bất kỳ bot nào ở bậc này. Phần ẩn cũng không được gửi xuống trình duyệt đối thủ.

### Bậc 5: khó nhất

| Game | Engine còn thiếu | Bot | Xong khi |
| --- | --- | --- | --- |
| Chess | Không (đã xong luật) | Alpha-beta/MCTS + heuristic → mạng giá trị + chính sách | Số nút perft khớp giá trị đã công bố |
| Xiangqi | Phân xử chiếu dai, đuổi dai (các luật khác đã xong) | Như cờ vua | Perft khớp; test cho luật lặp |
| Shogi | Thả quân đã bắt, phong cấp, cấm hai tốt một cột, cấm thả tốt chiếu hết | Mạng giá trị + chính sách | Perft khớp; test cho mọi nước thả bị cấm |
| Go | Nhóm và khí, ko/superko, hai lần bỏ lượt, tính điểm vùng | MCTS + heuristic trên 9×9 → mạng + self-play | Chơi tốt trên 9×9 trước khi mở 19×19 |
| Stratego | Loại quân ẩn, xếp quân bí mật, lộ quân khi giao chiến | IS-MCTS với mô hình niềm tin; học sâu | Không dùng thông tin ẩn; thắng ổn định bot heuristic |

## 4. Thứ tự thực hiện

Mỗi nhóm primitive dùng chung cho nhiều game, nên làm theo nhóm. Primitive mới phải khai báo, tất định, vòng lặp có
chặn trên, và không chứa mã riêng cho game nào. Mỗi nhóm nên có một ADR.

| Bước | Primitive | Mở khoá |
| --- | --- | --- |
| A | Không cần | Tic-tac-toe, Gomoku (đã có), đưa Thả 4 quân lên web |
| B | Vòng lặp qua ô có chặn; ô chứa số đếm / biến đánh chỉ số | Kalah, Ô ăn quan, Dots and Boxes |
| C | Ô kề trên đồ thị, loại quân, "còn nước đi", đếm quân, lịch sử thế cờ | Nine Men's Morris |
| D | Quét theo hướng | Reversi, Checkers |
| E | Đếm quân đua trên ô, ràng buộc trên cả lượt | Backgammon |
| F ✅ | Điều kiện sau nước đi (chiếu), tấn công ô (ADR 0011) | Chess, Xiangqi (đã có luật) → Shogi |
| G | Vùng liên thông | Go, một phần Carcassonne và Catan |
| H | Quan sát theo ghế, bộ bài và túi rút | Battleship → Cluedo → Carcassonne → Catan → Stratego |

Phụ thuộc: C cần trước D và F; H cần giao diện engine mới (quan sát theo ghế) nên ảnh hưởng tới web, Worker và MCP.

Theo giai đoạn của ROADMAP:

- **GĐ1–GĐ2:** bước A; bước B–D khi cần thêm game, mỗi game kèm test tham chiếu (cũng là dữ liệu kiểm cho pipeline).
- **GĐ3:** bot có mạng giá trị, ưu tiên game có luật sẵn (Gomoku, Thả 4 quân), rồi bậc 3.
- **GĐ4:** tiêu chí "thêm game mới chỉ bằng spec, không sửa lõi" đòi hỏi các nhóm B–G xong trước; bước H đi cùng hạng
  mục thông tin ẩn.

## 5. Tên, hình ảnh và luật

Cơ chế chơi được cài đặt lại từ đầu, nhưng tên và hình ảnh của nhiều game là nhãn hiệu hoặc có bản quyền. Các game như
Catan, Carcassonne, Stratego, Cluedo/Clue, Battleship, Connect Four và Othello phải phát hành dưới **tên riêng** của dự
án, với **hình vẽ riêng**, và luật **diễn đạt bằng lời của mình**. Không chép nguyên văn rulebook, không dùng logo, hình
minh hoạ hay tên nhân vật gốc. Tài liệu này chỉ dùng tên thương mại để người đọc nhận ra game đang nói tới. Game cổ
điển (cờ vua, cờ tướng, cờ vây, Reversi, Gomoku, Ô ăn quan…) không vướng nhãn hiệu về tên gọi chung, nhưng hình quân và
bàn cờ vẫn phải tự vẽ hoặc dùng tài nguyên có giấy phép phù hợp.
