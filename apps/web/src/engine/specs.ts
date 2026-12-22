/**
 * Danh mục game: spec JSON lấy thẳng từ `games/<id>/spec.json` lúc build (luật là dữ liệu). Biến thể cấu trúc
 * (`games/<gốc>/variants/<id>.json`) được dựng thành spec đầy đủ bằng `applyDiff` rồi nạp vào engine như game riêng.
 * Chỉ đọc siêu dữ liệu (tham số, preset) để dựng giao diện và ghi `GameRecord`; luật do engine chạy.
 */
import mnkSpec from '../../../../games/mnk/spec.json';
import mnkGravityDiff from '../../../../games/mnk/variants/mnk-gravity.json';
import ludoSpec from '../../../../games/ludo/spec.json';
import harvestSpec from '../../../../games/harvest/spec.json';
import kalahSpec from '../../../../games/kalah/spec.json';
import oAnQuanSpec from '../../../../games/o-an-quan/spec.json';
import dotsSpec from '../../../../games/dots-and-boxes/spec.json';
import { applyDiff, type SpecDiff } from './diff';
import type { GameParams } from './EngineClient';
import { variantOf } from './variant';

export { variantOf };

/** `mnk-gravity` là biến thể cấu trúc của `mnk` (quân rơi theo cột); trên web chơi preset `connect-4`. */
export type GameId = 'mnk' | 'mnk-gravity' | 'ludo' | 'harvest' | 'kalah' | 'o-an-quan' | 'dots-and-boxes';
export const GAME_IDS: readonly GameId[] = ['mnk', 'mnk-gravity', 'ludo', 'harvest', 'kalah', 'o-an-quan', 'dots-and-boxes'];

/** Game hai người chọn luật theo preset của spec, vẽ trên bàn riêng: Kalah, Ô ăn quan, Nối điểm tạo ô. */
export type BoardGameId = 'kalah' | 'o-an-quan' | 'dots-and-boxes';
export const BOARD_GAME_IDS: readonly BoardGameId[] = ['kalah', 'o-an-quan', 'dots-and-boxes'];
export function isBoardGame(g: GameId): g is BoardGameId {
  return (BOARD_GAME_IDS as readonly GameId[]).includes(g);
}

/**
 * Tính năng bật theo game. `bots: false` = giai đoạn này chỉ chơi người với người trên cùng một máy: giao diện ẩn
 * lựa chọn đối thủ, mọi ghế là người, link `vs=bot` bị bỏ qua. Bật bot cho một game chỉ cần đổi cờ ở đây (engine đã
 * có bot ngẫu nhiên và MCTS cho mọi spec).
 */
export const GAME_FEATURES: Record<GameId, { bots: boolean }> = {
  mnk: { bots: true },
  'mnk-gravity': { bots: true },
  ludo: { bots: true },
  harvest: { bots: true },
  kalah: { bots: false },
  'o-an-quan': { bots: false },
  'dots-and-boxes': { bots: false },
};

export function hasBots(g: GameId): boolean {
  return GAME_FEATURES[g].bots;
}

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

const mnkGravitySpec = applyDiff(mnkSpec, mnkGravityDiff as unknown as SpecDiff);

/** Spec đầy đủ (đối tượng JSON) theo id game, để gửi cho engine. */
export const SPEC_JSON: Record<GameId, object> = {
  mnk: mnkSpec,
  'mnk-gravity': mnkGravitySpec,
  ludo: ludoSpec,
  harvest: harvestSpec,
  kalah: kalahSpec,
  'o-an-quan': oAnQuanSpec,
  'dots-and-boxes': dotsSpec,
};

/** Chuỗi spec cho `WasmCore` (engine chuẩn hoá trước khi băm nên `JSON.stringify` cho cùng `spec_hash`). */
export function specStrings(): Record<GameId, string> {
  return Object.fromEntries(GAME_IDS.map((g) => [g, JSON.stringify(SPEC_JSON[g])])) as Record<GameId, string>;
}

export const SPECS: Record<GameId, SpecMeta> = {
  mnk: mnkSpec as unknown as SpecMeta,
  'mnk-gravity': mnkGravitySpec as unknown as SpecMeta,
  ludo: ludoSpec as unknown as SpecMeta,
  harvest: harvestSpec as unknown as SpecMeta,
  kalah: kalahSpec as unknown as SpecMeta,
  'o-an-quan': oAnQuanSpec as unknown as SpecMeta,
  'dots-and-boxes': dotsSpec as unknown as SpecMeta,
};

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
