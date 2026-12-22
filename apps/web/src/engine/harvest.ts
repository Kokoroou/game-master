/**
 * Hiển thị game Mùa vụ (`games/harvest`) từ State của engine: kho tài nguyên, công trình, điểm của từng người, mặt
 * xúc xắc và số việc đã làm trong lượt. Chỉ đọc biến trạng thái; nước nào hợp lệ, xây/đổi tốn gì, ai thắng đều do
 * engine quyết định. Tác dụng của một nước được tính bằng cách so State trước và sau khi engine áp nước đó.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import type { Snapshot } from './WasmEngine';

/** Tài nguyên trong kho (tên biến per-player của spec). */
export const RESOURCES = ['rice', 'wood', 'fish'] as const;
/** Công trình theo chỉ số `kind` của hành động `build` (0 ruộng, 1 rừng, 2 ao, 3 nhà). */
export const BUILDINGS = ['paddy', 'forest', 'pond', 'house'] as const;
export type HarvestVar = (typeof RESOURCES)[number] | (typeof BUILDINGS)[number] | 'points';

const NAMES: Record<Locale, Record<HarvestVar, string>> = {
  vi: { rice: 'lúa', wood: 'gỗ', fish: 'cá', paddy: 'ruộng', forest: 'rừng', pond: 'ao', house: 'nhà', points: 'điểm' },
  en: { rice: 'rice', wood: 'wood', fish: 'fish', paddy: 'paddy', forest: 'forest', pond: 'pond', house: 'house', points: 'points' },
};

/** Tên hiển thị của một biến ("lúa", "ruộng", "điểm"…). */
export function varName(v: HarvestVar, locale: Locale = 'vi'): string {
  return NAMES[locale][v];
}

/** Thứ tự hiển thị biến khi liệt kê thay đổi: tài nguyên, công trình, điểm. */
const ORDER: readonly HarvestVar[] = [...RESOURCES, ...BUILDINGS, 'points'];

export interface HarvestPlayer {
  rice: number;
  wood: number;
  fish: number;
  paddy: number;
  forest: number;
  pond: number;
  house: number;
  points: number;
}

export interface HarvestView {
  players: HarvestPlayer[];
  /** Mặt xúc xắc gần nhất (0 = chưa tung ván này). */
  roll: number;
  /** Số việc đã làm trong lượt hiện tại. */
  actions: number;
  /** Số lượt đã xong (cả ván). */
  turns: number;
  /** Vòng hiện tại, tính từ 1. */
  round: number;
  /** Pha của lượt: `roll` (chờ tung) hoặc `build` (xây, đổi, kết thúc). */
  phase: string;
}

/** Đọc State thành số liệu hiển thị. */
export function harvestView(snap: Snapshot): HarvestView {
  const pp = snap.vars.per_player;
  const g = snap.vars.global;
  const players = Array.from({ length: snap.players }, (_, i) => {
    const out = {} as HarvestPlayer;
    for (const v of ORDER) out[v] = pp[v]?.[i] ?? 0;
    return out;
  });
  const turns = g['turns'] ?? 0;
  return {
    players,
    roll: g['roll'] ?? 0,
    actions: g['actions'] ?? 0,
    turns,
    round: Math.floor(turns / Math.max(1, snap.players)) + 1,
    phase: snap.phase,
  };
}

export type Delta = { v: HarvestVar; d: number };

/** Thay đổi biến của ghế `seat` giữa hai State (theo thứ tự hiển thị, bỏ biến không đổi). */
export function deltaOf(before: Snapshot, after: Snapshot, seat: number): Delta[] {
  const a = harvestView(before).players[seat];
  const b = harvestView(after).players[seat];
  if (!a || !b) return [];
  return ORDER.flatMap((v) => (b[v] !== a[v] ? [{ v, d: b[v] - a[v] }] : []));
}

/** "+1 ruộng, +1 điểm" / "−1 gỗ, −1 cá" (dấu trừ là ký tự U+2212 để đọc rõ). */
export function deltaText(ds: readonly Delta[], locale: Locale = 'vi'): string {
  return ds
    .map(({ v, d }) => {
      const n = Math.abs(d);
      const name = locale === 'en' && v === 'points' && n === 1 ? 'point' : varName(v, locale);
      return `${d > 0 ? '+' : '\u2212'}${n} ${name}`;
    })
    .join(', ');
}

/** Tách thay đổi thành phần mất (chi phí) và phần được. */
export function splitDelta(ds: readonly Delta[]): { cost: Delta[]; gain: Delta[] } {
  return { cost: ds.filter((x) => x.d < 0), gain: ds.filter((x) => x.d > 0) };
}

/** Tên ngắn của một nước người chơi chọn được ("Xây ruộng", "Đổi 3 lúa lấy 1 cá", "Kết thúc lượt"…). */
export function moveLabel(move: Move, locale: Locale = 'vi', ds: readonly Delta[] = []): string {
  const en = locale === 'en';
  switch (move.action) {
    case 'roll':
      return en ? 'Roll the die' : 'Tung xúc xắc';
    case 'build': {
      const b = BUILDINGS[Number(move.args['kind'])];
      const name = b ? varName(b, locale) : String(move.args['kind']);
      return en ? `Build a ${name}` : `Xây ${name}`;
    }
    case 'trade': {
      const give = RESOURCES[Number(move.args['give'])];
      const get = RESOURCES[Number(move.args['get'])];
      const paid = give ? -(ds.find((x) => x.v === give)?.d ?? 0) : 0;
      const gName = give ? varName(give, locale) : '?';
      const tName = get ? varName(get, locale) : '?';
      if (paid > 0) return en ? `Trade ${paid} ${gName} for 1 ${tName}` : `Đổi ${paid} ${gName} lấy 1 ${tName}`;
      return en ? `Trade ${gName} for ${tName}` : `Đổi ${gName} lấy ${tName}`;
    }
    case 'end':
      return en ? 'End turn' : 'Kết thúc lượt';
    default:
      return move.action;
  }
}

/**
 * Câu mô tả một nước (không chủ ngữ) cho lịch sử và thông báo, ví dụ "tung được 3 (+2 gỗ)", "xây ruộng (−1 gỗ,
 * −1 cá, +1 ruộng, +1 điểm)". `roll` trả chuỗi rỗng (kết quả nằm ở nước `chance` ngay sau).
 */
export function describeHarvestMove(before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const seat = before.current_player ?? 0;
  const ds = deltaOf(before, after, seat);
  const tail = ds.length ? ` (${deltaText(ds, locale)})` : '';
  switch (move.action) {
    case 'roll':
      return '';
    case 'chance': {
      const face = after.vars.global['roll'] ?? Number(move.args['outcome']) + 1;
      return (en ? `rolled ${face}` : `tung được ${face}`) + tail;
    }
    case 'build':
    case 'trade':
      return moveLabel(move, locale, ds).replace(/^./, (c) => c.toLowerCase()) + tail;
    case 'end':
      return en ? 'ended the turn' : 'kết thúc lượt';
    default:
      return move.action;
  }
}
