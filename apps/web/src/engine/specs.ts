/**
 * Danh mục game: spec JSON lấy thẳng từ `games/<id>/spec.json` lúc build (luật là dữ liệu).
 * Chỉ đọc siêu dữ liệu (tham số, preset) để dựng giao diện và ghi `GameRecord`; luật do engine chạy.
 */
import mnkSpec from '../../../../games/mnk/spec.json';
import ludoSpec from '../../../../games/ludo/spec.json';
import type { GameParams } from './EngineClient';
import { variantOf } from './variant';

export { variantOf };

export type GameId = 'mnk' | 'ludo';
export const GAME_IDS: readonly GameId[] = ['mnk', 'ludo'];

interface SpecParam {
  name: string;
  description: string;
  default: number;
  min: number;
  max: number;
}
interface SpecMeta {
  id: string;
  name: string;
  players: { min: number; max: number };
  parameters: SpecParam[];
  presets: Record<string, { description: string; params: Record<string, number> }>;
}

export const SPECS: Record<GameId, SpecMeta> = {
  mnk: mnkSpec as unknown as SpecMeta,
  ludo: ludoSpec as unknown as SpecMeta,
};

export function isGameId(v: unknown): v is GameId {
  return v === 'mnk' || v === 'ludo';
}

/** Giá trị đầy đủ của mọi tham số: mặc định ← preset ← ghi đè. Ném lỗi nếu ngoài khoảng của spec. */
export function effectiveParams(gameId: GameId, params: GameParams): Record<string, number> {
  const spec = SPECS[gameId];
  const v = variantOf(params);
  const out: Record<string, number> = {};
  for (const p of spec.parameters) out[p.name] = p.default;
  if (v.preset) {
    const preset = spec.presets[v.preset];
    if (!preset) throw new Error(`Không có preset "${v.preset}"`);
    Object.assign(out, preset.params);
  }
  Object.assign(out, v.params);
  for (const p of spec.parameters) {
    const x = out[p.name]!;
    if (x < p.min || x > p.max) throw new Error(`${p.description}: phải từ ${p.min} đến ${p.max}`);
  }
  return out;
}
