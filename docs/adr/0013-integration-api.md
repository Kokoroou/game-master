# ADR 0013: API tích hợp cho ứng dụng bên ngoài

- Trạng thái: đề xuất, chưa thi công
- Ngày: 2026-12-22
- Phạm vi: `/api/v1/*` và `/api/me/api-keys` trong `apps/api`; hợp đồng dùng chung với `crates/gm-mcp`
- Hợp đồng: [openapi.yaml](../api/openapi.yaml). Hướng dẫn: [docs/api/README.md](../api/README.md)

## Phạm vi

v1 chỉ phục vụ game **thông tin đầy đủ**: mọi người chơi thấy toàn bộ thế cờ (có thể có xúc xắc). Game có thông tin ẩn như
bài poker chưa được hỗ trợ: engine chưa biểu diễn được, và phản hồi của API trả cả thế cờ cho chủ khoá.

## Bối cảnh

Người làm ứng dụng muốn đưa engine vào sản phẩm của họ: giữ ván, hỏi nước hợp lệ, xin gợi ý nước đi. API này **không liên
quan tới tài khoản người chơi, lịch sử ván hay xếp hạng** của trang web.

Ràng buộc:

- Trước mắt chạy trên Cloudflare Worker gói miễn phí (10 ms CPU mỗi request) và D1. Bot tìm kiếm vượt mức này, nên bản đầu
  chỉ gợi ý nước **ngẫu nhiên**.
- Khi có nhu cầu thật, API phải đóng gói được thành container image (ví dụ để chạy trên Cloud Run) mà hợp đồng không đổi.
- Engine là nguồn chân lý.

## Quyết định

### 1. Phiên ván lưu trên máy chủ 24 giờ

| Thao tác | Việc |
| --- | --- |
| `GET /api/v1/games` | danh mục game |
| `POST /api/v1/sessions` | tạo phiên từ thế đầu ván hoặc từ `transcript` |
| `GET /api/v1/sessions` | liệt kê phiên còn hạn |
| `GET /api/v1/sessions/{id}` | đọc thế cờ hiện tại |
| `POST /api/v1/sessions/{id}/legal-moves` | gửi các nước mới, nhận nước hợp lệ |
| `POST /api/v1/sessions/{id}/suggest` | gửi các nước mới, nhận top nước gợi ý |
| `POST /api/v1/sessions/{id}/rewind` | lùi về một `ply` |
| `DELETE /api/v1/sessions/{id}` | xoá phiên |

- Phiên hết hạn sau 24 giờ kể từ lần gọi thành công gần nhất (`expires_at` trong phản hồi). Phiên hết hạn, không tồn tại hay
  của tài khoản khác đều trả `404 session_not_found`.
- Mỗi tài khoản giữ tối đa 10 phiên còn hạn; tạo thêm trả `409 too_many_sessions`. Người dùng tự giải phóng chỗ bằng
  `DELETE /api/v1/sessions/{id}`; danh sách phiên cho biết `session_id` khi ứng dụng làm mất.
- Phiên thuộc tài khoản, không thuộc khoá: đổi khoá không mất ván.

### 2. Khôi phục bằng `transcript`

Mọi phản hồi thế cờ có `transcript`: cả ván ở ký hiệu GMN1 ([ADR 0005](0005-game-notation.md)), luôn ghi kết quả may rủi.
Ứng dụng lưu chuỗi này; khi phiên đã hết hạn thì gửi lại vào `POST /sessions`. Máy chủ phát lại từng nước, nên lịch sử
(kể cả hoà do lặp thế cờ) được kiểm và giữ đúng.

Không nhận thế cờ JSON tuỳ ý: không kiểm được lịch sử, và một thế cờ đúng hình vẫn có thể không bao giờ có trong ván thật.
Chỉ gửi số thứ tự nước cuối cũng không đủ, vì máy chủ đã xoá ván.

### 3. Chống gửi trùng bằng `ply` và `revision`

`ply` là số mục trong lịch sử ván, gồm nước của người chơi, `pass`, lần tung và kết quả may rủi. `legal-moves` và `suggest`
nhận `ply` (số mục client đã biết) cùng `moves` (các nước kể từ đó, có thể rỗng).

| Trường hợp | Xử lý |
| --- | --- |
| `ply` bằng số của máy chủ | áp `moves` |
| `ply` nhỏ hơn, `moves` khớp toàn bộ phần lịch sử từ `ply` | gửi lại: không áp gì thêm với phần đã có, áp phần còn dư |
| `ply` nhỏ hơn và khác lịch sử, hoặc ngắn hơn phần máy chủ đã có | `409 ply_conflict` |
| `ply` lớn hơn | `409 ply_ahead` |

- Khi so khớp, bỏ qua các mục may rủi do máy chủ gieo.
- `rewind` tăng `revision`. Request mang `revision` cũ bị từ chối (`409 stale_revision`), để một request đến trễ không áp
  vào nhánh mới. Bỏ `revision` nghĩa là 0.
- Máy chủ ghi phiên có điều kiện theo (`revision`, `ply`). Hai request đồng thời thì một request thắng, request kia được xử
  lý lại theo bảng trên.
- Gợi ý gần nhất được lưu theo (`revision`, `ply`, `tier`, `top`). Gọi lại trả đúng kết quả cũ và không trừ credit.

### 4. Client gửi mọi nước, kể cả nước của mình

Máy chủ không tự áp nước gợi ý: ứng dụng có thể chọn nước khác. Mỗi mục của `moves` là `{"move": ..., "seat"?: ...}`, trong
đó `move` là mã nước GMN1 (chuỗi) hoặc object Move như trong `legal_moves`. `seat` tuỳ chọn; lệch ghế tới lượt thì trả
`422 wrong_seat`, giúp phát hiện sót nước.

Cả lô được áp hoặc không áp nước nào. Lỗi chỉ ra vị trí bằng `error.index`.

### 5. Xúc xắc: máy chủ gieo hoặc client gửi

Chọn một lần bằng `dice` khi tạo phiên:

- `server` (mặc định): máy chủ giải mọi nút may rủi và trả ở `chance`. Không có `seed` thì dùng số ngẫu nhiên mới.
- `client`: ứng dụng có xúc xắc riêng. Sau nước tung, phiên chờ một mục
  `{"move": {"action": "chance", "args": {"outcome": i}}}`; `suggest` lúc này trả `409 awaiting_chance`.

`rewind` cho phép tung lại. Chấp nhận được vì API không tính kết quả hay hạng.

### 6. Gợi ý theo tier

| `tier` | Thời gian nghĩ | Credit |
| --- | --- | --- |
| `random` | tức thì | 0 |
| `realtime` | dưới 1 giây | 1 |
| `standard` | từ 1 tới 10 giây | 10 |
| `deep` | trên 10 giây, dưới 1 phút | 60 |

- Bản đầu chỉ có `random` (cũng là mặc định); tier khác trả `422 tier_unavailable`.
- Mỗi gợi ý có `move`, `code`, `share` và `score`. `share` là phần lượt tìm kiếm dành cho nước đó. `score` là điểm kỳ vọng
  ước lượng cho ghế tới lượt (0 thua, 1 thắng), **không phải xác suất thắng**. Với `random`, cả hai là `null`.
- Trả tối đa `top` nước (mặc định 3, tối đa 20); với `random` là 1.
- Mỗi tier có ngân sách thời gian, không gắn với ba mức của web: cùng số lượt mô phỏng tốn thời gian rất khác nhau giữa các
  game.

### 7. Hạn mức

Hai bộ đếm theo tài khoản, tính lại lúc 0 giờ UTC, giá trị miễn phí:

- 5.000 lần gọi mỗi ngày.
- 1.000 credit mỗi ngày, chỉ trừ khi `suggest` chạy bot. Tài khoản trả phí có hạn mức cao hơn.

Khi mở bot còn cần giới hạn một lượt nghĩ đồng thời cho mỗi tài khoản và một trần tổng cho cả hệ thống.

### 8. Thứ tự kiểm lỗi

1. Khoá, hạn mức, phiên.
2. `revision`, rồi `ply` và gửi trùng (mục 3).
3. Ván đã kết thúc mà còn nước mới, hoặc xin gợi ý: `409 game_over`. Gửi lại nước kết thúc ván không bị lỗi này.
4. Từng nước: mã nước, ghế, luật. Còn nước sau khi ván đã kết thúc trong cùng lô thì từ chối cả lô.

Nếu chính `moves` trong một request `suggest` làm ván kết thúc hoặc phải chờ xúc xắc, nước vẫn được áp; phản hồi có
`suggestions` rỗng và không trừ credit.

`legal-moves` trên ván đã kết thúc trả danh sách rỗng kèm kết quả. Ván dừng ngoài luật của engine (đầu hàng, hết giờ, hoà
thoả thuận) do ứng dụng tự quyết; xoá phiên nếu muốn.

### 9. Ghim luật

Phiên và `transcript` mang mã băm spec. Khi spec của một game đổi, bản cũ được giữ ít nhất 30 ngày. Không còn bản khớp thì
trả `422 spec_hash_mismatch`.

### 10. Phân lớp để đóng gói được thành image

```
apps/api/src/v1/
  core/                 app Hono: route, kiểm đầu vào, luồng phiên, hạn mức. Không import gì của Cloudflare
  ports.ts              interface mà core cần
  adapters/cloudflare/  D1, nạp WASM, gắn vào Worker hiện có
  adapters/node/        entrypoint cho container (@hono/node-server), nạp WASM từ tệp, kho dữ liệu
```

| Port | Việc | Cloudflare | Container |
| --- | --- | --- | --- |
| `SessionStore` | đọc, tạo, ghi có điều kiện, xoá, dọn phiên hết hạn | D1 + cron | DB SQL bên ngoài |
| `KeyStore` | tra khoá theo mã băm | D1 | cùng DB với nơi tạo khoá |
| `UsageStore` | đếm lần gọi và credit, nguyên tử | D1 | DB SQL bên ngoài |
| `Engine` | tạo ván, áp nước, nước hợp lệ, GMN1 | gm-wasm | gm-wasm |
| `Suggester` | gợi ý theo tier | `random` | bot trong tiến trình hoặc dịch vụ native |
| `Clock`, `Random` | thời gian, seed | Web API | Web API |

- `core` chỉ dùng Web API chuẩn (`Request`, `Response`, `crypto`), nên chạy được cả trên Workers lẫn Node.
- Bộ test hợp đồng chạy trên `core` với adapter trong bộ nhớ và chạy trong Node, để phụ thuộc Cloudflare không lọt vào.
- Ổ đĩa của container trên Cloud Run không bền, nên phiên, khoá và hạn mức phải ở DB bên ngoài. SQLite chỉ dùng khi phát
  triển cục bộ.
- Có hai đường chuyển, URL của client không đổi ở cả hai: (a) chỉ đưa `Suggester` sang dịch vụ container, Worker giữ phiên
  và khoá; (b) đưa cả API sang container, Worker chuyển tiếp `/api/v1`, kho khoá dùng chung. Nên bắt đầu bằng (a).
- Dockerfile được thêm cùng adapter Node.

Chọn D1 thay vì Durable Objects cho phiên: ghi có điều kiện trên SQL chuyển sang nơi khác được, Durable Objects thì không.

### 11. Khoá API

- Dạng `gmk_` + 32 byte ngẫu nhiên mã hoá base64url. D1 chỉ lưu SHA-256, bốn ký tự cuối, tên, chủ sở hữu và ngày tạo.
- Tối đa 5 khoá mỗi tài khoản. Thu hồi có hiệu lực từ request kế tiếp. Tài khoản bị khoá thì mọi khoá trả
  `403 account_locked`.
- Chỉ nhận qua `Authorization: Bearer`. `/api/v1` không đọc cookie, không bật CORS. Quản lý khoá ở `/api/me/api-keys` bằng
  phiên đăng nhập, có kiểm `Origin`.

### 12. MCP và phiên bản

- MCP từ xa sau này dùng chung `core`; `session_id` đóng vai trò `game_id` của MCP cục bộ.
- Trong v1 chỉ thêm trường, mã lỗi và game. Request có trường lạ ở cấp ngoài cùng bị từ chối.

## Việc phải làm ở engine

- Mã hoá GMN1 cho ván **chưa kết thúc** (hiện `encode` cần `GameRecord` có kết quả).
- Đổi qua lại giữa một nước và mã GMN1 của nó tại một thế cờ.

## Phải đo trước khi mở

CPU trên workerd cho: tạo phiên từ `transcript` dài, ghi phiên lớn (bàn caro 64×64), ván cá ngựa dài. Nếu vượt 10 ms thì
giới hạn độ dài `transcript` và cỡ bàn.

## Phương án đã loại

- **Không lưu ván, client gửi `state` mỗi lần:** rẻ và đơn giản hơn, nhưng client phải giữ và gửi lại cả thế cờ, không
  chống được gửi trùng và không kiểm được lịch sử.
- **Dùng `Idempotency-Key`:** thêm một kho khoá; `ply` đã xác định duy nhất vị trí trong ván.
- **Một endpoint vừa trả nước hợp lệ vừa trả gợi ý:** hai việc có giá khác nhau; tách ra để tính credit rõ ràng.

## Hệ quả

- Mỗi request đổi trạng thái tốn thêm một lần đọc và một lần ghi D1.
- Thêm bảng phiên, khoá, hạn mức và việc dọn phiên hết hạn.
- Đổi hợp đồng thì sửa `openapi.yaml` trước, rồi mới sửa mã.
