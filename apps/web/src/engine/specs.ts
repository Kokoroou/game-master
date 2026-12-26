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
import kalahSpec from '../../../../games/kalah/spec.json';
import oAnQuanSpec from '../../../../games/o-an-quan/spec.json';
import dotsSpec from '../../../../games/dots-and-boxes/spec.json';
import morrisSpec from '../../../../games/nine-mens-morris/spec.json';
import reversiSpec from '../../../../games/reversi/spec.json';
import draughtsSpec from '../../../../games/draughts/spec.json';
import coGanhSpec from '../../../../games/co-ganh/spec.json';
import owareSpec from '../../../../games/oware/spec.json';
import breakthroughSpec from '../../../../games/breakthrough/spec.json';
import foxSpec from '../../../../games/fox-and-hounds/spec.json';
import alquerqueSpec from '../../../../games/alquerque/spec.json';
import fanoronaSpec from '../../../../games/fanorona/spec.json';
import foxAndGeeseSpec from '../../../../games/fox-and-geese/spec.json';
import baghChalSpec from '../../../../games/bagh-chal/spec.json';
import taflSpec from '../../../../games/tafl/spec.json';
import chessSpec from '../../../../games/chess/spec.json';
import xiangqiSpec from '../../../../games/xiangqi/spec.json';
import shatranjSpec from '../../../../games/shatranj/spec.json';
import makrukSpec from '../../../../games/makruk/spec.json';
import nimSpec from '../../../../games/nim/spec.json';
import congkakSpec from '../../../../games/congkak/spec.json';
import snakesSpec from '../../../../games/snakes-and-ladders/spec.json';
import urSpec from '../../../../games/royal-game-of-ur/spec.json';
import gooseSpec from '../../../../games/game-of-the-goose/spec.json';
import type { GameParams } from './EngineClient';
import { variantOf } from './variant';

export { variantOf };

/** `mnk-gravity` là biến thể cấu trúc của `mnk` (quân rơi theo cột); trên web chơi preset `connect-4`. */
export type GameId = 'mnk' | 'mnk-gravity' | 'ludo' | 'harvest' | BoardGameId;
export const GAME_IDS: readonly GameId[] = [
  'mnk',
  'mnk-gravity',
  'ludo',
  'harvest',
  'kalah',
  'o-an-quan',
  'dots-and-boxes',
  'nine-mens-morris',
  'reversi',
  'draughts',
  'co-ganh',
  'oware',
  'breakthrough',
  'fox-and-hounds',
  'alquerque',
  'fanorona',
  'fox-and-geese',
  'bagh-chal',
  'tafl',
  'chess',
  'xiangqi',
  'shatranj',
  'makruk',
  'nim',
  'congkak',
  'snakes-and-ladders',
  'royal-game-of-ur',
  'game-of-the-goose',
];

/**
 * Game chọn luật theo preset của spec, hai người trừ khi spec cho nhiều hơn (`boardMaxPlayers`) (Cờ đam, Đột phá, Cờ vua, Cờ tướng và các game săn vây không có
 * preset), vẽ trên bàn riêng.
 */
export type BoardGameId =
  | 'kalah'
  | 'o-an-quan'
  | 'dots-and-boxes'
  | 'nine-mens-morris'
  | 'reversi'
  | 'draughts'
  | 'co-ganh'
  | 'oware'
  | 'breakthrough'
  | 'fox-and-hounds'
  | 'alquerque'
  | 'fanorona'
  | 'fox-and-geese'
  | 'bagh-chal'
  | 'tafl'
  | 'chess'
  | 'xiangqi'
  | 'shatranj'
  | 'makruk'
  | 'nim'
  | 'congkak'
  | 'snakes-and-ladders'
  | 'royal-game-of-ur'
  | 'game-of-the-goose';
export const BOARD_GAME_IDS: readonly BoardGameId[] = GAME_IDS.filter((g): g is BoardGameId => !['mnk', 'mnk-gravity', 'ludo', 'harvest'].includes(g));
export function isBoardGame(g: GameId): g is BoardGameId {
  return (BOARD_GAME_IDS as readonly GameId[]).includes(g);
}

/** Số người tối đa của game bàn cờ (web có bốn màu ghế); trên 2 thì phần thiết lập cho chọn số người. */
export function boardMaxPlayers(g: BoardGameId): number {
  return Math.min(4, SPECS[g].players.max);
}

/**
 * Tính năng bật theo game. `bots: false` = chỉ chơi người với người trên cùng một máy: giao diện ẩn lựa chọn đối thủ,
 * mọi ghế là người, link `vs=bot` bị bỏ qua. Engine có bot cho mọi spec; trước khi bật cho một game bàn cờ hãy đo thời
 * gian nghĩ (`BOARD_MS_PER_ITERATION` trong `bots.ts`) và cân nhắc thêm hàm đánh giá `games/<id>/bot.json` (ADR 0010).
 */
export const GAME_FEATURES: Record<GameId, { bots: boolean }> = {
  mnk: { bots: true },
  'mnk-gravity': { bots: true },
  ludo: { bots: true },
  harvest: { bots: true },
  kalah: { bots: true },
  'o-an-quan': { bots: true },
  'dots-and-boxes': { bots: true },
  'nine-mens-morris': { bots: true },
  reversi: { bots: true },
  draughts: { bots: true },
  'co-ganh': { bots: true },
  oware: { bots: true },
  breakthrough: { bots: true },
  'fox-and-hounds': { bots: true },
  alquerque: { bots: true },
  fanorona: { bots: true },
  'fox-and-geese': { bots: true },
  'bagh-chal': { bots: true },
  tafl: { bots: true },
  chess: { bots: true },
  xiangqi: { bots: true },
  shatranj: { bots: true },
  makruk: { bots: true },
  nim: { bots: true },
  congkak: { bots: true },
  'snakes-and-ladders': { bots: true },
  'royal-game-of-ur': { bots: true },
  'game-of-the-goose': { bots: true },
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
  kalah: kalahSpec as unknown as SpecMeta,
  'o-an-quan': oAnQuanSpec as unknown as SpecMeta,
  'dots-and-boxes': dotsSpec as unknown as SpecMeta,
  'nine-mens-morris': morrisSpec as unknown as SpecMeta,
  reversi: reversiSpec as unknown as SpecMeta,
  // Cờ đam, Đột phá, Cáo và chó săn, Cờ vua, Cờ tướng không khai báo preset; Đột phá cũng không có tham số.
  draughts: { presets: {}, ...(draughtsSpec as unknown as Omit<SpecMeta, 'presets'>) },
  'co-ganh': coGanhSpec as unknown as SpecMeta,
  oware: owareSpec as unknown as SpecMeta,
  breakthrough: { presets: {}, parameters: [], ...(breakthroughSpec as unknown as Omit<SpecMeta, 'presets' | 'parameters'>) },
  'fox-and-hounds': { presets: {}, ...(foxSpec as unknown as Omit<SpecMeta, 'presets'>) },
  alquerque: { presets: {}, ...(alquerqueSpec as unknown as Omit<SpecMeta, 'presets'>) },
  fanorona: { presets: {}, ...(fanoronaSpec as unknown as Omit<SpecMeta, 'presets'>) },
  'fox-and-geese': { presets: {}, ...(foxAndGeeseSpec as unknown as Omit<SpecMeta, 'presets'>) },
  'bagh-chal': { presets: {}, ...(baghChalSpec as unknown as Omit<SpecMeta, 'presets'>) },
  tafl: { presets: {}, ...(taflSpec as unknown as Omit<SpecMeta, 'presets'>) },
  chess: { presets: {}, ...(chessSpec as unknown as Omit<SpecMeta, 'presets'>) },
  xiangqi: { presets: {}, ...(xiangqiSpec as unknown as Omit<SpecMeta, 'presets'>) },
  shatranj: { presets: {}, ...(shatranjSpec as unknown as Omit<SpecMeta, 'presets'>) },
  makruk: { presets: {}, ...(makrukSpec as unknown as Omit<SpecMeta, 'presets'>) },
  nim: nimSpec as unknown as SpecMeta,
  congkak: congkakSpec as unknown as SpecMeta,
  'snakes-and-ladders': snakesSpec as unknown as SpecMeta,
  'royal-game-of-ur': urSpec as unknown as SpecMeta,
  'game-of-the-goose': gooseSpec as unknown as SpecMeta,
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
    kalah: JSON.stringify(kalahSpec),
    'o-an-quan': JSON.stringify(oAnQuanSpec),
    'dots-and-boxes': JSON.stringify(dotsSpec),
    'nine-mens-morris': JSON.stringify(morrisSpec),
    reversi: JSON.stringify(reversiSpec),
    draughts: JSON.stringify(draughtsSpec),
    'co-ganh': JSON.stringify(coGanhSpec),
    oware: JSON.stringify(owareSpec),
    breakthrough: JSON.stringify(breakthroughSpec),
    'fox-and-hounds': JSON.stringify(foxSpec),
    alquerque: JSON.stringify(alquerqueSpec),
    fanorona: JSON.stringify(fanoronaSpec),
    'fox-and-geese': JSON.stringify(foxAndGeeseSpec),
    'bagh-chal': JSON.stringify(baghChalSpec),
    tafl: JSON.stringify(taflSpec),
    chess: JSON.stringify(chessSpec),
    xiangqi: JSON.stringify(xiangqiSpec),
    shatranj: JSON.stringify(shatranjSpec),
    makruk: JSON.stringify(makrukSpec),
    nim: JSON.stringify(nimSpec),
    congkak: JSON.stringify(congkakSpec),
    'snakes-and-ladders': JSON.stringify(snakesSpec),
    'royal-game-of-ur': JSON.stringify(urSpec),
    'game-of-the-goose': JSON.stringify(gooseSpec),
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
