# ADR 0013: API tích hợp cho ứng dụng bên ngoài

- Trạng thái: đề xuất, chưa thi công
- Ngày: 2026-12-22
- Phạm vi: `/api/v1/*` và `/api/me/api-keys` trong `apps/api`; hợp đồng dùng chung với `crates/gm-mcp`
- Hợp đồng: [openapi.yaml](../api/openapi.yaml). Hướng dẫn: [docs/api/README.md](../api/README.md)

## Bối cảnh

Người làm ứng dụng muốn dùng engine mà không tự viết luật và không tự dựng JSON trạng thái. API hiện có (`/api/matches`,
`/api/games`) phục vụ trang web: xác thực bằng cookie, bắt buộc cùng origin, và gắn với tài khoản người chơi. Bên ngoài cần
một API riêng, có phiên bản, xác thực bằng khoá.

Ràng buộc: chạy trên Worker và D1 hiện có; engine là nguồn chân lý; lúc mở chỉ trả nước ngẫu nhiên nhưng hình request và
response phải giữ nguyên khi có bot; MCP từ xa sau này dùng chung hợp đồng.

## Quyết định

### 1. Bốn thao tác không lưu trạng thái

`new-game`, `legal-moves`, `play`, `suggest-move`, cộng `GET games`. Máy chủ không lưu ván: phản hồi trả `state`, client giữ
và gửi lại.

- Không có dữ liệu ván để dọn, giới hạn dung lượng hay phân quyền. Mỗi lần gọi chỉ đọc khoá và tăng bộ đếm hạn mức.
- Ứng dụng tự chọn nơi lưu, đi lại nước cũ hoặc rẽ nhánh từ một thế cờ bất kỳ.
- Đổi lại, máy chủ không biết lịch sử ván, nên không chứng nhận được kết quả (mục 3), và mỗi request phải mang cả ván.

Kích thước chấp nhận được: `state` lớn nhất gặp trong các ván ngẫu nhiên chạy bằng engine khoảng 4,6 KB với caro 15×15 và
2,2 KB với cá ngựa bốn người.

### 2. `state` tự đủ để dựng lại luật

`state` là State JSON của engine ([ADR 0002](0002-rule-spec-v0.md)) với hai khác biệt:

- Thêm `params`: giá trị mọi tham số sau khi áp preset. Cùng với `game`, máy chủ dựng lại đúng biến thể mà client không phải
  gửi kèm `preset` hay `params`. Engine bỏ qua khoá lạ nên không cần sửa engine.
- `seed` chỉ có mặt khi client đã truyền `seed` (mục 4).

Client đọc được `state` để vẽ bàn nhưng không tự sửa. Trường dùng `snake_case` như State, Move và MCP, khác với các route
nội bộ của web (camelCase).

### 3. `state` có thể bị sửa: kiểm được gì và không kiểm được gì

`State::from_json` cùng bước kiểm của Worker bắt được:

- sai mã băm luật, thiếu trường, sai số ô, sai số quân đua, quân hoặc ghế không tồn tại, vị trí ngoài đường đua, sai tập
  biến hay cỡ mảng, pha hoặc sự kiện không tồn tại;
- ván chưa kết thúc nhưng đang chờ gieo, hoặc không có nước đi nào (Worker kiểm, vì API không bao giờ trả thế cờ như vậy);
- `state` làm phép tính của luật bị lỗi khi áp nước đi. Trường hợp này phải trả `invalid_state`, không phải `illegal_move`.

Không bắt được một trạng thái đúng hình nhưng không thể có trong ván thật: thêm quân, đổi điểm, đổi lượt, sửa
`move_count` hay `history`, bàn đã có hàng thắng mà `terminal` vẫn là `false`, hoặc `terminal: true` với người thắng bịa ra.

Hệ quả:

- Kết quả qua API không bao giờ dùng để xếp hạng hay ghi vào bảng ván. Ván tính hạng vẫn chỉ đi qua `/api/matches`.
- Ứng dụng có người chơi cạnh tranh phải giữ `state` ở máy chủ của mình.
- `state` bị sửa chỉ ảnh hưởng tới chính request đó. Số vòng lặp trong luật có chặn trên
  ([ADR 0008](0008-arrays-and-bounded-loops.md)), và Worker cắt request vượt giới hạn CPU.

Không ký `state`. Chữ ký chặn được việc sửa, nhưng không chặn việc quay lại thế cờ cũ để đi hoặc gieo lại, và cấm luôn việc
hợp lệ là dựng một thế cờ để xin nước đi.

### 4. Xúc xắc do máy chủ gieo, mặc định không theo seed

Máy chủ giải mọi nút may rủi ngay trong `new-game` và `play`, ghi kết quả vào `chance`. Client không gửi nước `chance`.

- **Mặc định:** ván không có seed. Mỗi lần gieo, Worker tạo một seed ngẫu nhiên 64 bit, đưa cho engine lấy mẫu rồi bỏ đi.
  Không có seed bí mật nào để lộ, và `state` không cho biết lần tung sau.
- **Khi client truyền `seed`:** dùng luồng gieo của engine, nên cùng seed và cùng chuỗi nước cho cùng ván, giống CLI và MCP.
  `seed` nằm trong `state` và ai đọc được cũng tính trước được xúc xắc; chỉ nên dùng để test. Giới hạn tới 2^53 - 1 để
  `JSON.parse` của JavaScript không làm tròn.

Vì không lưu trạng thái, client có thể gọi lại cùng nước để gieo lại. Đây là hệ quả trực tiếp của mục 1, và cùng cách xử lý
như mục 3: bên không tin được thì không được giữ `state` và khoá.

`pass` không tự đi, giống MCP. Client luôn thấy mọi nước của người chơi.

### 5. Ghim luật bằng `spec_hash`

Mã băm tính trên toàn bộ spec đã giải, kể cả tên và mô tả, nên sửa một lỗi chính tả trong spec cũng đổi mã băm. Nếu máy chủ
chỉ có spec mới nhất, mọi ván đang chơi sẽ hỏng.

Vì vậy, khi spec của một game trong API thay đổi, bản cũ được giữ cùng Worker ít nhất 30 ngày. Máy chủ tìm theo `game` và
`params` bản luật có mã băm khớp `state.spec_hash`: bản hiện tại trước, rồi tới các bản cũ. Không có bản nào khớp thì trả
`422 spec_hash_mismatch`. Ván mới luôn dùng bản hiện tại.

### 6. Nước ngẫu nhiên bây giờ, bot sau

Request của `suggest-move` có `level` tuỳ chọn (`random`, `easy`, `medium`, `hard`, trùng với MCP). Lúc mở chỉ nhận `random`;
mức khác trả `422 level_unavailable`. Response có đủ trường của bot ngay từ đầu: `player`, `level`, `iterations`, `move`,
`stats`; với `random`, `iterations` là 0 và `stats` rỗng.

Bỏ `level` nghĩa là mức mặc định của máy chủ. Khi có bot, mức mặc định có thể đổi mà không đổi hình; `level` trong response
luôn ghi mức đã dùng. Ai cần ngẫu nhiên thì gửi `random`.

Nước ngẫu nhiên lấy từ bot `random` của engine, seed mới mỗi lần gọi; ván có `seed` thì suy tất định từ `state`.

### 7. Lỗi

Giữ hình `{ "error": { "code", "message" } }` và dùng lại mã đang có (`invalid_json`, `invalid_request`, `unknown_game`,
`bad_variant`, `bad_players`, `illegal_move`, `spec_hash_mismatch`, `too_large`, `rate_limited`, `account_locked`,
`not_found`, `internal_error`). Thêm `invalid_api_key`, `invalid_state`, `game_over`, `level_unavailable`,
`too_many_api_keys`.

Với ván đã kết thúc, `play` và `suggest-move` trả `409 game_over`; `legal-moves` trả danh sách rỗng vì câu hỏi vẫn có câu trả
lời đúng.

### 8. Giới hạn body và CPU

Body tối đa 128 KiB. Bàn lớn nhất mà spec hiện cho phép, caro 64×64 đầy quân, cho `state` khoảng 115 KB.

Ước lượng CPU từ số đo có sẵn trong repo (workerd hoặc Node cục bộ, chưa phải máy Cloudflare):

| Việc | Số đo | Nguồn |
| --- | --- | --- |
| Nạp và biên dịch spec cá ngựa | 1,4–1,5 ms | [apps/api](../../apps/api/README.md#cpu-phát-lại-đo-trong-pool-workers-workerd-cục-bộ) |
| Phát lại cả ván cá ngựa bốn người, 1.901 nước, kể cả nạp spec | 2,8–3,5 ms | như trên |
| Một nước của bot ngẫu nhiên | khoảng 1 ms trở xuống | [gm-wasm](../../crates/gm-wasm/README.md) |
| Một nước của bot `easy`, caro 15×15 đầu ván | khoảng 70 ms | như trên |
| Một nước của bot `medium`, caro 15×15 đầu ván | khoảng 0,68 s | như trên |

Một lần gọi gồm nạp luật (có cache theo isolate), đọc `state`, tối đa vài bước engine và ghi JSON, nên dự kiến nằm trong mốc
10 ms mà dự án đang dùng. Repo chưa có số đo cho đọc và ghi `state` lớn, bàn 64×64 hay `state` cố ý làm nặng; bản cài đặt
phải đo ba trường hợp này và hạ trần kích thước bàn nếu vượt.

Bot MCTS vượt mốc đó ngay ở mức `easy` với caro 15×15. Vì vậy bot cần môi trường chạy khác hoặc giới hạn CPU cao hơn; hợp
đồng này không phụ thuộc lựa chọn đó.

### 9. Khoá API

- Dạng `gmk_` + 32 byte ngẫu nhiên mã hoá base64url. Tiền tố giúp công cụ quét secret nhận ra khoá bị lộ.
- D1 chỉ lưu SHA-256 của khoá, bốn ký tự cuối, tên, chủ sở hữu và ngày tạo. Khoá đủ ngẫu nhiên nên không cần hàm băm chậm;
  cách này giống token phiên hiện có. Khoá đầy đủ hiện một lần lúc tạo.
- Tối đa 5 khoá mỗi tài khoản. Thu hồi là xoá dòng; không cache khoá nên có hiệu lực từ request kế tiếp.
- Tài khoản bị khoá thì mọi khoá của nó trả `403 account_locked`.
- Chỉ nhận qua `Authorization: Bearer`. Không nhận qua query vì URL đi vào log, lịch sử trình duyệt và header `Referer`.
- Khoá sai dạng bị từ chối trước khi hỏi D1. Thiếu, sai và đã thu hồi trả cùng `401 invalid_api_key`.

**Tách khỏi phiên đăng nhập.** `/api/v1` gắn trước `requireSameOrigin` và `loadSession`, không đọc cookie và không kiểm
`Origin`. Không có thông tin xác thực nào trình duyệt tự gửi, nên không có đường CSRF. Ngược lại, quản lý khoá nằm ở
`/api/me/api-keys`, chỉ nhận cookie phiên và vẫn kiểm `Origin`: một khoá bị lộ không tạo thêm được khoá khác.

### 10. Không bật CORS

`/api/v1` không trả header CORS, nên trang ở origin khác không gọi thẳng được. Gọi từ trình duyệt buộc phải đặt khoá trong mã
trang, và ai xem trang cũng lấy được. Ứng dụng web gọi máy chủ của chính nó, rồi máy chủ đó gọi API. Bật CORS sau này là thay
đổi cộng thêm; bật rồi tắt thì làm hỏng ứng dụng đang chạy.

### 11. Hạn mức

5.000 lần gọi mỗi ngày (UTC) cho mỗi tài khoản, chung cho mọi khoá, để tạo thêm khoá không tăng hạn mức. Mọi lần gọi có khoá
hợp lệ đều tính, kể cả `GET` và lần gọi trả lỗi.

- Dùng lại bảng đếm cửa sổ cố định trong D1. Một cửa sổ nghĩa là một lần ghi D1 cho mỗi lần gọi được nhận; request bị từ
  chối không ghi thêm.
- Con số này đủ cho khoảng 4 ván cá ngựa bốn người chơi ngẫu nhiên (trung bình 1.030 nước mỗi ván,
  [ADR 0004](0004-ludo-primitives.md)) hoặc vài chục ván caro.
- Phản hồi có `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`; `429` có thêm `Retry-After`.

### 12. Dùng chung hợp đồng với MCP

Tên, đầu vào và đầu ra của thao tác lấy theo tool của `gm-mcp`. Khác biệt chính: MCP cục bộ giữ ván trong bộ nhớ và dùng
`game_id`, còn API dùng `state`.

| Tool MCP | API v1 | Ghi chú |
| --- | --- | --- |
| `list_games` | `GET /games` | cùng đầu ra |
| `new_game` | `POST /new-game` | cùng đầu vào, trừ `variant_id`; `game_id` thành `state`; bỏ `description` |
| `legal_moves` | `POST /legal-moves` | `game_id` thành `state`; thêm `terminal` |
| `play` | `POST /play` | như `new_game` |
| `suggest_move` | `POST /suggest-move` | `game_id` thành `state`; `level` mặc định do máy chủ chọn |
| `get_state` | không cần | client đang giữ `state` |
| `get_record` | không có | cần lịch sử nước đi mà máy chủ không giữ; client ghi lại `move` và `chance` nếu cần |
| `load_variant` | một phần | `preset` và `params` nằm trong `new-game`; diff cấu trúc chưa nhận vì là spec tuỳ ý từ bên ngoài |
| `explain_rules` | không có | không phụ thuộc ván; thêm sau được mà không đổi thao tác khác |

MCP từ xa qua HTTP sẽ gọi cùng lớp xử lý với API, cùng khoá, hạn mức và mã lỗi, và nhận `state` thay cho `game_id`. Phần thêm
duy nhất là `description` bằng chữ cho mô hình ngôn ngữ. Cái giá là mô hình phải chép lại `state`; với bàn lớn sẽ tốn token
và dễ chép sai. MCP cục bộ giữ nguyên `game_id`.

### 13. Phiên bản

Tiền tố `/api/v1`. Trong v1 chỉ thêm trường vào response, thêm trường tuỳ chọn vào request, thêm mã lỗi và thêm game. Mọi
thay đổi khác sang `/api/v2`. Request có trường lạ ở cấp ngoài cùng bị từ chối, để lỗi gõ nhầm không bị bỏ qua âm thầm.

## Phương án đã loại

- **Lưu ván trên D1, trả `game_id`:** request nhỏ và chống sửa được, nhưng mỗi nước tốn thêm lần đọc và ghi, cần hạn lưu, dọn
  dẹp, hạn mức số ván và xử lý ghi đồng thời. `/api/matches` đã phục vụ nhu cầu ván được máy chủ kiểm chứng. Có thể thêm
  sau mà không đổi bốn thao tác này.
- **Ký hoặc mã hoá `state`:** xem mục 3. Mã hoá còn khiến client không vẽ được bàn từ `state`.
- **Sinh seed rồi để trong `state`:** dễ cài, nhưng lộ mọi lần tung sau cho người đọc `state`.
- **Client gửi kết quả xúc xắc:** cần cho bàn cờ có xúc xắc thật, nhưng làm hợp đồng phức tạp hơn; chưa có yêu cầu.
- **Client gửi lại danh sách nước đi thay cho `state`:** engine sẽ kiểm được cả ván, nhưng chi phí tăng theo độ dài ván và
  không khớp yêu cầu nhận trạng thái.
- **Đường dẫn kiểu tài nguyên (`/games/{id}/moves`):** không có tài nguyên nào được lưu, nên đường dẫn sẽ gợi ý sai.
- **Trả nước đi đã áp sẵn trong `suggest-move`:** tiết kiệm một lần gọi, nhưng gộp hai việc và khác MCP.
- **Dùng chung cookie phiên cho API:** kéo theo CSRF và buộc phải mở `Origin`.
- **Hai cửa sổ hạn mức (phút và ngày):** chặn được dồn dập, nhưng gấp đôi số lần ghi D1. Thêm sau nếu cần.

## Hệ quả

- Không cần sửa `gm-core`. Worker cần nhúng thêm spec của các game chưa có trong `apps/api`, một bảng khoá và trang quản lý
  khoá.
- Có thêm việc khi sửa spec: giữ lại bản cũ trong thời hạn ở mục 5.
- Đổi hợp đồng thì sửa `openapi.yaml` trước, rồi mới sửa mã.
