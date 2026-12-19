import { WasmEngine, WorkerTransport } from './WasmEngine';

export * from './EngineClient';
export { WasmEngine, snapshotOf, type Snapshot, type PieceSnapshot } from './WasmEngine';

/** Engine Rust (WASM) chạy trong Web Worker. */
export function createEngine(): WasmEngine {
  return new WasmEngine(new WorkerTransport(() => new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })));
}
