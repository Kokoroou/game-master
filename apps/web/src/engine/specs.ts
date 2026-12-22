/**
 * Danh mục game: spec JSON lấy thẳng từ `games/<id>/spec.json` lúc build (luật là dữ liệu). Biến thể cấu trúc
 * (`games/<gốc>/variants/<id>.json`) được engine WASM dựng thành spec đầy đủ (`applyDiff`, ADR 0006) trong
 * `specStrings`, rồi nạp như game riêng. Giao diện (luồng chính, không nạp WASM) chỉ cần siêu dữ liệu: của spec gốc
 * cộng phần đầu và preset mà diff thêm (test đối chiếu với spec engine dựng ra).
 * Chỉ đọc siêu dữ liệu (tham số, preset) để dựng giao diện và ghi `GameRecord`; luật do engine chạy.
 */
import mnkSpec from '../../../../games/mnk/spec.json';
import mnkGravityDiff from '../../../../games/mnk/variants/mnk-gravity.json';
import ludoSpec from '../../../../games/ludo/spec.json';
import harvestSpec from '../../../../games/harvest/spec.json';
import type { GameParams } from './EngineClient';
import { variantOf } from './variant';

export { variantOf };

/** `mnk-gravity` là biến thể cấu trúc của `mnk` (quân rơi theo cột); trên web chơi preset `connect-4`. */
export type GameId = 'mnk' | 'mnk-gravity' | 'ludo' | 'harvest';
export const GAME_IDS: readonly GameId[] = ['mnk', 'mnk-gravity', 'ludo', 'harvest'];

/** Game vẽ trên bàn lưới X/O (`Board`): caro và caro thả quân. */
export type GridGameId = 'mnk' | 'mnk-gravity';
export function isGridGame(g: GameId): g is GridGameId {
  return g === 'mnk' || g === 'mnk-gravity';
}

interface SpecParam {
  name: string;
  description: string;
  default: number;
  min: number;
  max: number;
}
export interface SpecMeta {
  id: string;
  name: string;
  players: { min: number; max: number };
  parameters: SpecParam[];
  presets: Record<string, { description: string; params: Record<string, number> }>;
}

/** Siêu dữ liệu của biến thể cấu trúc: chỉ đọc đầu diff và các preset diff thêm, không áp diff. */
function variantMeta(base: SpecMeta, diff: typeof mnkGravityDiff): SpecMeta {
  const presets = { ...base.presets };
  for (const op of diff.ops) {
    if (op.op === 'add' && op.path.startsWith('/presets/')) {
      presets[op.path.slice('/presets/'.length)] = op.value as SpecMeta['presets'][string];
    }
  }
  return { ...base, id: diff.id, name: diff.name, presets };
}

export const SPECS: Record<GameId, SpecMeta> = {
  mnk: mnkSpec as unknown as SpecMeta,
  'mnk-gravity': variantMeta(mnkSpec as unknown as SpecMeta, mnkGravityDiff),
  ludo: ludoSpec as unknown as SpecMeta,
  harvest: harvestSpec as unknown as SpecMeta,
};

/**
 * Chuỗi spec cho `WasmCore` (engine chuẩn hoá trước khi băm nên `JSON.stringify` cho cùng `spec_hash`). Gọi sau khi
 * WASM đã init, vì biến thể cấu trúc do chính engine dựng.
 */
export function specStrings(engine: { applyDiff(baseSpecJson: string, diffJson: string): string }): Record<GameId, string> {
  return {
    mnk: JSON.stringify(mnkSpec),
    'mnk-gravity': engine.applyDiff(JSON.stringify(mnkSpec), JSON.stringify(mnkGravityDiff)),
    ludo: JSON.stringify(ludoSpec),
    harvest: JSON.stringify(harvestSpec),
  };
}

export function isGameId(v: unknown): v is GameId {
  return typeof v === 'string' && (GAME_IDS as readonly string[]).includes(v);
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
