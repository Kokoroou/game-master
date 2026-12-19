import type { EngineClient } from './EngineClient';
import { MockMnkEngine } from './MockMnkEngine';

export * from './EngineClient';

/** Điểm duy nhất cần đổi khi chuyển từ mock sang WASM (GĐ1). */
export function createEngine(): EngineClient {
  return new MockMnkEngine();
}
