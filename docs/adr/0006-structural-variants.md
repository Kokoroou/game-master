# ADR 0006: Biến thể cấu trúc (diff trên Rule Spec), phả hệ game và bộ test tham chiếu

- Trạng thái: chấp nhận (GĐ2)
- Ngày: 2026-12-19
- Phạm vi: `crates/gm-core` (`diff`, `lineage`, `reftest`), `crates/gm-cli`, `games/`
- Bổ sung cho ADR 0002 (biến thể tham số, mã băm)

## Bối cảnh

Biến thể tham số (ADR 0002) chỉ đổi được những gì spec gốc đã khai báo thành `parameters`. GĐ2 cần biến thể
**cấu trúc**: thêm, bớt, sửa hành động hoặc điều kiện mà spec gốc không lường trước. Câu hỏi nghiên cứu số 1
(`docs/research/literature-survey.md`) là sinh *diff* trên spec từ luật bằng chữ rồi kiểm bằng mô phỏng, nên diff
phải là dữ liệu: dễ cho LLM sinh, dễ kiểm, áp được lên đúng spec gốc, và có bộ test tham chiếu viết tay độc lập với
pipeline. Đồng thời người dùng cần thấy các game liên quan với nhau thế nào (cây phả hệ).

## Quyết định

### 1. Định dạng diff (`games/<gốc>/variants/<id>.json`, schema `games/schema/spec-diff.v0.json`)

```json
{
  "diff_version": "0",
  "id": "mnk-gravity",
  "name": "Caro thả quân (trọng lực)",
  "description": "…mô tả đầy đủ của biến thể (để trống thì giữ mô tả gốc)…",
  "base": "mnk",
  "base_hash": "ee11…",
  "relation_note": "Thêm điều kiện trọng lực khi đặt quân",
  "ops": [
    {"op": "add", "path": "/actions/@place/precondition/-", "value": {"any": ["…"]}},
    {"op": "add", "path": "/presets/connect-4", "value": {"params": {"m": 6, "n": 7, "k": 4}}}
  ]
}
```

- Phép toán theo tinh thần RFC 6902 (JSON Patch): `add`, `remove`, `replace`, `test`. `path` là JSON Pointer (RFC
  6901, có thoát `~0`/`~1`).
- **Bộ chọn theo id**: trong mảng, đoạn `@x` chọn phần tử có `id == "x"` (phần tử không có `id` thì so `name`), phải
  khớp đúng một phần tử. Nhờ vậy diff không phụ thuộc thứ tự hành động, pha, biến trạng thái, tham số trong spec gốc
  (có test đảo thứ tự hành động của spec gốc). Chỉ số số nguyên và `-` (cuối mảng, chỉ cho `add`) vẫn dùng được.
- `test` dùng để chặn trôi spec gốc (ví dụ khẳng định kết quả cũ trước khi `replace`). `base_hash` (tuỳ chọn) ghim
  mã băm của spec gốc *như đã viết* (chưa giải tham số), áp lên spec gốc khác là lỗi.
- Diff áp lên spec **chưa giải** tham số, nên biến thể giữ nguyên `parameters`/`presets` và có thể thêm preset mới.

**Áp diff** (`apply_diff`): kiểm `diff_version`, `base`, `base_hash` → áp lần lượt từng phép (lỗi ghi rõ phép thứ mấy,
đường dẫn nào) → đọc lại thành `RuleSpec` (serde `deny_unknown_fields` = kiểm schema) → đặt `id`, `name`,
`description`, `lineage = {variant_of: base, relation_note}` → biên dịch với biến thể mặc định **và mọi preset**.

**Mã băm**: không có cơ chế riêng. Spec kết quả được giải tham số và băm như mọi spec (ADR 0002), nên một biến thể
cấu trúc viết bằng diff và cùng luật đó viết tay thành spec đầy đủ cho cùng mã băm. Ván chơi trên biến thể vẫn
phát lại được bằng `GameRecord` như cũ (`game` = id biến thể).

**Sinh diff** (`make_diff`, `gm variant diff A B`): so sánh JSON đệ quy, bỏ qua các khoá đầu (`id`, `name`,
`description`, `lineage`). Mảng có khoá (`id` hoặc `name` duy nhất) so theo khoá: phần tử bị bỏ → `remove @x`,
phần tử chung → đệ quy với `@x`, phần tử mới → `add` ở chỉ số cuối cùng (theo thứ tự tăng). Nếu phần tử chung đổi
thứ tự tương đối thì thay cả mảng. Mảng không khoá: cùng độ dài → so từng chỉ số; chỉ chèn hoặc chỉ xoá một đoạn
(giữ tiền tố, hậu tố) → `add`/`remove` theo chỉ số; còn lại thay cả mảng. Test kiểm `apply_diff(a, make_diff(a, b))
== b` cho mọi cặp spec trong repo (gốc lẫn biến thể, khác game cũng được).

CLI: `gm variant apply <diff> [--out]`, `gm variant diff <a> <b>`; mọi lệnh nhận `--game <id biến thể>` hoặc đường
dẫn file diff (`gm sim --game mnk-gravity --preset connect-4`).

### 2. Phả hệ game

- Trường tuỳ chọn `lineage {variant_of?, combines?, relation_note?}` trong spec (A, B là biến thể con của C:
  `variant_of: "C"`; D kết hợp E và F: `combines: ["E", "F"]`). **Không tính vào mã băm** (bị bỏ trước khi băm) vì
  không đổi luật; nhờ vậy mã băm caro và cá ngựa không đổi và các ván đã lưu vẫn hợp lệ.
- `games/families.json`: game truyền thống chưa có spec (Pachisi, Ludo, họ game xếp hàng).
- Preset của spec là nút con `<spec>/<preset>`; biến thể cấu trúc là nút con của spec gốc. Preset trùng mặc định của
  spec (luật gốc) khai ở `base_presets` trong `families.json`: không sinh nút hay cạnh, nút game đại diện cho nó.
- `relations: [{from, to, note}]` trong `families.json` nối hai nút không phân cấp (cạnh `related`, không có chiều):
  không tính vào kiểm chu trình và kiểm một cha; không được trỏ vào chính nó hay lặp lại (kể cả đảo chiều).
- `gm lineage --format json|mermaid` dựng đồ thị, kiểm id trùng, cạnh trỏ tới nút không có, nút là biến thể của hơn
  một cha (khi đó dùng `combines`), chu trình. `games/lineage.json` sinh từ lệnh này; test báo lỗi nếu file cũ.

Định dạng `games/lineage.json` (web dựng trang sơ đồ từ đây):

```json
{
  "nodes": [{"id": "mnk", "name": "Cờ caro m,n,k", "kind": "game", "spec": "games/mnk/spec.json", "note": "…"}],
  "edges": [{"from": "mnk-gravity", "to": "mnk", "kind": "variant_of"}]
}
```

`from` là con (hoặc game kết hợp), `to` là cha (hoặc thành phần); cạnh `related` có thêm `note` (bỏ khi rỗng). Trường thêm trên nút: `kind` (`game`, `preset`,
`variant`, `family`), `preset` (tên preset), `note` (ghi chú quan hệ); nút sắp theo `id`, cạnh theo `(from, to, kind)`.

### 3. Bộ test tham chiếu viết tay (`<id>.ref.json`, schema `games/schema/ref-suite.v0.json`)

Mỗi biến thể có một file cạnh diff: `rule_text` là luật bằng chữ (tiếng Việt, mô tả so với game gốc) — **đầu vào của
pipeline GĐ2** — và các `cases`: tham số, số người, seed, chuỗi nước đi từ đầu ván (kể cả kết quả xúc xắc dạng
`{"action": "chance", "args": {"outcome": i}}`), rồi điều phải đúng: `legal`, `illegal`, `legal_count`, `terminal`,
`winner` (`null` = hoà), `returns`, `state` (JSON phải *chứa trong* ảnh chụp trạng thái). Bộ test viết **trước** khi
chạy pipeline và không phụ thuộc cách spec được sinh ra. `gm reftest <file> [--spec <id|đường dẫn|diff>]` chấm một
spec bất kỳ (ví dụ spec do LLM sinh).

Test của repo kiểm: mọi biến thể có bộ test, bộ test qua với diff vàng, và **ít nhất một case trượt trên game gốc**
(bộ test phân biệt được biến thể với gốc, tránh test rỗng).

## Phương án đã loại

- **JSON Patch thuần (chỉ số mảng)**: diff gãy khi spec gốc thêm hoặc đổi thứ tự hành động; LLM cũng hay đếm sai chỉ
  số. Bộ chọn `@id` giải cả hai.
- **JSON Merge Patch (RFC 7396)**: không sửa được phần tử trong mảng (hành động, điều kiện đều là mảng).
- **Phép toán ngữ nghĩa riêng (`add_action`, `add_precondition`…)**: dễ đọc hơn nhưng phải thêm phép cho mỗi phần
  mới của spec; con trỏ + bộ chọn id phủ mọi phần hiện có và sau này với 4 phép.
- **Tính `lineage` vào mã băm**: đổi mã băm mọi spec khi chỉ sửa ghi chú phả hệ, làm hỏng ván đã lưu.

## Hệ quả

- Bộ 10 biến thể cấu trúc cho GĐ2 (mỗi biến thể 2–4 case viết tay, đều phân biệt được với game gốc):

  | Biến thể | Gốc | Loại thay đổi |
  | --- | --- | --- |
  | `mnk-exact` | caro | sửa điều kiện thắng (thêm `exact`) |
  | `mnk-misere` | caro | sửa kết quả (đảo người thắng) |
  | `mnk-center-first` | caro | thêm tiền điều kiện cho hành động |
  | `mnk-gravity` | caro | thêm tiền điều kiện + thêm preset 6×7, k = 4 |
  | `mnk-no-diagonal` | caro | bớt thành phần (hướng chéo của bàn) |
  | `ludo-no-capture` | cá ngựa | bớt hiệu ứng (đá quân) |
  | `ludo-first-home` | cá ngựa | sửa điều kiện thắng |
  | `ludo-retreat` | cá ngựa | thêm hành động mới vào một pha |
  | `harvest-catchup` | Mùa vụ | thêm hiệu ứng có điều kiện (bù người đi sau) |
  | `harvest-calm` | Mùa vụ | sửa và bớt hiệu ứng của sự kiện may rủi |

- Diff có thể làm spec không chơi được dù biên dịch được (ví dụ caro mở đầu ở tâm trên bàn chẵn: người đi trước
  không có nước nào nên hoà ngay). Kiểm bằng mô phỏng (`gm report`) là bước sau của pipeline, không thuộc `apply_diff`.
- Web và Worker hiện chỉ nạp spec gốc; chơi biến thể cấu trúc trên web cần nhúng spec đã áp diff (việc sau).
