# ADR 0002: Rule Spec v0 và interface engine

- Trạng thái: chấp nhận (GĐ0)
- Ngày: 2026-12-19
- Phạm vi: `crates/gm-core`, `crates/gm-cli`, `games/`

## Bối cảnh

ROADMAP (mục 2, 5) chốt: luật là dữ liệu JSON có schema, viết theo kiểu **khai báo** (precondition/effect trên
một tập primitive cố định, không script); engine Rust tất định; một interface chung cho web, Worker, MCP. GĐ0 cần
cờ caro m,n,k chạy hoàn toàn từ spec, đồng thời không khoá đường cho cờ cá ngựa (GĐ1).

## Quyết định

### 1. Bảy phần của spec

Kiểu Rust ở `crates/gm-core/src/spec.rs`; JSON Schema sinh bằng schemars ra `games/schema/rule-spec.v0.json`
(`gm schema --out ...`; test `committed_schema_is_up_to_date` báo lỗi nếu file cũ). Mọi struct dùng
`deny_unknown_fields`.

| Phần | Khoá JSON | v0 có gì |
| --- | --- | --- |
| Thành phần | `components` | `board` là đồ thị ô đánh số `0..cell_count` với cạnh có hướng, có tên. v0 chỉ có bộ sinh `grid` (`rows`, `cols`, `directions[{name, dr, dc}]`, cạnh ngược tự suy ra; ô = `row * cols + col`). `pieces[{id}]`, `dice[{id, faces}]` |
| Trạng thái | `state.fields` | biến số nguyên `global` hoặc `per_player`, giá trị đầu là biểu thức hằng |
| Lượt | `turn` | `order: "round_robin"`, `phases[{id, actions}]`, `no_moves: "draw" \| "pass"` |
| Hành động | `actions` | `{id, args[{name, domain}], precondition[Cond], effects[Effect]}`; `domain` là `"cell"` hoặc `{"range": {min, max}}`; nước hợp lệ = tích Descartes các domain lọc qua precondition |
| May rủi | `chance` | `{id, source, then}`; `source` là `{"die": {die, into}}` (đều theo mặt xúc xắc) hoặc `{"weighted": [{weight, effects}]}` với trọng số nguyên |
| Kết thúc, điểm | `termination.rules`, `scoring` | luật `{when: Cond, outcome: {"winner": PlayerRef} \| "draw"}` kiểm theo thứ tự sau mỗi nước; `scoring {win, loss, draw}` là số nguyên |
| Tham số biến thể | `parameters`, `presets` | tham số nguyên có `min`/`max`/`default`; preset là bộ giá trị có tên. Tham chiếu bằng `{"param": "k"}` ở bất kỳ đâu nhận `IntExpr` |

### 2. Tập primitive

- `IntExpr`: số nguyên; từ khoá `"last_cell"`, `"move_count"`, `"players"`, `"current_player"`, `"last_mover"`,
  `"cell_count"`; `{"param"}`, `{"arg"}`, `{"var", "player"?}`, `{"add": [..]}`, `{"sub": [a, b]}`, `{"mul": [..]}`.
  Mọi phép tính dùng `i64` có kiểm tràn (tràn là lỗi, không quấn vòng).
- `PlayerRef`: `"current"`, `"last_mover"`, `"next"`, `{"seat": n}`.
- `Cond`: `all`, `any`, `not`, `compare {left, op: eq|ne|lt|le|gt|ge, right}`, `cell_empty`, `cell_owner {cell, player}`,
  `board_full`, `line {cell, length, owner, exact?}`, `in_phase`.
  `line` đếm chuỗi ô cùng chủ đi qua `cell` theo từng hướng của bàn (cả chiều xuôi và ngược); `exact: false`
  (mặc định) nghĩa là dài hơn `length` vẫn tính (freestyle).
- `Effect`: `place {cell, piece, owner}`, `clear_cell`, `set_var`, `add_var`, `chance`, `set_phase`, `end_turn`,
  `end_game`.

Spec được **biên dịch** thành IR dùng chỉ số (tên → chỉ số, tham số → hằng) trước khi chạy, nên trình thông dịch
không tra chuỗi trong vòng lặp nóng.

### 3. Biến thể tham số và mã băm

- Áp biến thể: preset (nếu có) rồi các giá trị ghi đè. Mỗi giá trị được kiểm theo khai báo tham số (tên phải tồn
  tại, kiểu `int`, trong `min..=max`); default và giá trị của mọi preset cũng được kiểm khi nạp.
- Spec đã giải: mọi `{"param": x}` thay bằng số, bỏ `presets`, `parameters[].default` = giá trị đã chọn. Vì vậy
  preset `tictactoe` và `m=3,n=3,k=3` viết tay cho cùng mã băm.
- Mã băm = SHA-256 (hex thường) của JSON chuẩn hoá của spec đã giải: khoá sắp xếp, không khoảng trắng. Spec chỉ
  chứa chuỗi, số nguyên, bool, mảng, object nên trùng với RFC 8785 (JCS); phía TypeScript tái tạo được bằng
  cách sắp khoá rồi `JSON.stringify`.

### 4. Interface engine

```rust
new_game(&Game, seed: u64, players: u8) -> Result<State, RuleError>
legal_moves(&State) -> Vec<Move>
apply(&State, &Move) -> Result<State, RuleError>
is_terminal(&State) -> bool
returns(&State) -> Vec<i64>          // 0 cho mọi ghế khi chưa kết thúc
State: Clone (Arc tới game + Vec nhỏ), Serialize; State::from_json(&Game, &str) để khôi phục
State::is_chance_node, chance_outcomes() -> Vec<(Move, u32)>, sample_chance() -> Option<Move>
GameRecord { spec_hash, seed, players, moves, result, game?, params? }; replay(&Game, &GameRecord)
```

`Game` = spec đã giải + IR đã biên dịch, nạp bằng `Game::from_json(spec_json, &Variant)`.

**Nút may rủi tường minh.** Hiệu ứng `chance` đặt một sự kiện chờ; sự kiện được giải sau khi danh sách hiệu ứng
hiện tại chạy xong. Khi đang chờ, `legal_moves` chỉ trả `{"action": "chance", "args": {"outcome": i}}` cho các kết
quả có trọng số > 0 (đúng kiểu OpenSpiel; MCTS GĐ1 duyệt hoặc lấy mẫu trên các nút này). `sample_chance` chọn kết
quả từ luồng ChaCha8 của ván: `ChaCha8Rng::seed_from_u64(seed)` đặt ở vị trí từ `2 * chance_draws`, lấy một `u64`
rồi nhân-dịch (`(x * total) >> 64`) để ra chỉ số, chỉ dùng số nguyên. Trạng thái chỉ lưu `seed` và `chance_draws`,
không lưu trạng thái RNG. Kết quả may rủi được ghi vào `GameRecord.moves` như mọi nước khác, nên phát lại không
phụ thuộc cách lấy mẫu.

**Tất định.** RNG duy nhất là `rand_chacha`; bot ngẫu nhiên dùng luồng riêng (`set_stream(1)`) của cùng seed. Logic
luật không dùng `HashMap`/`HashSet` (chỉ `Vec`, `BTreeMap`). Tên hành động/đối số được intern (`Name`) để `Move` là
`Copy`; bảng intern có giới hạn 16.384 tên, mỗi tên tối đa 64 byte, để đầu vào không tin cậy không làm phình bộ nhớ.

### 5. Hợp đồng JSON

**Move** (mọi game):

```json
{"action": "place", "args": {"cell": 112}}
```

`args` là object tên → số nguyên (có thể bỏ trống với hành động không đối số). Với caro, `cell = row * cols + col`.
Nước đặc biệt: `{"action": "chance", "args": {"outcome": i}}`, `{"action": "pass", "args": {}}`.

**State** (`State::to_json`, kiểu `StateSnapshot`):

```json
{
  "game": "mnk",
  "spec_hash": "f603…",
  "seed": 42,
  "players": 2,
  "current_player": 1,
  "phase": "main",
  "chance": null,
  "board": {"rows": 3, "cols": 3, "cells": [null, null, null, null, {"piece": "stone", "owner": 0}, null, null, null, null]},
  "vars": {"global": {}, "per_player": {}},
  "move_count": 1,
  "last_cell": 4,
  "last_mover": 0,
  "chance_draws": 0,
  "terminal": false,
  "winner": null,
  "returns": null
}
```

Khi kết thúc: `current_player: null`, `terminal: true`, `winner` là ghế thắng hoặc `null` nếu hoà, `returns` là
mảng số nguyên theo ghế (caro: thắng 1, thua -1, hoà 0). `chance` là id sự kiện đang chờ (khi đó `current_player`
vẫn là ghế sẽ đi sau khi giải).

**GameRecord**:

```json
{
  "spec_hash": "f603…",
  "seed": 1,
  "players": 2,
  "moves": [{"action": "place", "args": {"cell": 4}}],
  "result": {"winner": 0, "returns": [1, -1]},
  "game": "mnk",
  "params": {"k": 3, "m": 3, "n": 3}
}
```

`game` và `params` là gợi ý tuỳ chọn để công cụ tìm lại spec; việc kiểm chứng chỉ dựa vào `spec_hash`. `replay`
từ chối khi mã băm khác, một nước bị từ chối, ván chưa kết thúc sau nước cuối, hoặc kết quả khác bản ghi.

### 6. Caro m,n,k

`games/mnk/spec.json`: tham số `m`, `n` (1..64, mặc định 15), `k` (1..64, mặc định 5), freestyle; preset
`tictactoe` (3,3,3), `gomoku-freestyle` (15,15,5), `caro-19` (19,19,5). Một hành động `place(cell)` với
precondition `cell_empty`, hiệu ứng `place` + `end_turn`; kết thúc khi `line` qua `last_cell` dài ≥ k của
`last_mover`, hoặc `board_full` thì hoà. Không có dòng Rust nào riêng cho caro.

## Cờ cá ngựa cần thêm gì (GĐ1)

> Đã làm ở GĐ1: xem [ADR 0004](0004-ludo-primitives.md) cho primitive thực tế (khác đôi chỗ so với dự kiến dưới đây).

Interface engine và cơ chế nút may rủi giữ nguyên; chỉ thêm primitive vào spec:

- **Bàn dạng đồ thị tường minh** `board: {"graph": {cells, edges}}` hoặc bộ sinh `tracks`: đường đi vòng chung,
  điểm xuất phát riêng từng màu, cột về chuồng riêng từng màu, ô an toàn (gắn nhãn ô: `cell_tags`).
- **Quân có danh tính và vị trí**: mỗi người 4 quân (`pieces[{id, per_player: 4}]`), trạng thái lưu vị trí từng
  quân (chuồng/đường/đích) thay vì chỉ "ô có quân gì"; cho phép nhiều quân một ô (chồng quân).
- **Domain đối số** `piece_of: "current"` để chọn quân cần đi.
- **Effect** `move_along {piece, steps, track}` (đi theo đường của màu, rẽ vào cột về chuồng, cấm vượt đích
  hoặc dừng nếu vượt tuỳ luật), `capture` / `send_home {cell, except_owner}` (đá quân), `extra_turn`.
- **Cond** `piece_at {piece, zone}`, `path_clear`, `all_pieces_home {player}` cho điều kiện thắng; `die_value`
  qua biến `roll` đã có.
- **Luật lượt**: tung 6 được đi thêm (dùng `set_phase` + điều kiện trên `roll`, đã có), giới hạn số lần tung 6
  liên tiếp (biến đếm `per_player`, đã có). `no_moves: "pass"` đã có cho trường hợp không đi được.
- **Kết quả nhiều người**: xếp hạng theo thứ tự về đích (`outcome: {"ranking": ...}`, `scoring` theo hạng) thay
  cho chỉ thắng/thua.

## Phương án đã loại

- **Script nhúng (Lua/Rhai/WASM) trong spec**: linh hoạt nhưng khó kiểm chứng, khó cho LLM sinh đúng (GĐ2), khó
  chứng minh tất định và kết thúc. ROADMAP chốt kiểu khai báo.
- **Dùng thẳng GDL/Ludii ludeme**: biểu đạt mạnh nhưng nặng, không có sẵn trong Rust, khó nối schemars/serde và
  khó giữ mã băm ổn định; có thể làm cầu nối sau (GĐ3).
- **Viết luật caro bằng Rust rồi "khai báo hoá" sau**: vi phạm "luật là dữ liệu" và cổng GĐ4.
- **Lưu trạng thái RNG trong `State`**: làm JSON trạng thái phình và phụ thuộc định dạng serde của rand_chacha;
  thay bằng `seed` + bộ đếm lượt rút.
- **`Move` với `String`/`BTreeMap`**: cấp phát mỗi nước, chậm ~10 lần trong playout; thay bằng tên intern +
  mảng đối số cố định, vẫn giữ đúng hình JSON.
- **Kiểm biến thể bằng validator JSON Schema đầy đủ lúc chạy**: thêm phụ thuộc nặng; kiểu serde
  `deny_unknown_fields` + kiểm phạm vi tham số + biên dịch có kiểm tên đã đủ cho v0. JSON Schema dùng cho công cụ
  bên ngoài (pipeline GĐ2, editor).

## Hệ quả

- Hiệu năng (bản release, 1 lõi, máy dev): caro 15×15 k=5 khoảng 3.000 ván ngẫu nhiên/giây (~109 nước/ván),
  3×3 khoảng 400.000 ván/giây; đạt cổng ≥ 1.000 ván/giây/lõi.
- Sai khác nhỏ so với ROADMAP mục 5: `new_game` trả `Result` (số người chơi sai là lỗi); khôi phục `State` từ JSON
  cần `Game` (`State::from_json(&game, json)`) vì JSON trạng thái không nhúng spec; `GameRecord` có thêm hai gợi ý
  tuỳ chọn `game`, `params`.
