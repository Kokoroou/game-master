/** Thiết lập ván ở bước "trước ván" và cài đặt trong ván; lưu trong localStorage. Không phụ thuộc React. */
import { clampLevel, DEFAULT_LEVEL, defaultLevel, LEVELS, type SeatKind } from '../../engine/bots';
import type { BotLevel, GameParams } from '../../engine/EngineClient';
import { mnkParamError } from '../../engine/mnk';
import { effectiveParams, isGameId, SPECS, type GameId } from '../../engine/specs';
import type { Locale } from '../../i18n';
import { play } from '../../i18n/play';
import { parsePlayQuery } from '../../lib/playLink';

export type MnkPreset = '3x3' | '15x15' | 'custom';
export type Speed = 'normal' | 'fast' | 'instant';
/** Đối thủ: bot (một mức chung), người với người trên cùng thiết bị (`local`), hoặc tuỳ chỉnh từng ghế. */
export type Opponent = 'bot' | 'local' | 'custom';

export const MNK_PRESETS: Record<Exclude<MnkPreset, 'custom'>, { preset: string; label: string }> = {
  '3x3': { preset: 'tictactoe', label: '3×3' },
  '15x15': { preset: 'gomoku-freestyle', label: '15×15' },
};

/** Tên game hiển thị cho người chơi ("Cờ caro" / "Caro (Gomoku)"). */
export function gameTitle(gameId: GameId, locale: Locale = 'vi'): string {
  return play[locale].gameTitle[gameId];
}

export function ludoPresetLabel(preset: string, locale: Locale = 'vi'): string {
  return play[locale].ludoPresetLabel[preset] ?? preset;
}

/** Mô tả preset cá ngựa: tiếng Việt lấy từ spec, tiếng Anh từ từ điển (thiếu thì về spec). */
export function ludoPresetDesc(preset: string, locale: Locale = 'vi'): string {
  return play[locale].ludoPresetDesc[preset] ?? SPECS.ludo.presets[preset]?.description ?? '';
}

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

export function paramErrorOf(s: Settings, gameId: GameId = s.gameId, locale: Locale = 'vi'): string | null {
  return gameId === 'mnk' && s.mnkPreset === 'custom' ? mnkParamError(s.custom, locale) : null;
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

/** Ghế cho chế độ gọn: bạn ở `humanSeat`, các ghế khác là bot `level` (hoặc mọi ghế là người nếu chơi người với người). */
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

/** Tóm tắt một dòng cho thanh trong ván, ví dụ "3×3" hoặc "Luật gốc (dân gian) · 4 người". */
export function variantLabel(gameId: GameId, params: GameParams, players: number, locale: Locale = 'vi'): string {
  const L = play[locale];
  if (gameId === 'ludo') {
    const name = params.preset ? ludoPresetLabel(String(params.preset), locale) : L.defaultLudoPreset;
    return `${name} · ${L.nPlayers(players)}`;
  }
  const preset = Object.values(MNK_PRESETS).find((p) => p.preset === params.preset);
  if (preset) return preset.label;
  if (params.preset) {
    const p = effectiveParams('mnk', params);
    return L.customSize(p['m']!, p['n']!, p['k']!);
  }
  return L.customSize(Number(params.m), Number(params.n), Number(params.k));
}

/** Khoá `MnkPreset` ứng với preset trong spec (`tictactoe` → `3x3`), hoặc undefined. */
function mnkPresetKey(preset: string): Exclude<MnkPreset, 'custom'> | undefined {
  return (Object.keys(MNK_PRESETS) as Exclude<MnkPreset, 'custom'>[]).find((k) => MNK_PRESETS[k].preset === preset);
}

/**
 * Áp link sâu (hợp đồng ở `lib/playLink.ts`) lên thiết lập đã lưu. Link thắng giá trị đã lưu; giá trị lạ hoặc ngoài
 * khoảng bị bỏ qua. Không có `game` thì suy ra từ `rule` (nếu mã luật chỉ thuộc một game).
 *  - caro: `tictactoe` → 3×3, `gomoku-freestyle` → 15×15, mã khác (vd `caro-19`) → "Tuỳ chọn" với m,n,k của spec;
 *    không có mã luật mà có `size`/`k` → "Tuỳ chọn" (thiếu phần nào lấy mặc định của game; sai luật thì bỏ qua);
 *    có `game` mà không có gì → mặc định của game; mã luật lạ → giữ cỡ bàn đã lưu.
 *  - cá ngựa: mã luật có trong spec; `players` 2..4; không có mã luật → luật gốc.
 *  - đối thủ: `vs=pvp` → mọi ghế là người; `vs=bot` (hoặc có `level`/`side`) → bạn ở ghế `side`, còn lại bot `level`.
 *    Mức bot lưu đúng như yêu cầu; `seatsOf` hạ mức tắt/quá chậm khi hiện và khi bày ván.
 */
export function applyPlayQuery(base: Settings, search: string): Settings {
  const q = parsePlayQuery(search);
  const inMnk = q.rule !== null && q.rule in SPECS.mnk.presets;
  const inLudo = q.rule !== null && q.rule in SPECS.ludo.presets;
  const gameId: GameId | null = isGameId(q.game) ? q.game : inMnk !== inLudo ? (inMnk ? 'mnk' : 'ludo') : null;
  if (!gameId) return base;
  let s: Settings = { ...base, gameId };
  if (gameId === 'mnk') {
    const def = effectiveParams('mnk', {});
    let p: Record<string, number> | null = null;
    if (inMnk) p = effectiveParams('mnk', { preset: q.rule! });
    else if (q.size || q.k) {
      const c = { m: q.size?.m ?? def['m']!, n: q.size?.n ?? def['n']!, k: q.k ?? def['k']! };
      if (!mnkParamError(c)) p = c;
    }
    // Không có mã luật và không có cỡ bàn hợp lệ → mặc định của game; mã luật lạ → giữ cỡ bàn đã lưu.
    if (!p && q.rule === null) p = def;
    if (p) {
      const key = inMnk ? mnkPresetKey(q.rule!) : mnkKeyOf(p);
      s = key ? { ...s, mnkPreset: key } : { ...s, mnkPreset: 'custom', custom: { m: p['m']!, n: p['n']!, k: p['k']! } };
    }
  } else {
    if (inLudo) s = { ...s, ludoPreset: q.rule! };
    else if (q.rule === null) s = { ...s, ludoPreset: DEFAULT_SETTINGS.ludoPreset };
    const { min, max } = SPECS.ludo.players;
    if (q.players !== null && q.players >= Math.max(2, min) && q.players <= Math.min(4, max)) s = { ...s, ludoPlayers: q.players };
  }
  const level = (LEVELS as readonly (string | null)[]).includes(q.level) ? (q.level as BotLevel) : null;
  const players = playersOf(s);
  const side = q.side !== null && q.side < players ? q.side : null;
  if (q.vs === 'pvp') return withSeats(s, quickSeats(players, 'local', defaultLevel(gameId), 0));
  if (q.vs === 'bot' || level || side !== null) {
    // Lấy mức và ghế từ thiết lập đã lưu (chưa hạ mức) cho phần link không nói tới.
    const raw = (gameId === 'ludo' ? s.ludoSeats : s.mnkSeats).slice(0, players);
    const cur = describeSeats(raw, gameId);
    const curLevel = cur.opponent === 'local' ? defaultLevel(gameId) : cur.level;
    s = withSeats(s, quickSeats(players, 'bot', level ?? curLevel, side ?? cur.humanSeat));
  }
  return s;
}

const sameMnk = (a: Record<string, number>, b: Record<string, number>) => a['m'] === b['m'] && a['n'] === b['n'] && a['k'] === b['k'];

/** Khoá preset caro có cùng m,n,k với `p`, hoặc undefined. */
function mnkKeyOf(p: Record<string, number>): Exclude<MnkPreset, 'custom'> | undefined {
  return (Object.keys(MNK_PRESETS) as Exclude<MnkPreset, 'custom'>[]).find((k) => sameMnk(effectiveParams('mnk', { preset: MNK_PRESETS[k].preset }), p));
}
