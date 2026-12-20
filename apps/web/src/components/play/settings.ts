/** Thiết lập ván ở bước "trước ván" và cài đặt trong ván; lưu trong localStorage. Không phụ thuộc React. */
import { clampLevel, DEFAULT_LEVEL, defaultLevel, LEVELS, type SeatKind } from '../../engine/bots';
import type { BotLevel, GameParams } from '../../engine/EngineClient';
import { mnkParamError } from '../../engine/mnk';
import { isGameId, SPECS, type GameId } from '../../engine/specs';

export type MnkPreset = '3x3' | '15x15' | 'custom';
export type Speed = 'normal' | 'fast' | 'instant';
/** Đối thủ: bot (một mức chung), người cùng máy, hoặc tuỳ chỉnh từng ghế. */
export type Opponent = 'bot' | 'local' | 'custom';

export const MNK_PRESETS: Record<Exclude<MnkPreset, 'custom'>, { preset: string; label: string }> = {
  '3x3': { preset: 'tictactoe', label: '3×3' },
  '15x15': { preset: 'gomoku-freestyle', label: '15×15' },
};
export const LUDO_PRESET_LABEL: Record<string, string> = {
  'dan-gian': 'Luật gốc (dân gian)',
  've-dich-tu-do': 'Về đích tự do',
  'ra-quan-1-6': 'Ra quân bằng 1 hoặc 6',
  'nhay-qua-o-an-toan': 'Nhảy qua đầu, có ô an toàn',
  'nhanh-2-ngua': 'Ván nhanh: 2 ngựa',
};
export const GAME_TITLE: Record<GameId, string> = { mnk: 'Cờ caro', ludo: 'Cờ cá ngựa' };
export const SPEED_LABEL: Record<Speed, string> = { normal: 'Thường', fast: 'Nhanh', instant: 'Tức thì' };

export interface Settings {
  gameId: GameId;
  mnkPreset: MnkPreset;
  custom: { m: number; n: number; k: number };
  ludoPlayers: number;
  ludoPreset: string;
  mnkSeats: SeatKind[];
  ludoSeats: SeatKind[];
  speed: Speed;
  showSettings: boolean;
  showHistory: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  gameId: 'mnk',
  mnkPreset: '3x3',
  custom: { m: 10, n: 10, k: 5 },
  ludoPlayers: 4,
  ludoPreset: 'dan-gian',
  mnkSeats: ['human', DEFAULT_LEVEL],
  ludoSeats: ['human', DEFAULT_LEVEL, DEFAULT_LEVEL, DEFAULT_LEVEL],
  speed: 'normal',
  showSettings: false,
  showHistory: false,
};

export const STORAGE_KEY = 'gm.play.v2';
const LEGACY_KEY = 'gm.play.v1';

const isSeatKind = (k: unknown): k is SeatKind => k === 'human' || (LEVELS as readonly unknown[]).includes(k);

/** Đọc thiết lập đã lưu, bỏ qua giá trị hỏng; nhận cả khoá cũ `gm.play.v1`. */
export function parseSettings(raw: string | null, legacy: string | null = null): Settings {
  try {
    const r = JSON.parse(raw ?? legacy ?? 'null') as Partial<Settings> | null;
    if (!r || typeof r !== 'object') return DEFAULT_SETTINGS;
    const kinds = (a: unknown, n: number, d: SeatKind[]) => (Array.isArray(a) && a.length === n && a.every(isSeatKind) ? (a as SeatKind[]) : d);
    const custom = r.custom && ['m', 'n', 'k'].every((k) => Number.isInteger((r.custom as Record<string, unknown>)[k])) ? r.custom : DEFAULT_SETTINGS.custom;
    return {
      gameId: isGameId(r.gameId ?? null) ? r.gameId! : DEFAULT_SETTINGS.gameId,
      mnkPreset: r.mnkPreset === '3x3' || r.mnkPreset === '15x15' || r.mnkPreset === 'custom' ? r.mnkPreset : DEFAULT_SETTINGS.mnkPreset,
      custom,
      ludoPlayers: r.ludoPlayers === 2 || r.ludoPlayers === 3 || r.ludoPlayers === 4 ? r.ludoPlayers : DEFAULT_SETTINGS.ludoPlayers,
      ludoPreset: r.ludoPreset && r.ludoPreset in SPECS.ludo.presets ? r.ludoPreset : DEFAULT_SETTINGS.ludoPreset,
      mnkSeats: kinds(r.mnkSeats, 2, DEFAULT_SETTINGS.mnkSeats),
      ludoSeats: kinds(r.ludoSeats, 4, DEFAULT_SETTINGS.ludoSeats),
      speed: r.speed === 'normal' || r.speed === 'fast' || r.speed === 'instant' ? r.speed : DEFAULT_SETTINGS.speed,
      showSettings: r.showSettings === true,
      showHistory: r.showHistory === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Thiết lập ban đầu khi chưa lưu gì: bot theo mức mặc định của từng game (admin cấu hình ở server). */
export function freshSettings(): Settings {
  const m = defaultLevel('mnk');
  const l = defaultLevel('ludo');
  return { ...DEFAULT_SETTINGS, mnkSeats: ['human', m], ludoSeats: ['human', l, l, l] };
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const legacy = localStorage.getItem(LEGACY_KEY);
    return raw === null && legacy === null ? freshSettings() : parseSettings(raw, legacy);
  } catch {
    return freshSettings();
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* chế độ riêng tư: bỏ qua */
  }
}

export function setupParams(s: Settings, gameId: GameId = s.gameId): GameParams {
  if (gameId === 'ludo') return { preset: s.ludoPreset };
  return s.mnkPreset === 'custom' ? { ...s.custom } : { preset: MNK_PRESETS[s.mnkPreset].preset };
}

export function playersOf(s: Settings, gameId: GameId = s.gameId): number {
  return gameId === 'ludo' ? s.ludoPlayers : 2;
}

export function paramErrorOf(s: Settings, gameId: GameId = s.gameId): string | null {
  return gameId === 'mnk' && s.mnkPreset === 'custom' ? mnkParamError(s.custom) : null;
}

/** Ghế của ván sắp bày: cắt theo số người, hạ mức bot quá chậm với cỡ bàn. */
export function seatsOf(s: Settings, gameId: GameId = s.gameId): SeatKind[] {
  const players = playersOf(s, gameId);
  const raw = (gameId === 'ludo' ? s.ludoSeats : s.mnkSeats).slice(0, players);
  if (paramErrorOf(s, gameId)) return raw;
  const params = setupParams(s, gameId);
  return raw.map((k) => (k === 'human' ? k : clampLevel(k, gameId, params, players)));
}

/** Nhận dạng cấu hình ghế để hiện ở dạng gọn: một người + bot cùng mức, toàn người, hay tuỳ chỉnh. */
export function describeSeats(seats: readonly SeatKind[], gameId: GameId = 'mnk'): { opponent: Opponent; level: BotLevel; humanSeat: number } {
  const fallback = defaultLevel(gameId);
  const humans = seats.flatMap((k, i) => (k === 'human' ? [i] : []));
  const bots = seats.filter((k): k is BotLevel => k !== 'human');
  if (humans.length === seats.length) return { opponent: 'local', level: fallback, humanSeat: 0 };
  if (humans.length === 1 && bots.every((b) => b === bots[0])) return { opponent: 'bot', level: bots[0]!, humanSeat: humans[0]! };
  return { opponent: 'custom', level: bots[0] ?? fallback, humanSeat: humans[0] ?? 0 };
}

/** Ghế cho chế độ gọn: bạn ở `humanSeat`, các ghế khác là bot `level` (hoặc người nếu chơi cùng máy). */
export function quickSeats(n: number, opponent: Exclude<Opponent, 'custom'>, level: BotLevel, humanSeat: number): SeatKind[] {
  return Array.from({ length: n }, (_, i) => (opponent === 'local' || i === humanSeat ? 'human' : level));
}

/** Cập nhật ghế (đủ 4 phần tử cho cá ngựa) của game đang chọn. */
export function withSeats(s: Settings, seats: readonly SeatKind[]): Settings {
  if (s.gameId === 'mnk') return { ...s, mnkSeats: seats.slice(0, 2) };
  const full = s.ludoSeats.slice();
  seats.forEach((k, i) => (full[i] = k));
  return { ...s, ludoSeats: full };
}

/** Tóm tắt một dòng cho thanh trong ván, ví dụ "3×3 · Bot Vừa" hoặc "Luật gốc · 4 người". */
export function variantLabel(gameId: GameId, params: GameParams, players: number): string {
  if (gameId === 'ludo') return `${LUDO_PRESET_LABEL[String(params.preset)] ?? String(params.preset ?? 'Luật gốc')} · ${players} người`;
  const preset = Object.values(MNK_PRESETS).find((p) => p.preset === params.preset);
  if (preset) return preset.label;
  return `${String(params.m)}×${String(params.n)}, nối ${String(params.k)}`;
}
