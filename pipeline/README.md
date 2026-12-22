# pipeline: luật chữ thành biến thể Rule Spec

Nhận mô tả một biến thể bằng lời (so với một game trong `games/`), nhờ LLM viết diff trên Rule Spec
([ADR 0006](../docs/adr/0006-structural-variants.md)), rồi để engine kiểm chứng qua `gm` CLI. LLM chỉ đề xuất; spec có
hợp lệ và test có qua hay không là do engine trả lời.

```
mô tả → phân rã mệnh đề → (hỏi nếu mơ hồ) → diff → kiểm schema, áp bằng engine
      → sinh case → chạy case trên engine → mô phỏng ván ngẫu nhiên → (hỏi nếu bất thường) → chốt phiên bản
                    ↑______________ sửa, tối đa 3 vòng _______________|
```

| Bước | Bắt được gì |
| --- | --- |
| Kiểm schema và áp diff | Sai định dạng, đường dẫn không có, tên không khai báo, diff không đổi luật nào |
| Case | Luật chạy khác mô tả. Case viết từ luật bằng lời, bước này không thấy diff; mỗi mệnh đề thay đổi phải có case, và phải có case trượt trên game gốc |
| Mô phỏng (40 ván ngẫu nhiên mỗi cấu hình) | Không có nước đầu tiên, ván không kết thúc, mọi ván đều hoà, một ghế luôn thắng, hành động mới không bao giờ dùng được |

Bước sửa được đổi case khi case tính nhầm, nhưng không được giảm số case. Mọi lần đổi đều nằm trong lịch sử.

## Cài đặt

Cần Python ≥ 3.11, [uv](https://docs.astral.sh/uv/) và `gm`:

```sh
cargo build --release -p gm-cli     # hoặc đặt GM_BIN trỏ tới file gm có sẵn
cd pipeline && uv sync --locked
```

## Dịch một biến thể

```sh
export ANTHROPIC_API_KEY=...        # chỉ đọc từ biến môi trường
uv run gm-pipeline build --llm anthropic --base mnk --id caro-thua \
  --text "Chơi như caro nhưng ai tạo được k quân liền nhau trước thì thua."
```

- Câu hỏi hiện ở terminal. `--assume-defaults` tự lấy lựa chọn mặc định; `--no-input` dừng và in câu hỏi (mã thoát 3).
- `--max-usd` là trần chi phí của biến thể (mặc định 2 USD). Trước mỗi lần gọi, pipeline tính chi phí lớn nhất có thể của
  lần đó (ước lượng dư token đầu vào, cộng `max_tokens`), giảm `max_tokens` cho vừa phần còn lại, hoặc dừng nếu không đủ.
- `--model`: `claude-opus-5-6` (mặc định), `claude-opus-5-5`, `claude-sonnet-5-6`. Mô hình chưa có giá trong `budget.py` bị
  từ chối vì không áp được trần. `claude-opus-5-6` yêu cầu tổ chức cho phép lưu dữ liệu 30 ngày.
- Trạng thái trả về: `finalized`, `cached`, `needs_input`, `unsupported` (engine chưa có primitive cần thiết), `failed`,
  `budget_exceeded`, `llm_error`.

Kết quả nằm trong `pipeline/.store/` (không commit; đổi bằng `--store`):

```
variants/<id>/v<N>/{diff,spec,tests,meta}.json   phiên bản đã chốt; meta có mệnh đề, câu trả lời, lịch sử, chi phí
cache/<khoá>.json                                cùng mô tả, spec gốc, mô hình, lời nhắc → dùng lại, không gọi LLM
runs/<thời điểm>-<id>-*/                         lần chạy không chốt được, kèm ứng viên cuối
```

Trước khi dùng lại bản trong cache, pipeline áp lại diff và chạy lại case bằng engine hiện tại. `gm-pipeline history <id>`
liệt kê các phiên bản. Thử bản đã chốt: `gm sim --game pipeline/.store/variants/<id>/v1/spec.json`.

## Đánh giá trên bộ tham chiếu

```sh
uv run gm-pipeline eval --llm anthropic --only mnk-misere                      # thử một biến thể trước
uv run gm-pipeline eval --llm anthropic --max-total-usd 10 --out eval.json     # cả bộ
```

Mỗi `games/*/variants/*.ref.json` có đề bài (`rule_text`) và đáp án (`cases`). LLM chỉ nhận đề bài, dưới một id trung
tính; đáp án chỉ đi vào `gm reftest` sau khi spec đã chốt, và kết quả chấm không quay lại LLM. Khi đánh giá, mọi câu hỏi
lấy lựa chọn mặc định.

Đề bài không nói tên của hành động hay preset mới (ví dụ `retreat`, `connect-4`), nên báo cáo có hai cột: chấm nguyên tên,
và chấm sau khi ghép tên nếu mỗi bên có đúng một tên mới. Không ghép được thì báo `name_mismatch`, cần người xem lại.

## Phát triển

```sh
uv run ruff format --check . && uv run ruff check . && uv run pytest
```

Test cần `gm`, dùng LLM giả (`ScriptedLlm`) và chặn mọi kết nối mạng. `--llm scripted --script <file>` chạy CLI với các
câu trả lời soạn sẵn: mảng JSON gồm `{"step", "data"}`, `data` theo `schemas.py`.

Thêm nhà cung cấp khác: viết một lớp có `model`, `price` và `complete(Request) -> Reply` như trong `llm.py`. Đổi lời nhắc
thì tăng `PROMPT_VERSION`.

## Giới hạn

- Chỉ dịch biến thể của game đã có spec, chưa sinh spec cho game hoàn toàn mới.
- Case và diff cùng do LLM viết, nên hiểu sai đề theo cùng một cách vẫn có thể qua. Bộ tham chiếu viết tay dùng để đo tỉ
  lệ đó.
