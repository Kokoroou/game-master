/**
 * Nạp engine Rust (crates/gm-wasm, gói `pkg/bundler`) trong Worker.
 *
 * Gói bundler dùng `import * as wasm from "./gm_wasm_bg.wasm"` (ESM integration) mà Workers không có; thay vào đó
 * Wrangler/vitest nạp `.wasm` thành `WebAssembly.Module` (rule CompiledWasm), ta tự tạo instance với bảng import là
 * chính glue `gm_wasm_bg.js` rồi gắn vào glue bằng `__wbg_set_wasm`. Instance tạo một lần cho mỗi isolate.
 *
 * Gói phải được build trước: `npm run build:wasm` (gọi `crates/gm-wasm/build.sh`).
 */
import * as glue from "../../../../crates/gm-wasm/pkg/bundler/gm_wasm_bg.js";
import wasmModule from "../../../../crates/gm-wasm/pkg/bundler/gm_wasm_bg.wasm";

let ready = false;

function ensureInit(): void {
  if (ready) return;
  const instance = new WebAssembly.Instance(wasmModule, {
    "./gm_wasm_bg.js": glue as unknown as WebAssembly.ModuleImports,
  });
  glue.__wbg_set_wasm(instance.exports);
  (instance.exports.__wbindgen_start as () => void)();
  ready = true;
}

export type WasmGame = glue.WasmGame;

export function wasmFromSpec(specJson: string, variantJson: string): WasmGame {
  ensureInit();
  return glue.WasmGame.fromSpec(specJson, variantJson);
}

/** Spec đầy đủ (JSON) của một biến thể cấu trúc: áp diff lên spec gốc bằng `gm_core::diff::apply_diff`. */
export function wasmApplyDiff(baseSpecJson: string, diffJson: string): string {
  ensureInit();
  return glue.applyDiff(baseSpecJson, diffJson);
}

export function wasmReplay(specJson: string, variantJson: string, recordJson: string): string {
  ensureInit();
  return glue.replay(specJson, variantJson, recordJson);
}

export function wasmNotationEncode(specJson: string, variantJson: string, recordJson: string, optionsJson: string): string {
  ensureInit();
  return glue.notationEncode(specJson, variantJson, recordJson, optionsJson);
}

/** Như `wasmNotationEncode` nhưng nhận các nước đã đi, kể cả khi ván chưa kết thúc. */
export function wasmNotationEncodeMoves(
  specJson: string,
  variantJson: string,
  seed: bigint | number | string,
  players: number,
  movesJson: string,
  optionsJson: string,
): string {
  ensureInit();
  return glue.notationEncodeMoves(specJson, variantJson, seed, players, movesJson, optionsJson);
}

export function wasmNotationHeader(text: string): string {
  ensureInit();
  return glue.notationHeader(text);
}

export function wasmNotationDecode(specJson: string, text: string): string {
  ensureInit();
  return glue.notationDecode(specJson, text);
}

/** Mã băm của spec như đã viết (`base_hash` của diff). */
export function wasmSpecHash(specJson: string): string {
  ensureInit();
  return glue.specHash(specJson);
}

/** Kiểm một spec không tin cậy (crates/gm-wasm/src/check.rs); trả JSON. */
export function wasmCheckSpec(specJson: string, maxStepCost: number): string {
  ensureInit();
  return glue.checkSpec(specJson, maxStepCost);
}
