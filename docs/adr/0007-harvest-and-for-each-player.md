# ADR 0007: Game thứ ba "Mùa vụ" và primitive `for_each_player`

- Trạng thái: chấp nhận (GĐ2)
- Ngày: 2026-12-19
- Phạm vi: `crates/gm-core` (spec, biên dịch, trình thông dịch), `games/harvest`, `docs/research/balance`

## Bối cảnh

ROADMAP chốt game thứ ba là một game xúc xắc thu thập tài nguyên cỡ nhỏ, **tự thiết kế** (không chép game thương
mại, không dùng tên hay thuật ngữ của game nào). Đặc trưng của thể loại: một lần gieo làm **mọi người** cùng nhận tài
nguyên theo công trình của mình, rồi người đến lượt dùng tài nguyên để xây hoặc đổi. Rule Spec v0 đã có biến theo
người chơi, xúc xắc, `if`, `min`/`max`, nhưng mọi hiệu ứng chỉ nhắm một ghế cố định (`current`, `next`, `{"seat": n}`).
Phát tài nguyên cho tất cả phải viết một `if` cho từng ghế 0–3 kèm kiểm `players > s`: dài, dễ sai và không tổng
quát cho số người khác.

## Quyết định

### 1. Primitive mới (cộng thêm, spec cũ không đổi)

| Phần | JSON | Ý nghĩa |
| --- | --- | --- |
| `Effect` | `{"for_each_player": [Effect, …]}` | chạy danh sách hiệu ứng một lần cho mỗi ghế `0..players`, theo thứ tự ghế |
| `PlayerRef` | `"each"` | ghế của vòng `for_each_player` đang chạy |

- `"each"` ngoài vòng lặp và vòng lồng nhau là **lỗi khi nạp spec** (biên dịch có cờ `in_each` trong ngữ cảnh), nên
  lúc chạy không có trường hợp mơ hồ.
- Thứ tự ghế cố định `0..players` để tất định; hiệu ứng trong vòng có thể đọc biến của mọi ghế.
- `State` có thêm trường tạm `each` (luôn `None` giữa hai nước), không serialize, không tính vào so sánh trạng thái;
  JSON trạng thái và mã băm của caro, cá ngựa không đổi.
- Không có dòng Rust nào riêng cho Mùa vụ: phát tài nguyên, bão, chi phí xây, đổi 3 lấy 1 đều là dữ liệu.

### 2. Mùa vụ (`games/harvest/spec.json`, id `harvest`)

Luật (tự thiết kế cho dự án):

- 2–4 người. Mỗi người có 1 ruộng (ra lúa), 1 rừng (ra gỗ), 1 ao (ra cá), 1 lúa, 1 gỗ, 1 cá, 3 điểm.
- Đầu lượt tung một xúc xắc sáu mặt: 1–2 mùa lúa, 3–4 mùa gỗ, 5 mùa cá — mọi người nhận loại đó, mỗi công trình
  tương ứng cho 1; người tung được thêm 1. Mặt 6 là bão: mọi người mất 1 lúa và 1 gỗ (không dưới 0), người tung được
  1 cá. Cá hiếm hơn hai loại kia nên việc đổi và chọn công trình có ý nghĩa.
- Sau khi tung, làm tối đa 3 việc: xây ruộng (1 gỗ + 1 cá), rừng (1 lúa + 1 cá), ao (1 lúa + 1 gỗ) — mỗi loại tối
  đa 4, được 1 điểm và tăng sản lượng; xây nhà (2 mỗi loại) được 2 điểm; đổi 3 tài nguyên cùng loại lấy 1 loại khác.
  Hành động `end` kết thúc lượt.
- Đạt 10 điểm trước thì thắng ngay; hết 30 vòng mà chưa ai đạt thì hoà (bảo đảm kết thúc).
- `returns`: 1 cho người thắng, 0 cho người khác (như cá ngựa).

Tham số: `target` (4–30), `max_rounds` (5–200), `actions_per_turn` (1–10), `max_producers` (1–10), `trade_rate`
(2–5). Preset: `chuan` (luật chuẩn), `nhanh` (7 điểm, đổi 2 lấy 1), `dai` (15 điểm, 60 vòng, 6 công trình mỗi loại).

Bàn là `graph` 1 ô (game không dùng bàn). Phả hệ: gốc mới, `relation_note` ghi tự thiết kế.

## Kết quả sơ bộ

Báo cáo `gm report --preset chuan --seed 20261219` (3.000 ván ngẫu nhiên, 200 ván kỹ năng):
[docs/research/balance/harvest-chuan-2|3|4](../research/balance/).

| Người | Ghế 0 thắng (bot ngẫu nhiên) | `mcts:100` thắng trước bot ngẫu nhiên | Độ dài (nước, ngẫu nhiên) |
| --- | --- | --- | --- |
| 2 | 52,5% (50,7–54,3) | 98,5% | 57 |
| 3 | 36,9% (35,2–38,7) | 95,5% | 70 |
| 4 | 29,0% (27,4–30,6) | 97,0% | 82 |

- **Kỹ năng quyết định mạnh**: bot MCTS yếu nhất (100 mô phỏng) gần như luôn thắng bot ngẫu nhiên; `mcts:1000` thắng
  `mcts:100` 62% (KTC 52–71%, 100 ván). Khác cá ngựa (`mcts:100` chỉ 31% trước 3 bot ngẫu nhiên).
- **Lợi thế đi trước lớn khi chơi có kỹ năng**: `mcts:100` tự đấu, ghế cố định, 400 ván 2 người: ghế 0 thắng 66,5%
  (KTC 61,7–71,0%); 3 người 300 ván: 45,3 / 33,7 / 21,0%. Với bot ngẫu nhiên lệch nhỏ hơn nhiều, nên đây là lợi thế
  nhịp (tempo) chỉ lộ ra khi chơi tốt.
- Biến thể cấu trúc `harvest-catchup` (người đi thứ k nhận k cá ở lượt đầu) đưa 2 người tự đấu về 47,2% / 52,8% (400
  ván, KTC chứa 50%); `harvest-calm` (bỏ bão) vẫn lệch 60,8%. Đề xuất cân nhắc đưa luật bù vào luật chuẩn sau khi đo
  với bot mạnh hơn và nhiều ván hơn (việc chạy hàng loạt, xem `research/`).
- Hiệu năng (bản release, 1 lõi): 4 người ~9.500 ván ngẫu nhiên/giây; phát lại một ván ~34 µs.

## Phương án đã loại

- **Viết `if` cho từng ghế** thay vì vòng lặp: spec dài gấp 4, sai khi đổi số người tối đa, khó cho LLM sinh ở GĐ2.
- **Biến chỉ số hoá (`{"var": "res", "index": {"arg": "kind"}}`)** để gộp 3 loại tài nguyên: gọn hơn cho hành động
  đổi, nhưng là thay đổi lớn ở mô hình biến; chưa cần, để lại nếu game sau cần nhiều loại tài nguyên.
- **Kết quả "người nhiều điểm nhất thắng" khi hết vòng**: cần outcome mới (argmax, xử lý hoà điểm). Hoà khi hết vòng
  đủ cho bản đầu; trong mô phỏng không ván nào chạm giới hạn 30 vòng.
- **Bàn đồ hoạ (ô đất, giao lộ)**: vượt phạm vi "cỡ nhỏ" và dễ trùng game thương mại; tài nguyên chỉ là biến số.
