# ADR 0004: Primitive đường đua và spec cờ cá ngựa

- Trạng thái: chấp nhận (GĐ1)
- Ngày: 2026-12-19
- Phạm vi: `crates/gm-core`, `crates/gm-cli`, `games/ludo`, `games/schema`
- Bổ sung cho ADR 0002 (mục "Cờ cá ngựa cần thêm gì (GĐ1)")

## Bối cảnh

Cổng GĐ1 cần chơi trọn một ván cờ cá ngựa với luật gốc và một biến thể. ADR 0002 giữ cố định interface engine
(`new_game`, `legal_moves`, `apply`, `is_terminal`, `returns`, `State::to_json/from_json`, nút may rủi, `replay`,
`GameRecord`) và chỉ cho phép **thêm** primitive vào Rule Spec v0. Luật là dữ liệu: `gm-core` không có dòng nào
riêng cho cá ngựa; các primitive dưới đây dùng được cho mọi game đường đua (quân đi theo một đường riêng của mỗi
ghế, đá quân, ô an toàn).

## Quyết định

### 1. Primitive mới (đều là trường tuỳ chọn hoặc biến thể enum mới)

Spec caro không đổi; mã băm `mnk` giữ nguyên (`f6039692…` cho tictactoe). JSON Schema đã sinh lại.

| Phần | Khoá JSON | Ý nghĩa |
| --- | --- | --- |
| Bàn | `board: {"graph": {cells, tags?, tracks?}}` | Bàn `cells` ô đánh số `0..cells`, không có hình học lưới. `tags`: tập ô có tên, ví dụ `{"safe": [0, 13]}`. `tracks[{id, per_seat}]`: mỗi ghế một đường đi (danh sách ô có thứ tự) |
| Đoạn đường | `per_seat[s] = [{from, count, wrap?: {base, size}}]` | `count` ô liên tiếp từ `from`; có `wrap` thì quấn trên vòng `base..base+size`. Ghép các đoạn thành đường của ghế `s`; cần đủ đường cho `players.max` ghế |
| Quân theo đường | `pieces[{id, per_player, track}]` | Mỗi ghế có `per_player` quân (hằng, được dùng `{"param"}`), đánh số `0..per_player`, đều bắt đầu trong chuồng. Vị trí là **progress**: chỉ số trên đường của chủ quân, `-1` = trong chuồng, chỉ số cuối = đích. Nhiều quân được đứng chung một ô |
| Tham chiếu quân | `PieceRef = {kind, owner: PlayerRef, index: IntExpr}` | Chọn quân trong điều kiện/hiệu ứng; đối số hành động chọn quân dùng domain `range` sẵn có |
| `IntExpr` | `{"progress": PieceRef}` | progress của quân |
| | `{"track_cell": {piece, progress}}` | ô ở chỉ số `progress` trên đường của chủ quân; `-1` nếu ngoài đường |
| | `{"count_pieces": {kind, owner, min_progress?, max_progress?}}` | số quân của `owner` có progress trong khoảng (mặc định cả khoảng, gồm chuồng) |
| | `{"min": [..]}`, `{"max": [..]}` | nhỏ nhất / lớn nhất (danh sách không rỗng) |
| `Cond` | `cell_opponent {cell, player}` | ô có quân (đặt hoặc theo đường) của ghế khác `player` |
| | `cell_tagged {cell, tag}` | ô thuộc tag |
| | `path_clear {piece, steps}` | các ô **nằm giữa** vị trí hiện tại và vị trí đi thêm `steps` bước (đích bị chặn bởi cuối đường) không có quân nào; quân trong chuồng coi như đứng trước chỉ số 0 |
| `Effect` | `move_piece {piece, to}` | đặt progress (`-1` = về chuồng); ngoài `-1..=cuối` là lỗi spec |
| | `capture {cell, player}` | mọi quân theo đường trên `cell` không thuộc `player` về chuồng |
| | `if {cond, then?, else?}` | rẽ nhánh hiệu ứng |

Đổi nghĩa có tính cộng thêm: `cell_empty`, `cell_owner`, `board_full` nay tính cả quân theo đường (với game không có
quân theo đường thì giống hệt trước). `line` trên bàn `graph` luôn sai (không có hướng). `place` từ chối quân theo
đường (lỗi khi nạp spec).

So với dự kiến trong ADR 0002: domain `piece_of` không cần (dùng `range 0..pieces-1`); `move_along` thay bằng
`move_piece` + `min` (đi quá đích hay không là điều kiện trong spec); `send_home` thành `capture`; `extra_turn` làm
bằng `if` + `set_phase` (không `end_turn`); `piece_at`/`all_pieces_home` thay bằng `progress`/`count_pieces`.

### 2. Hình JSON của `State` với quân theo đường

`StateSnapshot` có thêm khoá `pieces` (bị bỏ khi game không có quân theo đường, nên JSON của caro không đổi):

```json
{
  "game": "ludo",
  "phase": "move",
  "current_player": 1,
  "chance": null,
  "board": {"rows": 1, "cols": 76, "cells": [null, "… 76 phần tử, null với cá ngựa"]},
  "vars": {"global": {"roll": 2, "streak": 0, "captured": 0}, "per_player": {}},
  "pieces": [
    {"kind": "horse", "owner": 0, "index": 0, "progress": -1, "cell": null, "finished": false},
    {"kind": "horse", "owner": 1, "index": 2, "progress": 7, "cell": 20, "finished": false},
    {"kind": "horse", "owner": 2, "index": 0, "progress": 56, "cell": 69, "finished": true}
  ],
  "…": "các khoá khác như ADR 0002"
}
```

- `pieces` xếp theo loại quân, rồi ghế, rồi `index`; đủ `per_player × players` phần tử.
- `progress = -1` ⇒ trong chuồng, `cell = null`. `finished = true` khi ở chỉ số cuối của đường (đích).
- Bàn `graph` báo `rows = 1`, `cols = cells` để công thức `index = row * cols + col` vẫn đúng.
- `State::from_json` kiểm tra số quân, trùng quân, progress trong `-1..=cuối`; `cell`/`finished` chỉ để hiển thị
  (suy ra lại khi khôi phục).

### 3. Cờ cá ngựa (`games/ludo/spec.json`, id `ludo`, "Cờ cá ngựa")

**Đánh số ô** (web vẽ bàn từ đây): đường vòng chung `0..51` theo chiều kim đồng hồ; ghế `s` ra quân ở ô `13s`
(tag `start`); cột về đích của ghế `s` là ô `52 + 6s .. 57 + 6s` (ô cuối là đích). Đường của ghế `s`: 51 ô vòng
`13s, 13s+1, … (mod 52)` (progress `0..50`), rồi 6 ô cột về đích (progress `51..56`); progress `56` là đích. Tag
`safe` = `{0, 8, 13, 21, 26, 34, 39, 47}` (ô xuất quân và ô sao, chỉ có tác dụng khi `safe_cells = 1`). Với 2–3
người, dùng các ghế `0..players-1` (màu kề nhau).

**Luật gốc** (diễn đạt lại theo luật dân gian phổ biến, rút gọn; không chép rulebook):

- 2–4 người, mỗi người 4 ngựa trong chuồng, một xúc xắc 6 mặt. Lượt gồm pha `start` (tung) → `move` (đi).
- Tung được 6 thì được ra một ngựa lên ô xuất quân, trừ khi ô đó có ngựa nhà; có ngựa đối phương thì đá về chuồng.
- Ngựa đi đúng số chấm. Không được đi qua ô có ngựa (bất kể màu), không được dừng trên ngựa nhà; dừng đúng ô có
  ngựa đối phương thì đá nó về chuồng. Riêng đích cho nhiều ngựa nhà đứng chung.
- Vào đích phải đúng số chấm.
- Tung 6 thì được tung thêm (pha `again`); tung 6 lần thứ 3 liên tiếp trong lượt thì mất lượt ngay.
- Không có nước đi thì `pass` (bỏ lượt, kể cả khi vừa tung 6).
- Ai đưa đủ ngựa về đích trước thắng: `returns` = 1 cho người thắng, 0 cho người khác (2, 3 hay 4 người).

**Tham số:** `pieces` (1–4), `enter_on_one`, `bonus_roll_on_six`, `six_limit` (2–10), `exact_finish`, `no_jump`,
`safe_cells`, `bonus_roll_on_capture` (cờ 0/1). **Preset:** `dan-gian` (luật gốc), `ve-dich-tu-do` (dư bước vẫn
vào đích), `ra-quan-1-6`, `nhay-qua-o-an-toan` (được nhảy qua, có ô an toàn, đá được thì tung thêm), `nhanh-2-ngua`.

`six_limit = 1` bị loại khỏi khoảng hợp lệ: khi đó mọi lần ra 6 đều mất lượt nên không ngựa nào ra được và ván
không bao giờ kết thúc (proptest phát hiện).

## Phương án đã loại

- **Lưu vị trí quân theo ô** thay vì progress: phải tìm lại chỉ số trên đường mỗi nước, và ô vòng chung không cho
  biết quân đã đi được bao xa (cần cho đích, cột về đích). Progress + bảng đường giải cả hai.
- **Liệt kê từng ô của đường trong JSON**: 4 × 57 số, dễ sai; đoạn `{from, count, wrap}` gọn và vẫn tổng quát.
- **Xếp hạng nhiều người (`outcome: ranking`)** chưa làm: luật gốc kết thúc khi có người thắng đầu tiên; xếp hạng
  cần bỏ ghế đã về đích khỏi vòng lượt, để lại khi có game cần.

## Hệ quả

- Hiệu năng (bản release, 1 lõi, máy dev, `gm bench`): cá ngựa 4 người ~1.500 ván ngẫu nhiên/giây (~1.556
  nước/ván kể cả tung và kết quả xúc xắc, ~2,3 triệu nước/giây); 2 người ~4.000 ván/giây. Phát lại một ván 4 người
  trung bình ~0,26 ms, lâu nhất ~0,5 ms (mục tiêu < 10 ms). Caro không chậm đi (~2.900 ván/giây 15×15).
- Báo cáo cân bằng nhỏ (`gm report --game ludo --players 4 --games 1000 --skill-games 100 --seed 1`): tỉ lệ thắng
  ghế 0–3 là 24,0 / 25,8 / 25,0 / 25,2% (không lệch đáng kể); trung bình 1.030 nước người chơi/ván; `mcts:100` thắng
  31% (KTC 95% 22,8–40,6%) trước 3 bot ngẫu nhiên; không ván nào chạm giới hạn 10.000 nước.
- `gm play/simulate/bench/sim/report --game ludo` chạy được (spec nhúng sẵn trong `gm`); `gm play` hiển thị vị trí
  ngựa và nhận số thứ tự ngựa, tên hành động (`roll`, `pass`) hoặc Enter cho nước duy nhất.
