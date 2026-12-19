import type { GameParams } from './EngineClient';

/** Biến thể gửi cho engine: `{preset?, params}` (mọi khoá khác `preset` là tham số spec). */
export function variantOf(params: GameParams): { preset?: string; params: Record<string, number> } {
  const out: { preset?: string; params: Record<string, number> } = { params: {} };
  for (const [k, v] of Object.entries(params)) {
    if (k === 'preset') {
      if (typeof v === 'string' && v) out.preset = v;
    } else if (typeof v === 'number' && Number.isInteger(v)) {
      out.params[k] = v;
    } else {
      throw new Error(`Tham số "${k}" phải là số nguyên`);
    }
  }
  return out;
}
