# Tích hợp Game Master vào ứng dụng của bạn

API cho ứng dụng của bạn tạo ván, biết các nước đi hợp lệ, gửi nước đi và xin gợi ý. Engine giữ luật và
kiểm mọi nước đi, nên bạn không phải viết luật.

- Hợp đồng đầy đủ: [openapi.yaml](openapi.yaml) (OpenAPI 3.1)
- Lý do của các lựa chọn: [ADR 0013](../adr/0013-integration-api.md)
- Muốn chơi qua trợ lý AI ngay bây giờ: [gm-mcp](../../crates/gm-mcp/README.md), chạy trên máy của bạn

## Cách hoạt động

Máy chủ giữ ván trong một **phiên**. Phiên hết hạn sau 24 giờ không dùng. Mỗi tài khoản giữ tối đa **10 phiên**: xong ván thì
xoá phiên bằng `DELETE`.

API hiện chỉ hỗ trợ game **không có yếu tố ngẫu nhiên** và mọi người chơi thấy toàn bộ thế cờ. Game có xúc xắc (cá ngựa,
Mùa vụ) hay bài úp (poker) trả `422 game_not_supported`; `GET /api/v1/games` đánh dấu chúng bằng `supported: false`.

| Việc | Gọi | Gửi |
| --- | --- | --- |
| Xem danh mục game | `GET /api/v1/games` | |
| Xem bot của một game | `GET /api/v1/games/{id}/bots` | |
| Tạo phiên | `POST /api/v1/sessions` | `game`, `preset?`, `params?`, `players?`; hoặc `transcript` |
| Gửi nước, nhận nước hợp lệ | `POST /api/v1/sessions/{id}/legal-moves` | `ply`, `moves` |
| Gửi nước, nhận gợi ý | `POST /api/v1/sessions/{id}/suggest` | `ply`, `moves`, `tier?` hoặc `bot?`, `top?` |
| Liệt kê phiên còn hạn | `GET /api/v1/sessions` | |
| Đọc lại thế cờ | `GET /api/v1/sessions/{id}` | |
| Lùi lại | `POST /api/v1/sessions/{id}/rewind` | `ply` |
| Xoá phiên | `DELETE /api/v1/sessions/{id}` | |

Bốn quy tắc:

1. **Gửi mọi nước, kể cả nước của bạn.** Nước gợi ý không tự được áp.
2. **Luôn gửi `ply`** lấy từ phản hồi gần nhất. Mất phản hồi thì gửi lại đúng request cũ: nước không bị áp hai lần.
3. **Lưu `transcript` và danh sách nước.** Phiên hết hạn thì tạo phiên mới bằng chuỗi này; ván dài thì gửi lại các nước
   theo lô (xem [Giới hạn kích thước](#giới-hạn-kích-thước)).
4. **Sau khi `rewind`,** gửi kèm `revision` mới.

Mọi lần gọi cần header `Authorization: Bearer <khoá>`. Đăng nhập rồi tạo khoá ở trang [Khoá API](https://game.kokoroou.com/account/api-keys) (mở từ trang tài khoản). Khoá chỉ hiện một lần lúc tạo.

## Chơi một ván với curl

```sh
export GM_API=https://game.kokoroou.com/api/v1
export GM_API_KEY='khoá của bạn'
auth="Authorization: Bearer $GM_API_KEY"; json='Content-Type: application/json'

# 1. Tạo phiên
curl -sS "$GM_API/sessions" -H "$auth" -H "$json" -d '{"game":"mnk","preset":"tictactoe"}' > pos.json
id=$(jq -r .session_id pos.json)

# 2. Gửi nước b2 và xin gợi ý cho ghế kế tiếp
curl -sS "$GM_API/sessions/$id/suggest" -H "$auth" -H "$json" \
  -d '{"ply":0,"moves":[{"move":"b2","seat":0}]}' > sug.json
jq -c '.suggestions[0].code, .position.ply' sug.json

# 3. Áp nước bạn chọn (ở đây là nước được gợi ý)
jq '{ply: .position.ply, moves: [{move: .suggestions[0].code}]}' sug.json \
  | curl -sS "$GM_API/sessions/$id/legal-moves" -H "$auth" -H "$json" -d @- > pos.json
jq -c '.terminal, .winner, .transcript' pos.json
```

## Vòng lặp trong JavaScript

Chạy trên máy chủ của bạn (Node 18 trở lên):

```js
const API = "https://game.kokoroou.com/api/v1";

async function gm(path, body) {
  const res = await fetch(`${API}/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.GM_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${data.error.code}: ${data.error.message}`);
  return data;
}

// Thay bằng giao diện của bạn.
const askPlayer = async (position) => position.legal_moves[0].code;

const HUMAN = 0;
let position = await gm("sessions", { game: "reversi" });

while (!position.terminal) {
  const { session_id, revision, ply, to_move, legal_moves } = position;
  let code;
  if (legal_moves.length === 1) code = legal_moves[0].code; // chỉ có một nước, ví dụ bỏ lượt
  else if (to_move === HUMAN) code = await askPlayer(position);
  else code = (await gm(`sessions/${session_id}/suggest`, { revision, ply, moves: [] })).suggestions[0].code;
  position = await gm(`sessions/${session_id}/legal-moves`, { revision, ply, moves: [{ move: code }] });
}
console.log(position.winner === null ? "Hoà" : `Ghế ${position.winner} thắng`);
```

Đừng giả định hai ghế luân phiên từng nước: luôn đọc `to_move`.

## Gợi ý

| `tier` | Thời gian nghĩ | Credit |
| --- | --- | --- |
| `random` | tức thì | 0 |
| `realtime` | dưới 1 giây | 1 |
| `standard` | 1–10 giây | 10 |
| `deep` | 10–60 giây | 60 |

`random` có ở mọi game. `realtime` chạy bot ở những game quản trị viên đã mở; game khác, và `standard`, `deep`, trả
`422 tier_unavailable`. Máy chủ hiện chạy ở gói Workers miễn phí nên chỉ chạy được bot nhẹ.

- Phản hồi có `bot` là phiên bản bot đã chạy (`null` khi ngẫu nhiên). `share` là phần lượt tìm kiếm dành cho nước đó và
  `score` là điểm kỳ vọng ước lượng (không phải xác suất thắng); bot không có thống kê thì cả hai là `null`.
- Gợi ý bằng bot nhận tối đa 2 nước mới trong `moves`; nhiều hơn thì gửi qua `legal-moves` trước.
- Bàn lớn hơn bàn mặc định của game thì chỉ gợi ý ngẫu nhiên.

### Dùng đúng một bot

`tier` để máy chủ chọn bot (bản có thể đổi khi quản trị viên đổi cấu hình). Cần đúng một bot, ví dụ để kết quả lặp lại được
hay để so sánh, thì gửi `bot` là số phiên bản thay cho `tier`:

```sh
curl -sS "$GM_API/games/kalah/bots" -H "$auth"          # chọn bản có "available": true
curl -sS "$GM_API/sessions/$id/suggest" -H "$auth" -H "$json" -d '{"ply":0,"moves":[],"bot":"11.1"}'
```

Cùng thế cờ và cùng phiên bản cho cùng kết quả (trừ bot ngẫu nhiên `0.1`). Bot ngẫu nhiên không tốn credit, bản khác tốn
1 credit mỗi lần gợi ý. Bản không chạy được trên game hoặc bàn đó trả `422 bot_unavailable`.

### Thời gian khởi động (warmup)

Bot **chỉ được nạp khi có request cần tới**. Lần gọi đầu sau một lúc nghỉ, hoặc request rơi vào một máy chủ chưa nạp game
đó, có thể lâu hơn thời gian cam kết của tier vì gồm cả khởi động: nạp engine, biên dịch luật và nạp bot. Đặt timeout phía
bạn rộng hơn thời gian cam kết (ví dụ vài giây cho `realtime`). Nếu cần phản hồi đều, hãy gọi một lần làm nóng trước ván;
việc này không bảo đảm request sau vào đúng máy chủ đã nóng.

## Hành động của từng game

`legal_moves` luôn là danh sách đúng cho thế cờ hiện tại, mỗi mục gồm `code` (mã nước) và `move`. Bảng này giúp bạn gắn nước đi với thao tác trên giao diện. Ô được
đánh số từ 0; trên bàn lưới, `cell = hàng × số cột + cột`.

| `game` | Tên | Người | Hành động và đối số | Cách đánh số |
| --- | --- | --- | --- | --- |
| `mnk` | Cờ caro, tic-tac-toe | 2 | `place {cell}` | lưới |
| `mnk-gravity` | Caro thả quân (preset `connect-4`) | 2 | `place {cell}`, `cell` là ô quân dừng lại | lưới, hàng 0 trên cùng |
| `kalah` | Kalah | 2 | `sow {pit}`, `pit` từ 0 bên mình theo chiều rải | [ADR 0008](../adr/0008-arrays-and-bounded-loops.md) |
| `o-an-quan` | Ô ăn quan | 2 | `sow {cell, dir}`, `cell` 0–4 bên mình, `dir` 1 hoặc -1 | [ADR 0008](../adr/0008-arrays-and-bounded-loops.md) |
| `dots-and-boxes` | Nối điểm tạo ô | 2 | `draw {edge}` | [ADR 0008](../adr/0008-arrays-and-bounded-loops.md) |
| `nine-mens-morris` | Cờ Mill | 2 | `place {cell}`; `move {from, to}`; `remove {cell}` | [ADR 0009](../adr/0009-board-primitives.md) |
| `reversi` | Cờ lật | 2 | `place {cell}`; `pass` | lưới |
| `draughts` | Cờ đam 8×8 | 2 | `step {from, dir}`; `jump {from, dir}` | [ADR 0009](../adr/0009-board-primitives.md) |
| `co-ganh` | Cờ gánh | 2 | `move {from, dir}`, `dir` 0–7 | [ADR 0012](../adr/0012-data-only-games.md) |
| `oware` | Oware | 2 | `sow {pit}`, `pit` 0–5 bên mình theo chiều rải | [ADR 0012](../adr/0012-data-only-games.md) |
| `breakthrough` | Đột phá | 2 | `move {from, dir}`, ghế 0 dùng `dir` 0–2, ghế 1 dùng 3–5 | [ADR 0012](../adr/0012-data-only-games.md) |
| `fox-and-hounds` | Cáo và chó săn | 2 | `move {from, dir}`, `dir` 0–3, chó chỉ dùng 0 và 1 | [ADR 0012](../adr/0012-data-only-games.md) |
| `shatranj` | Shatranj | 2 | `move {from, to}` | lưới 8×8, ghế 0 ở dưới |
| `makruk` | Cờ Thái (Makruk) | 2 | `move {from, to}` | lưới 8×8, ghế 0 ở dưới |
| `nim` | Nim (bốc sỏi) | 2 | `take {heap, count}`, `heap` từ 0, `count` là số viên lấy | mảng `heaps` |
| `congkak` | Congkak | 2 | `sow {pit}`, `pit` từ 0 bên mình theo chiều rải | [ADR 0008](../adr/0008-arrays-and-bounded-loops.md) |
| `alquerque` | Alquerque | 2 | `step {from, dir}`; `jump {from, dir}`, `dir` 0–7 | [ADR 0016](../adr/0016-hunt-and-capture-games.md) |
| `fanorona` | Fanorona | 2 | `step {from, dir}`; `approach {from, dir}`; `withdraw {from, dir}`; `stop`, `dir` 0–7 | [ADR 0016](../adr/0016-hunt-and-capture-games.md) |
| `fox-and-geese` | Cáo và ngỗng | 2 | `step {from, dir}`; `jump {from, dir}`; `stop`, `dir` 0–3, ngỗng không dùng 3 | [ADR 0016](../adr/0016-hunt-and-capture-games.md) |
| `bagh-chal` | Cờ hổ và dê | 2 | `place {cell}`; `step {from, dir}`; `jump {from, dir}`, `dir` 0–7 | [ADR 0016](../adr/0016-hunt-and-capture-games.md) |
| `tafl` | Tafl | 2 | `move {from, to}`, lưới 11×11 | [ADR 0016](../adr/0016-hunt-and-capture-games.md) |

Danh mục đang mở rộng; `GET /api/v1/games` trả danh sách mới nhất kèm tham số và preset.

## Giữ khoá an toàn

- **Đừng đặt khoá trong trang web hay ứng dụng di động.** Ai mở công cụ của trình duyệt cũng đọc được. API không bật CORS,
  nên trình duyệt ở trang khác cũng không gọi thẳng được. Hãy cho trang của bạn gọi máy chủ của bạn, rồi máy chủ của bạn gọi
  API.
- Đọc khoá từ biến môi trường hoặc kho bí mật, không commit vào git.
- Tạo khoá riêng cho từng ứng dụng. Khi lộ, thu hồi khoá ở trang tài khoản; khoá ngừng hoạt động ngay.

## Hạn mức

Mỗi tài khoản, tính chung mọi khoá, tính lại lúc 0 giờ UTC (7 giờ sáng ở Việt Nam): 5.000 lần gọi và 1.000 credit mỗi
ngày ở mức miễn phí. Chỉ gợi ý chạy bot mới trừ credit. Một request `legal-moves` gửi được nhiều nước một lúc.

## Giới hạn kích thước

Bàn tối đa 625 ô (caro 25×25). Với `size` là số ô của bàn, hoặc số nước hợp lệ nếu nhiều hơn (làm tròn xuống):

| | Công thức | Caro 15×15 | Caro 19×19 | Cờ vua |
| --- | --- | --- | --- | --- |
| Số nước trong `transcript` khi tạo phiên | `5000 / (size + 60)`, từ 256 ô: `3500 / (size + 60)` | 17 | 11 | 40 |
| Số nước mới trong một request | `4500 / (size + 55)` | 16 | 10 | 37 |

Quá thì trả `413 too_large`. Để khôi phục ván dài hơn, tạo phiên từ thế đầu ván (cùng `game`, `preset`, `params`) rồi gửi
lại danh sách nước bạn đã lưu qua `legal-moves`, mỗi lần một lô.

## Xử lý lỗi

Mọi lỗi có cùng một hình; `error.index` chỉ mục sai trong `moves`. Cả lô được áp hoặc không áp nước nào.

```json
{ "error": { "code": "illegal_move", "message": "Nước không hợp lệ.", "index": 1 } }
```

| HTTP | `code` | Nên làm gì |
| --- | --- | --- |
| 400 | `invalid_json`, `invalid_request` | Sửa request |
| 401 | `invalid_api_key` | Kiểm header `Authorization` |
| 403 | `account_locked` | Tài khoản sở hữu khoá đang bị khoá |
| 404 | `session_not_found` | Tạo phiên mới bằng `transcript` đã lưu |
| 409 | `ply_conflict`, `ply_ahead`, `stale_revision` | Đọc lại phiên rồi gửi tiếp |
| 409 | `game_over` | Dừng |
| 409 | `too_many_sessions` | Xoá bớt phiên bằng `DELETE`; tìm `session_id` bằng `GET /api/v1/sessions` |
| 413 | `too_large` | Gửi ít nước hơn; xem [Giới hạn kích thước](#giới-hạn-kích-thước) |
| 422 | `illegal_move`, `bad_move_code`, `wrong_seat` | Đối chiếu `legal_moves`; có thể bạn đã sót nước |
| 422 | `unknown_game`, `bad_variant`, `bad_players`, `bad_transcript` | Đối chiếu danh mục và chuỗi đã lưu |
| 422 | `spec_hash_mismatch` | Luật của ván không còn; tạo ván mới |
| 422 | `game_not_supported` | Game có ngẫu nhiên hoặc thông tin ẩn, chưa mở |
| 422 | `bot_unavailable` | Chọn bản có `available` ở `GET /api/v1/games/{id}/bots` |
| 422 | `tier_unavailable` | Dùng `random`, hoặc `realtime` ở game đã mở |
| 429 | `rate_limited`, `out_of_credits` | Chờ theo `Retry-After` |
| 500 | `internal_error` | Gửi lại cùng request |

## Khi luật hoặc API thay đổi

- Ván ghim đúng bản luật của nó; bản cũ được giữ ít nhất 30 ngày kể từ khi luật được thay.
- Trong v1, phản hồi có thể có thêm trường. Hãy bỏ qua trường bạn không biết.
