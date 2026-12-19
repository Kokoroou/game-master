/**
 * Web Worker chạy engine WASM: UI không đứng khi bot nghĩ. Giao thức: `{id, req}` → `{id, ok, value | error}`.
 */
import init, * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import mnkSpec from '../../../../games/mnk/spec.json?raw';
import ludoSpec from '../../../../games/ludo/spec.json?raw';
import { WasmCore, type EngineRequest } from './wasmCore';

interface WorkerScope {
  onmessage: ((e: MessageEvent<{ id: number; req: EngineRequest }>) => void) | null;
  postMessage(message: unknown): void;
}
const scope = self as unknown as WorkerScope;
const ready = init().then(() => new WasmCore(wasm, { mnk: mnkSpec, ludo: ludoSpec }));

scope.onmessage = async (e: MessageEvent<{ id: number; req: EngineRequest }>) => {
  const { id, req } = e.data;
  try {
    const core = await ready;
    scope.postMessage({ id, ok: true, value: core.handle(req) });
  } catch (err) {
    scope.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
