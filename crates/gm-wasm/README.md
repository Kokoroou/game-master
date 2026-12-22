# gm-wasm

Binding wasm-bindgen mỏng quanh `gm-core` và `gm-bot`. Không có logic luật riêng: mọi thứ hỏi engine. Dữ liệu trao đổi là chuỗi
JSON theo [ADR 0002](../../docs/adr/0002-rule-spec-v0.md) (Move, State, GameRecord).

## API JS

```ts
class WasmGame {
  static fromSpec(specJson: string, variantJson: string): WasmGame; // variant: {"preset":"tictactoe","params":{"k":3}}; "" = mặc định
  specHash(): string;
  newGame(seed: bigint | number | string, players: number): string;  // State JSON
  legalMoves(stateJson: string): string;                              // JSON mảng Move
  apply(stateJson: string, moveJson: string): string;                 // State JSON mới; NÉM Error nếu sai
  isTerminal(stateJson: string): boolean;
  returns(stateJson: string): string;                                 // JSON mảng số nguyên, vd "[1,-1]"
  isChanceNode(stateJson: string): boolean;
  sampleChance(stateJson: string): string | undefined;                // Move may rủi do seed quyết định
  codedMoves(stateJson: string): string;                              // JSON [{"code","move"}], cùng thứ tự legalMoves
  moveCode(stateJson: string, moveJson: string): string;              // nước → mã GMN1
  moveFromCode(stateJson: string, code: string): string;              // mã GMN1 → nước
  // moveCode, moveFromCode: {"ok":true,"coded":{"code","move"}} | {"ok":false,"code":"illegal_move|bad_token","message"}
  botMove(stateJson: string, bot: string, seed: bigint | number | string): string;   // Move JSON
  botSearch(stateJson: string, bot: string, seed: bigint | number | string): string; // kèm thống kê MCTS
}
function applyDiff(baseSpecJson: string, diffJson: string): string; // spec đầy đủ của biến thể cấu trúc (ADR 0006)
function specHash(specJson: string): string; // mã băm spec như đã viết (`base_hash`), khác game.specHash()
function botSeed(gameSeed: bigint | number | string, seat: number): string; // u64 thập phân
function replay(specJson: string, variantJson: string, recordJson: string): string;
// {"ok":true,"spec_hash":"..","result":{"winner":0,"returns":[1,-1]}}
// {"ok":false,"code":"spec_hash_mismatch|illegal_move|not_terminal|setup_failed|result_mismatch|bad_record","message":".."}
// Ký hiệu GMN1 (ADR 0005); lỗi dạng {"ok":false,"code","message"}
function notationEncode(specJson: string, variantJson: string, recordJson: string, optionsJson: string): string;
function notationEncodeMoves(specJson: string, variantJson: string, seed: bigint | number | string, players: number,
  movesJson: string, optionsJson: string): string; // như trên, cho cả ván chưa kết thúc
function notationHeader(text: string): string;
function notationDecode(specJson: string, text: string): string; // ván chưa kết thúc: finished=false, record=null
```

`WasmGame` có `free()` do wasm-bindgen sinh; gọi khi bỏ game nếu giữ lâu.

### Seed u64
Truyền `BigInt` (khuyến nghị), số nguyên an toàn (≤ 2^53−1) hoặc chuỗi thập phân. Số không nguyên, âm hoặc vượt
2^53−1 dạng `number` bị từ chối. Lưu ý: State JSON chứa `seed` dạng số JSON; **đừng `JSON.parse` rồi `stringify` lại**
state với seed > 2^53−1 (mất chính xác). Coi State là chuỗi mờ, chỉ truyền qua lại; đọc trường nào thì đọc, đừng ghi
lại. Với `GameRecord`, ghi `seed` bằng số JSON (dùng `JSON.rawJSON`/chuỗi tự dựng nếu seed lớn) hoặc dùng seed nhỏ.

### Lưu ý
- Tên action/arg được intern vào bộ nhớ tĩnh của engine (`Name::intern`), nên dùng bộ tên hữu hạn (hợp đồng spec).

### Bot (`gm-bot`, ADR 0003)
- `bot`: `random | easy | medium | hard | mcts:N[:C] | guided:N[:C]` hoặc BotSpec JSON
  `{"kind":"mcts","iterations":N,"exploration":C}`. Mức: `random` (bậc 0), `easy`/`medium`/`hard` = 100 / 1.000 / 5.000
  vòng tìm kiếm mỗi nước: có hàm đánh giá nếu game có `games/<id>/bot.json`, không thì MCTS thuần (ADR 0010).
- Tất định: cùng (bot, seed, state) luôn ra cùng nước, native hay wasm. Ở nút may rủi `botMove` trả đúng
  `sampleChance` (bot không tự gieo). Ván đã xong thì ném lỗi.
- `botSeed(gameSeed, seat)` = `derive(gameSeed, 1000 + seat)` như `gm_bot::sim`, để ván trên web khớp mô phỏng hàng loạt.
- `botSearch` trả `{"move", "player", "iterations", "moves": [{"move", "visits", "value"}]}` (giảm dần theo visits;
  `value` trong `[0, 1]` cho người đang đi). Bot ngẫu nhiên và nút may rủi: `iterations = 0`, `moves = []`.
- Thời gian nghĩ một nước, gói `web` trong Node 22 (máy dev, 1 lõi, không `wasm-opt`). Vị trí "có lựa chọn" là vị trí
  có ≥ 2 nước hợp lệ sau một đoạn chơi ngẫu nhiên; nước bắt buộc (gieo, bỏ lượt, chỉ một ngựa đi được) gần như tức thì.

  | Vị trí | Random | Dễ (100) | Vừa (1.000) | Khó (5.000) |
  | --- | --- | --- | --- | --- |
  | Caro 3×3, đầu ván | ~1 ms | ~2 ms | ~8 ms | ~19 ms |
  | Caro 15×15, đầu ván | < 1 ms | ~70 ms | ~0,68 s | ~5,4 s |
  | Caro 15×15, giữa ván | < 1 ms | ~47 ms | ~0,52 s | ~2,5 s |
  | Cá ngựa 2 người (`dan-gian`), có lựa chọn | < 1 ms | ~26 ms | ~0,26 s | ~1,25 s |
  | Cá ngựa 4 người (`dan-gian`), có lựa chọn | < 1 ms | ~87 ms | ~0,84 s | ~4,2 s |

  Wasm chậm hơn native khoảng 2 lần (native caro 15×15 Vừa ~0,3 s). Web `/play` tắt mức có ước lượng > 2 s/nước
  (`apps/web/src/engine/bots.ts`): Khó chỉ bật cho caro ≤ 148 ô (tới 12×12) và cá ngựa 2 người.
  Đo lại: `crates/gm-wasm/build.sh web`, rồi chạy một script Node gọi `initSync` + `botMove` trên các vị trí trên.

## Build

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked   # phải khớp bản wasm-bindgen trong Cargo.toml
crates/gm-wasm/build.sh        # -> crates/gm-wasm/pkg/{web,bundler}/ (gitignored); dùng wasm-opt nếu có trong PATH
crates/gm-wasm/build.sh test   # wasm-bindgen-test trong Node
```

### Kích thước và tốc độ

Profile `wasm` (workspace): `opt-level=3`, `lto`, `panic="abort"`, `codegen-units=1`, `strip=true`. Có bot thì
tốc độ quan trọng hơn kích thước: so với `opt-level="z"`, MCTS nhanh gấp ~1,8 lần (caro 15×15 Vừa 1,13 s → 0,67 s;
cá ngựa 4 người Vừa 1,6 s → 0,88 s), gói lớn hơn ~85 KB gzip. `"s"` nằm giữa (0,97 s; 225 KB gzip). `strip=true`
bỏ section `name` (~790 KB thô). Đo được (gồm cả `gm-bot`, chưa `wasm-opt`): 902 KB thô / 296 KB gzip.
`build.sh` chạy thêm `wasm-opt -O3` nếu có trong PATH (job `wasm` cài binaryen; job `web` và `deploy` thì không).

## Cách tiêu thụ

- **Web** (`apps/web`): `pkg/web`, đích `--target web`, chạy trong Web Worker (`src/engine/engine.worker.ts`,
  `init()` để Vite bundle `.wasm` thành asset); `WasmEngine` bọc `WasmGame` sau interface `EngineClient`, giữ State
  là chuỗi. `npm run check/test/build/dev` tự gọi `scripts/ensure-wasm.mjs` (→ `build.sh web` khi gói thiếu hoặc cũ).
- **Worker** (`apps/api`, Cloudflare): `pkg/bundler`, đích `--target bundler`. Wrangler hỗ trợ `import wasm from './gm_wasm_bg.wasm'`
  (module `CompiledWasm`); với bản `web` có thể dùng `initSync({ module: wasmModule })`. Đợt nối sẽ chọn một
  trong hai và kiểm bằng vitest pool Workers; `verify.ts` gọi `replay(...)`.
- Cả hai: spec JSON lấy từ `games/<id>/spec.json`, nhúng lúc build (import `?raw`).
