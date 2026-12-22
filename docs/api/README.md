# Tích hợp Game Master vào ứng dụng của bạn

> **API này chưa hoạt động.** Trang này mô tả hợp đồng dự kiến để bạn xem trước và góp ý. Chưa đường dẫn `/api/v1` nào trả
> lời trên máy chủ thật, và chưa tạo được khoá API.

API cho ứng dụng của bạn tạo ván, biết các nước đi hợp lệ, áp nước đi và xin một nước cho đối thủ máy. Engine giữ luật và
kiểm mọi nước đi, nên bạn không phải viết luật.

- Hợp đồng đầy đủ: [openapi.yaml](openapi.yaml) (OpenAPI 3.1)
- Lý do của các lựa chọn: [ADR 0013](../adr/0013-integration-api.md)
- Muốn chơi qua trợ lý AI ngay bây giờ: [gm-mcp](../../crates/gm-mcp/README.md), chạy trên máy của bạn

## Cách hoạt động

| Việc | Gọi | Gửi | Nhận |
| --- | --- | --- | --- |
| Xem danh mục game | `GET /api/v1/games` | | `games` |
| Tạo ván | `POST /api/v1/new-game` | `game`, `preset?`, `params?`, `players?`, `seed?` | thế cờ |
| Áp một nước đi | `POST /api/v1/play` | `state`, `move` | thế cờ mới |
| Xin một nước đi | `POST /api/v1/suggest-move` | `state`, `level?` | `move`, chưa áp vào ván |
| Liệt kê nước hợp lệ từ ván đã lưu | `POST /api/v1/legal-moves` | `state` | `legal_moves` |

Máy chủ không lưu ván. Mỗi thế cờ trả về có trường `state` chứa toàn bộ ván; bạn giữ `state` mới nhất và gửi lại ở lần gọi
sau. Có ba quy tắc:

1. **Gửi lại `state` nguyên vẹn.** Đọc nó để vẽ bàn cờ thì được, tự sửa thì không.
2. **Chép nước đi từ `legal_moves`.** Bạn không cần biết luật để dựng nước đi.
3. **Giữ khoá API và `state` ở máy chủ của bạn** nếu người chơi có lý do để gian lận. Engine kiểm được nước đi, nhưng không
   biết `state` có bị sửa trước khi gửi hay không.

Mọi lần gọi cần header `Authorization: Bearer <khoá>`. Khoá tạo ở trang tài khoản và chỉ hiện một lần lúc tạo.

## Chơi trọn một ván với curl

Ví dụ dùng `jq` để đọc JSON. Người chơi ngồi ghế 0, máy ngồi ghế 1.

```sh
export GM_API=https://game.kokoroou.com/api/v1
export GM_API_KEY='khoá của bạn'

gm() {  # gm <đường dẫn> : gửi JSON từ stdin
  curl -sS --fail-with-body "$GM_API/$1" -H "Authorization: Bearer $GM_API_KEY" \
    -H 'Content-Type: application/json' --data-binary @-
}

# 1. Tạo ván tic-tac-toe
echo '{"game": "mnk", "preset": "tictactoe"}' | gm new-game > position.json
jq -c '.to_move, .legal_moves[0:3]' position.json
# 0
# [{"action":"place","args":{"cell":0}},{"action":"place","args":{"cell":1}},{"action":"place","args":{"cell":2}}]

# 2. Ghế 0 đánh ô giữa
jq '{state, move: {action: "place", args: {cell: 4}}}' position.json | gm play > next.json && mv next.json position.json

# 3. Xin một nước cho ghế 1, rồi áp nước đó
jq '{state}' position.json | gm suggest-move > suggestion.json
jq -s '{state: .[0].state, move: .[1].move}' position.json suggestion.json | gm play > next.json && mv next.json position.json

# 4. Lặp lại tới khi ván kết thúc (ở đây máy đi cho cả hai ghế)
while [ "$(jq .terminal position.json)" = false ]; do
  jq '{state}' position.json | gm suggest-move > suggestion.json
  jq -s '{state: .[0].state, move: .[1].move}' position.json suggestion.json | gm play > next.json && mv next.json position.json
done
jq -c '{winner, returns}' position.json
```

Phản hồi của bước 2:

```json
{
  "game": "mnk",
  "players": 2,
  "to_move": 1,
  "terminal": false,
  "winner": null,
  "returns": null,
  "move_count": 1,
  "legal_moves": [
    { "action": "place", "args": { "cell": 0 } }, { "action": "place", "args": { "cell": 1 } },
    { "action": "place", "args": { "cell": 2 } }, { "action": "place", "args": { "cell": 3 } },
    { "action": "place", "args": { "cell": 5 } }, { "action": "place", "args": { "cell": 6 } },
    { "action": "place", "args": { "cell": 7 } }, { "action": "place", "args": { "cell": 8 } }
  ],
  "chance": [],
  "state": {
    "game": "mnk",
    "params": { "k": 3, "m": 3, "n": 3 },
    "spec_hash": "f6039692d93e9e6c06f5089ba58f6237f524a3941e5985279010d08debbe7a2a",
    "players": 2,
    "current_player": 1,
    "phase": "main",
    "chance": null,
    "board": {
      "rows": 3,
      "cols": 3,
      "cells": [null, null, null, null, { "piece": "stone", "owner": 0 }, null, null, null, null]
    },
    "vars": { "global": {}, "per_player": {} },
    "move_count": 1,
    "last_cell": 4,
    "last_mover": 0,
    "chance_draws": 0,
    "terminal": false,
    "winner": null,
    "returns": null
  }
}
```

Khi ván xong, `terminal` là `true`, `to_move` là `null`, `winner` là ghế thắng (`null` nếu hoà) và `returns` là điểm từng
ghế, ví dụ `[1, -1]`.

## Chơi trọn một ván với JavaScript

Chạy trên máy chủ của bạn (Node 18 trở lên, không cần thư viện):

```js
const API = "https://game.kokoroou.com/api/v1";

class GameMasterError extends Error {
  constructor(status, code, message, retryAfter) {
    super(message);
    Object.assign(this, { status, code, retryAfter });
  }
}

async function gm(path, body) {
  const res = await fetch(`${API}/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.GM_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new GameMasterError(res.status, data.error.code, data.error.message, Number(res.headers.get("Retry-After")));
  }
  return data;
}

// Thay hàm này bằng giao diện của bạn: đưa legal_moves cho người chơi chọn.
async function askPlayer(position) {
  return position.legal_moves[0];
}

const HUMAN = 0;
let position = await gm("new-game", { game: "ludo", preset: "nhanh-2-ngua", players: 2 });

while (!position.terminal) {
  const { state, to_move, legal_moves } = position;
  let move;
  if (legal_moves.length === 1) move = legal_moves[0]; // tung xúc xắc, bỏ lượt: không có gì để chọn
  else if (to_move === HUMAN) move = await askPlayer(position);
  else move = (await gm("suggest-move", { state })).move;
  position = await gm("play", { state, move });
  for (const roll of position.chance) console.log(`Ghế ${to_move} tung được ${roll.value}`);
}
console.log(position.winner === null ? "Hoà" : `Ghế ${position.winner} thắng`);
```

Vòng lặp này chạy được với mọi game trong danh mục. Đừng giả định hai ghế luân phiên từng nước: người chơi có thể được đi
tiếp (tung 6, ăn dây chuyền), nên luôn đọc `to_move`.

## Game có xúc xắc

Tung xúc xắc là một nước đi như mọi nước khác. Bạn gửi `{"action": "roll"}`, máy chủ gieo và trả kết quả ở `chance`:

```sh
echo '{"game": "ludo", "preset": "nhanh-2-ngua", "players": 2, "seed": 2}' | gm new-game \
  | jq '{state, move: {action: "roll"}}' | gm play | jq -c '.to_move, .chance, .legal_moves'
# 0
# [{"event":"d6","outcome":5,"value":6}]
# [{"action":"enter","args":{"piece":0}},{"action":"enter","args":{"piece":1}}]
```

Ghế 0 tung được 6 nên được ra một trong hai ngựa. Khi không ngựa nào đi được, `legal_moves` chỉ có
`{"action": "pass", "args": {}}`; bạn vẫn phải gửi nước đó để chuyển lượt.

**Về `seed`:** bỏ trống thì mỗi lần gieo dùng số ngẫu nhiên mới, không ai đoán trước được. Truyền `seed` thì ván lặp lại
được, tiện cho test; nhưng `seed` nằm trong `state`, nên ai đọc được `state` cũng tính trước được mọi lần tung.

**Khi mất kết nối giữa chừng:** gọi lại `play` với cùng `state` là an toàn, nhưng xúc xắc có thể ra số khác nếu ván không có
`seed`. Hãy lưu phản hồi đầu tiên nhận được và chỉ dùng nó.

## Hành động của từng game

`legal_moves` luôn là danh sách đúng cho thế cờ hiện tại. Bảng này giúp bạn gắn nước đi với thao tác trên giao diện. Ô được
đánh số từ 0; trên bàn lưới, `cell = hàng × số cột + cột`.

| `game` | Tên | Người | Hành động và đối số | Cách đánh số |
| --- | --- | --- | --- | --- |
| `mnk` | Cờ caro, tic-tac-toe | 2 | `place {cell}` | lưới |
| `mnk-gravity` | Caro thả quân (preset `connect-4`) | 2 | `place {cell}`, `cell` là ô quân dừng lại | lưới, hàng 0 trên cùng |
| `ludo` | Cờ cá ngựa | 2–4 | `roll`; `enter {piece}`; `move {piece}`; `pass` | [ADR 0004](../adr/0004-ludo-primitives.md) |
| `harvest` | Mùa vụ | 2–4 | `roll`; `build {kind}` (0 ruộng, 1 rừng, 2 ao, 3 nhà); `trade {give, get}` (0 lúa, 1 gỗ, 2 cá); `end` | [ADR 0007](../adr/0007-harvest-and-for-each-player.md) |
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

Danh mục đang mở rộng; `GET /api/v1/games` trả danh sách mới nhất kèm tham số và preset.

## Vẽ bàn cờ từ `state`

- `state.board.cells`: quân trên bàn, mỗi phần tử là `null` hoặc `{"piece", "owner"}`.
- `state.pieces`: quân trên đường đua của cá ngựa. `progress` bằng -1 là còn trong chuồng.
- `state.vars`: điểm, số hạt trong hố, số vừa tung. Tên biến ghi trong ADR của từng game.

## Xử lý lỗi

Mọi lỗi có cùng một hình. Dùng `code` để xử lý; `message` là để người đọc và có thể đổi.

```json
{ "error": { "code": "game_over", "message": "Ván đã kết thúc." } }
```

| HTTP | `code` | Nên làm gì |
| --- | --- | --- |
| 400 | `invalid_json`, `invalid_request` | Sửa request. Trường lạ ở cấp ngoài cùng cũng bị từ chối, để bắt lỗi gõ nhầm |
| 401 | `invalid_api_key` | Kiểm header `Authorization`; khoá thiếu, sai hay đã thu hồi đều ra mã này |
| 403 | `account_locked` | Tài khoản sở hữu khoá đang bị khoá |
| 409 | `game_over` | Dừng vòng lặp: `play` và `suggest-move` không nhận ván đã xong. `legal-moves` trả danh sách rỗng |
| 413 | `too_large` | Body lớn hơn 128 KiB; kiểm xem có gửi thừa dữ liệu không |
| 422 | `unknown_game`, `bad_variant`, `bad_players` | Đối chiếu với `GET /api/v1/games` |
| 422 | `illegal_move` | Ván không đổi. Chọn lại từ `legal_moves` |
| 422 | `invalid_state` | `state` hỏng hoặc đã bị sửa. Dùng lại `state` gần nhất do máy chủ trả |
| 422 | `spec_hash_mismatch` | Luật dùng cho ván này không còn trên máy chủ. Ván không đi tiếp được; tạo ván mới |
| 422 | `level_unavailable` | Mức này chưa có. Dùng `random` hoặc bỏ `level` |
| 429 | `rate_limited` | Chờ đúng số giây ở header `Retry-After` |
| 500 | `internal_error` | Thử lại sau một lúc, chờ lâu dần giữa các lần |

## Hạn mức

Mỗi tài khoản được gọi 5.000 lần mỗi ngày, tính chung mọi khoá; hạn mức tính lại lúc 0 giờ UTC (7 giờ sáng ở Việt Nam).
Phản hồi có `RateLimit-Limit`, `RateLimit-Remaining` và `RateLimit-Reset` (số giây tới lúc tính lại).

Mỗi nước đi tốn một lần gọi `play`. Một ván cá ngựa bốn người chơi ngẫu nhiên dài trung bình khoảng 1.030 nước, kể cả lần
tung và bỏ lượt. Để đỡ tốn:

- Dùng `legal_moves` có sẵn trong phản hồi của `new-game` và `play` thay vì gọi `legal-moves`.
- Khi `legal_moves` chỉ có một nước (thường là `roll` hoặc `pass`), gửi luôn nước đó, không cần gọi `suggest-move`.

## Giữ khoá an toàn

- **Đừng đặt khoá trong trang web hay ứng dụng di động.** Ai mở công cụ của trình duyệt cũng đọc được. API không bật CORS,
  nên trình duyệt ở trang khác cũng không gọi thẳng được. Hãy cho trang của bạn gọi máy chủ của bạn, rồi máy chủ của bạn gọi
  API.
- Đọc khoá từ biến môi trường hoặc kho bí mật, không commit vào git.
- Tạo khoá riêng cho từng ứng dụng. Khi lộ, thu hồi khoá ở trang tài khoản; khoá ngừng hoạt động ngay.

## Khi luật hoặc API thay đổi

- `state.spec_hash` ghim đúng bản luật của ván. Ván mới dùng luật mới nhất; ván đang chơi giữ luật cũ ít nhất 30 ngày kể từ
  khi luật được thay, sau đó trả `spec_hash_mismatch`.
- Trong v1, phản hồi có thể có thêm trường. Hãy bỏ qua trường bạn không biết.
- `suggest-move` lúc mở chỉ chọn ngẫu nhiên. Khi có bot, request và response giữ nguyên hình. Nếu bạn bỏ `level`, máy chủ có
  thể chuyển sang dùng bot; gửi `"level": "random"` nếu muốn luôn ngẫu nhiên.
