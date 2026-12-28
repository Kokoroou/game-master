// Kiểu cho module do Wrangler/vitest nạp: `.wasm` thành WebAssembly.Module (rule CompiledWasm mặc định).
declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}

// Glue do wasm-bindgen sinh cho đích bundler (gói không kèm .d.ts cho file này). Chỉ khai phần API dùng tới,
// khớp `crates/gm-wasm/pkg/bundler/gm_wasm.d.ts`.
declare module "*/gm-wasm/pkg/bundler/gm_wasm_bg.js" {
  export class WasmGame {
    private constructor();
    free(): void;
    static fromSpec(specJson: string, variantJson: string): WasmGame;
    specHash(): string;
    newGame(seed: bigint | number | string, players: number): string;
    legalMoves(stateJson: string): string;
    codedMoves(stateJson: string): string;
    botSearch(stateJson: string, bot: string, seed: bigint | number | string): string;
    moveCode(stateJson: string, moveJson: string): string;
    moveFromCode(stateJson: string, code: string): string;
    apply(stateJson: string, moveJson: string): string;
    isTerminal(stateJson: string): boolean;
    returns(stateJson: string): string;
    isChanceNode(stateJson: string): boolean;
    sampleChance(stateJson: string): string | undefined;
  }
  export function specHash(spec_json: string): string;
  export function checkSpec(spec_json: string, max_step_cost: number): string;
  export function applyDiff(baseSpecJson: string, diffJson: string): string;
  export function replay(specJson: string, variantJson: string, recordJson: string): string;
  export function notationEncode(specJson: string, variantJson: string, recordJson: string, optionsJson: string): string;
  export function notationEncodeMoves(
    specJson: string,
    variantJson: string,
    seed: bigint | number | string,
    players: number,
    movesJson: string,
    optionsJson: string,
  ): string;
  export function notationHeader(text: string): string;
  export function notationDecode(specJson: string, text: string): string;
  export function __wbg_set_wasm(exports: WebAssembly.Exports): void;
}
