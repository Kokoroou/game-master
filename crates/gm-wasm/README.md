# gm-wasm

Binding wasm-bindgen mỏng quanh `gm-core`. Không có logic luật riêng: mọi thứ hỏi engine. Dữ liệu trao đổi là chuỗi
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
}
function replay(specJson: string, variantJson: string, recordJson: string): string;
// {"ok":true,"spec_hash":"..","result":{"winner":0,"returns":[1,-1]}}
// {"ok":false,"code":"spec_hash_mismatch|illegal_move|not_terminal|setup_failed|result_mismatch|bad_record","message":".."}
```

`WasmGame` có `free()` do wasm-bindgen sinh; gọi khi bỏ game nếu giữ lâu.

### Seed u64
Truyền `BigInt` (khuyến nghị), số nguyên an toàn (≤ 2^53−1) hoặc chuỗi thập phân. Số không nguyên, âm hoặc vượt
2^53−1 dạng `number` bị từ chối. Lưu ý: State JSON chứa `seed` dạng số JSON; **đừng `JSON.parse` rồi `stringify` lại**
state với seed > 2^53−1 (mất chính xác). Coi State là chuỗi mờ, chỉ truyền qua lại; đọc trường nào thì đọc, đừng ghi
lại. Với `GameRecord`, ghi `seed` bằng số JSON (dùng `JSON.rawJSON`/chuỗi tự dựng nếu seed lớn) hoặc dùng seed nhỏ.

### Lưu ý
- Tên action/arg được intern vào bộ nhớ tĩnh của engine (`Name::intern`), nên dùng bộ tên hữu hạn (hợp đồng spec).
- Chưa có bot. Chỗ chừa: `botMove(stateJson, level, seed): string` sẽ nối khi `gm-bot` xong.

## Build

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked   # phải khớp bản wasm-bindgen trong Cargo.toml
crates/gm-wasm/build.sh        # -> crates/gm-wasm/pkg/{web,bundler}/ (gitignored); dùng wasm-opt nếu có trong PATH
crates/gm-wasm/build.sh test   # wasm-bindgen-test trong Node
```

Profile `wasm` (workspace): `opt-level="z"`, `lto`, `panic="abort"`, `codegen-units=1`. Kích thước đo được:
khoảng 560 KB thô / 161 KB gzip khi chưa `wasm-opt`; 490 KB / 188 KB gzip sau `wasm-opt -Oz` (gzip lớn hơn một
chút vì wasm-opt đổi cấu trúc mã; web nên dùng bản nào gzip/brotli nhỏ hơn khi đo lại).

## Cách tiêu thụ (nối ở đợt sau, không sửa `apps/` ở PR này)

- **Web** (`apps/web`, Vite/Astro): `pkg/web`, đích `--target web`. Trong Web Worker:
  `import init, { WasmGame } from '.../gm_wasm.js'; await init(new URL('.../gm_wasm_bg.wasm', import.meta.url))`
  (Vite bundle .wasm thành asset). `EngineClient` bọc `WasmGame`, giữ State là chuỗi.
- **Worker** (`apps/api`, Cloudflare): `pkg/bundler`, đích `--target bundler`. Wrangler hỗ trợ `import wasm from './gm_wasm_bg.wasm'`
  (module `CompiledWasm`); với bản `web` có thể dùng `initSync({ module: wasmModule })`. Đợt nối sẽ chọn một
  trong hai và kiểm bằng vitest pool Workers; `verify.ts` gọi `replay(...)`.
- Cả hai: spec JSON lấy từ `games/<id>/spec.json`, nhúng lúc build (import `?raw`).
