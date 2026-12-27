# ADR 0010: Bot có hàm đánh giá, viết bằng dữ liệu

- Trạng thái: chấp nhận (GĐ2)
- Ngày: 2026-12-22
- Phạm vi: `crates/gm-bot` (`guided.rs`, `heuristic.rs`), `games/<id>/bot.json`, `crates/gm-core` (`compile_seat_expr`,
  `eval_seat`), chuỗi bot ở `gm-cli`, `gm-wasm`, `gm-mcp`
- Bổ sung cho ADR 0003 (MCTS nhiều người). `MctsBot` không đổi.

## Bối cảnh

MCTS của ADR 0003 không biết gì về game: mỗi mô phỏng đi ngẫu nhiên tới hết ván. Với caro, cờ cá ngựa và Mùa vụ như vậy
là đủ. Với các game bàn cờ mới thì có hai vấn đề đo được:

- **Yếu ở chỗ người mới cũng thấy.** Ở Nối điểm tạo ô 3×3, trong các thế còn nước an toàn, MCTS 1.000 mô phỏng vẫn chọn
  nối cạnh thứ ba (cho không một ô) ở hơn nửa số thế. Thêm mô phỏng không giúp: 100 mô phỏng cũng ở mức đó.
- **Chậm.** Ván Cờ Mill, Cờ đam, Cờ gánh đi bừa rất dài, nên một mô phỏng tốn khoảng 0,3 đến 3,5 ms.

## Quyết định

### 1. Hàm đánh giá là dữ liệu: `games/<id>/bot.json`

```json
{
  "bot_version": "0",
  "game": "kalah",
  "description": "Số hạt trong kho của mình.",
  "exploration_percent": 15,
  "score": { "...": "IntExpr" },
  "scale": 8
}
```

- `score` là điểm của **một ghế**, viết bằng `IntExpr` của Rule Spec: số nguyên, có chặn trên, cùng trình thông dịch với
  luật. `{"arg": "seat"}` là số ghế; `"each"` là ghế đó ở chỗ cần một người chơi. `{"param": ..}` lấy giá trị của biến thể
  đang chơi, nên một file dùng cho mọi preset.
- Phần hơn của một ghế là điểm của nó trừ điểm cao nhất trong các ghế khác. Phần thưởng số nguyên là
  `nửa + (nửa − 1) × hơn / (|hơn| + scale)`: luôn nằm hẳn giữa thua (0) và thắng, nên không điểm nào bằng được một
  ván thắng thật.
- File nằm **ngoài** `spec.json`. Bot không phải luật: đổi cách bot nghĩ không được đổi `spec_hash` và làm hỏng ván đã lưu.
- Không có dòng Rust nào cho riêng một game. File không biên dịch được với spec đang chơi (ví dụ biến thể cấu trúc có
  mã khác) thì bot là MCTS thuần.

### 2. Tìm kiếm: UCT không đi ngẫu nhiên (`GuidedBot`)

Mỗi vòng đi từ gốc xuống một lá theo UCT, tạo **mọi** con của lá, chấm từng con (con đã hết ván thì lấy kết quả thật),
rồi truyền ngược giá trị của con tốt nhất đối với người đang đi ở lá. Phần còn lại như ADR 0003: mỗi ghế một giá trị
(max^n), nút may rủi lấy mẫu theo seed, `detmath` cho phép tính số thực. Gốc chỉ có một nước thì trả ngay; có nước thắng
ngay thì chọn nước đó.

### 3. Mức và chuỗi bot

- `guided:N[:C]` là bot mới, `mcts:N[:C]` vẫn là MCTS thuần.
- `easy` / `medium` / `hard` (100 / 1.000 / 5.000 vòng) dùng `guided` nếu game có `bot.json`, ngược lại dùng `mcts`
  (`Level::spec_for`). Caro, cá ngựa và Mùa vụ không có `bot.json` nên không đổi nước nào; một bộ nước đi ghi bằng mã trước
  thay đổi này được giữ làm test (`tests/plain_bots_golden.rs`).
- Báo cáo cân bằng tiếp tục dùng MCTS thuần để so được với các báo cáo đã công bố.

### 4. Các hàm đánh giá

| Game | Điểm của một ghế |
| --- | --- |
| Kalah | hạt trong kho |
| Ô ăn quan | dân và quan (quy đổi) đã ăn, trừ hai lần số dân đang nợ |
| Nối điểm tạo ô | ô đã giành, cộng ô đã có ba cạnh nếu đang tới lượt |
| Cờ Mill | 10 × số quân, 10 × quân sắp được bắt, số điểm trống kề quân mình |
| Cờ lật | 30 × góc, −12 và −5 cho quân cạnh góc còn trống, 3 × số ô đặt được |
| Cờ đam | quân 10, vua 16, cộng 6 nếu tới lượt và đang có nước ăn |
| Cờ gánh | 4 × số quân, số điểm trống kề quân mình |
| Oware | 4 × hạt đã ăn, hạt đang ở phía mình |
| Đột phá | 5 × số quân, thưởng quân ở bốn, ba và hai hàng gần đích |
| Cáo và chó săn | chỉ chấm cho cáo: hàng đã leo, 3 × số chó đã vượt qua, số ô đi được |
| Cờ vua | giá trị quân (tốt 10, mã 32, tượng 33, xe 50, hậu 90), tốt gần phong cấp, quân ở 16 ô giữa, mã và tượng đã ra quân, số ô khống chế ở bốn hàng giữa; trừ quân đang bị ăn được khi tới lượt đối thủ |
| Cờ tướng | giá trị quân (tốt 10, sĩ và tượng 20, mã 40, pháo 45, xe 90), tốt đã qua sông, mã và xe đã rời hàng cuối; trừ quân đang bị ăn được khi tới lượt đối thủ |

## Số đo

100 ván mỗi dòng (Cờ gánh cùng số vòng: 30 ván), seed 2026. Hai ván liền nhau chung hai nước mở đầu ngẫu nhiên và đổi ghế,
nên mỗi bên giữ mỗi ghế đúng một nửa số ván. Hoà tính nửa điểm; trong ngoặc là khoảng Wilson 95%. Mã native, tối đa hai
luồng, máy dùng chung với việc khác nên cột "cùng 20 ms" có nhiễu.

| Game | Dễ so với ngẫu nhiên | cùng 100 vòng so với `mcts:100` | cùng 20 ms/nước so với MCTS |
| --- | --- | --- | --- |
| Kalah | 99% [94,6; 99,8] | 87% [79,0; 92,2] | 85% [76,7; 90,7] |
| Ô ăn quan | 100% [96,3; 100,0] | 86,5% [78,4; 91,9] | 75,5% [66,2; 82,9] |
| Nối điểm tạo ô 3×3 | 100% [96,3; 100,0] | 99% [94,6; 99,8] | 97% [91,5; 99,0] |
| Nối điểm tạo ô 5×5 | 100% [96,3; 100,0] | 100% [96,3; 100,0] | 100% [96,3; 100,0] |
| Cờ Mill | 100% [96,3; 100,0] | 100% [96,3; 100,0] | 100% [96,3; 100,0] |
| Cờ lật 6×6 | 100% [96,3; 100,0] | 89,5% [82,0; 94,1] | 85% [76,7; 90,7] |
| Cờ lật 8×8 | 100% [96,3; 100,0] | 96% [90,2; 98,4] | 93% [86,3; 96,6] |
| Cờ đam | 100% [96,3; 100,0] | 92,5% [85,6; 96,2] | 99% [94,6; 99,8] |
| Cờ gánh | 100% [96,3; 100,0] | 100% [88,6; 100,0] | 100% [96,3; 100,0] |
| Oware | 100% [96,3; 100,0] | 100% [96,3; 100,0] | 100% [96,3; 100,0] |
| Đột phá | 100% [96,3; 100,0] | 100% [96,3; 100,0] | 100% [96,3; 100,0] |
| Cáo và chó săn | 100% [96,3; 100,0] | 64% [54,2; 72,7] | 62% [52,2; 70,9] |

- Cả mười game trong bảng đều hơn MCTS thuần ở cả hai cách so (cận dưới của khoảng trên 50%), nên cả mười dùng `bot.json`.
- **Cùng số vòng không phải cùng công sức**: một vòng `guided` chấm mọi con của lá, một vòng `mcts` chơi một ván ngẫu
  nhiên. Vì vậy có thêm cột cùng thời gian.
- **Cáo và chó săn hơn ít nhất.** Cầm cáo, bot mới thắng cả 50 ván ở cả hai cách so. MCTS cầm chó vì vậy thua hết. Cầm chó, bot mới chỉ thắng 28% (cùng số
  vòng) và 24% (cùng thời gian), dù chó thắng nếu chơi hoàn hảo (ADR 0012). Bot này chưa giữ được hàng chó.
- **Ô ăn quan phụ thuộc ghế.** Cùng thời gian, bot mới thắng 94% khi đi trước nhưng 57% khi đi sau.
- Nối điểm tạo ô 3×3 so với lời giải đầy đủ: trong 200 thế còn nước an toàn, `guided:100` cho không ô ở 9% số thế
  (`mcts:100`: 53%), `guided:1000` ở 5,5% (`mcts:1000`: 56,5%). Mức Dễ vẫn có lúc đi hớ.

### Cờ vua và Cờ tướng

Cùng cách đo, seed 2026, tối đa bốn luồng. Số ván ghi ở đầu cột.

| Game | Dễ so với ngẫu nhiên [100 ván] | cùng 100 vòng so với `mcts:100` [40 ván] | cùng 20 ms/nước so với MCTS [100 ván] | Trung bình so với Dễ [40 ván] |
| --- | --- | --- | --- | --- |
| Cờ vua | 100% [96,3; 100,0] | 100% [91,2; 100,0] | 100% [96,3; 100,0] | 82,5% [68,0; 91,3] |
| Cờ tướng | 100% [96,3; 100,0] | 100% [91,2; 100,0] | 100% [96,3; 100,0] | 72,5% [57,2; 83,9] |

- MCTS thuần ở hai game này rất yếu: một ván ngẫu nhiên dài hơn 300 nước, nên 20 ms chỉ đủ vài mô phỏng.
- Phần trừ quân đang bị ăn được đáng giá nhất: không có nó, bot chấm điểm ngay sau khi ăn quân mà không thấy nước ăn trả.
- Mức Khó, và sức cờ so với người hay chương trình cờ khác, chưa đo.

Chưa đo: đấu với người, đấu với chương trình khác, mức Khó so với MCTS cùng số vòng, và hầu hết các preset không phải
mặc định. Hệ số được chọn bằng các loạt đấu ngắn, không phải kết quả tối ưu.

## Phương án đã loại

- **Cắt ván ngẫu nhiên sau vài nước rồi chấm điểm.** Đã cài và đo ở Kalah, Ô ăn quan, Nối điểm tạo ô và Cờ đam với 0, 3
  hoặc 10 nước (40 ván mỗi cấu hình): đi thêm nước không giúp rõ ở game nào, và yếu đi ở Ô ăn quan, Nối điểm tạo ô. Khi chỉ chấm một con ngẫu nhiên của lá, giá trị của một
  nước là trung bình trên các nước trả lời bừa, nên nước để đối thủ ăn ngay vẫn được điểm cao. Tạo mọi con và lấy con tốt
  nhất bỏ được sai lệch đó.
- **Alpha-beta.** Mạnh cho game hai người đủ thông tin, nhưng không dùng chung được cho game nhiều người và có xúc xắc.
  Về sau được thêm làm bot riêng cho game hai người không may rủi ([ADR 0018](0018-bot-greedy-alphabeta.md)).
- **Viết hàm đánh giá bằng Rust cho từng game.** Nhanh hơn, nhưng trái nguyên tắc luật là dữ liệu, và người đóng góp game
  mới sẽ phải sửa mã.
- **Đặt trong `spec.json`.** Mỗi lần chỉnh hệ số sẽ đổi `spec_hash`.

## Hệ quả

- Thêm bot cho game mới: tạo `bot.json`, thêm một dòng vào danh sách `BUILTIN_BOTS` (`heuristic_games.rs`), đo bằng
  `cargo run --release -p gm-bot --example duel` (xem `crates/gm-bot/README.md`). Không hơn MCTS thì không thêm file.
- `gm-core` có thêm `Game::compile_seat_expr` và `State::eval_seat`. Không primitive nào mới, không spec nào đổi.
- Chấm điểm bằng trình thông dịch vẫn tốn: một vòng ở Cờ lật 10×10 chậm hơn nhiều so với Kalah. Trang `/play` tắt mức
  quá chậm theo thời gian đo bằng gói wasm (`apps/web/src/engine/bots.ts`).
- Tất định giữa native và wasm được kiểm bằng `examples/determinism.rs`, nay có cả các game này.
