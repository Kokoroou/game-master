/** Thiết lập ván ở bước "trước ván" và cài đặt trong ván; lưu trong localStorage. Không phụ thuộc React. */
import { clampLevel, DEFAULT_LEVEL, defaultLevel, LEVELS, playerLevel, type SeatKind } from '../../engine/bots';
import type { BotLevel, GameParams } from '../../engine/EngineClient';
import { mnkParamError } from '../../engine/mnk';
import { BOARD_GAME_IDS, boardMaxPlayers, effectiveParams, hasBots, isBoardGame, isGameId, SPECS, type BoardGameId, type GameId } from '../../engine/specs';
import type { Locale } from '../../i18n';
import { play } from '../../i18n/play';
import { parsePlayQuery } from '../../lib/playLink';

export type MnkPreset = '3x3' | '15x15' | 'custom';
export type Speed = 'slow' | 'normal' | 'fast' | 'instant';
export const SPEEDS: readonly Speed[] = ['slow', 'normal', 'fast', 'instant'];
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

export function harvestPresetLabel(preset: string, locale: Locale = 'vi'): string {
  return play[locale].harvestPresetLabel[preset] ?? preset;
}

/** Mô tả preset Mùa vụ: tiếng Việt lấy từ spec, tiếng Anh từ từ điển (thiếu thì về spec). */
export function harvestPresetDesc(preset: string, locale: Locale = 'vi'): string {
  return play[locale].harvestPresetDesc[preset] ?? SPECS.harvest.presets[preset]?.description ?? '';
}

/** Số người chọn được của game bàn cờ: chỉ [2] nếu spec cho đúng hai người. */
export function boardPlayerOptions(gameId: BoardGameId): number[] {
  return Array.from({ length: boardMaxPlayers(gameId) - 1 }, (_, i) => i + 2);
}

/** Tên preset của các game bàn cờ ("Luật chuẩn", "Bỏ quan non"…); thiếu thì dùng khoá preset. */
export function boardPresetLabel(gameId: BoardGameId, preset: string, locale: Locale = 'vi'): string {
  return play[locale].boardPresetLabel[gameId][preset] ?? preset;
}

/** Mô tả preset: tiếng Việt lấy từ spec, tiếng Anh từ từ điển (thiếu thì về spec). */
export function boardPresetDesc(gameId: BoardGameId, preset: string, locale: Locale = 'vi'): string {
  return play[locale].boardPresetDesc[gameId][preset] ?? SPECS[gameId].presets[preset]?.description ?? '';
}

/** Preset của caro thả quân chơi trên web (bàn 6×7, nối 4). */
export const GRAVITY_PRESET = 'connect-4';

/** Game có nhiều người (2–4) và chọn luật theo preset: cá ngựa, Mùa vụ. */
export type PartyGameId = 'ludo' | 'harvest';
export function isPartyGame(g: GameId): g is PartyGameId {
  return g === 'ludo' || g === 'harvest';
}

export interface Settings {
  gameId: GameId;
  mnkPreset: MnkPreset;
  custom: { m: number; n: number; k: number };
  ludoPlayers: number;
  ludoPreset: string;
  harvestPlayers: number;
  harvestPreset: string;
  mnkSeats: SeatKind[];
  gravitySeats: SeatKind[];
  ludoSeats: SeatKind[];
  harvestSeats: SeatKind[];
  /** Preset đang chọn của từng game bàn cờ (`BOARD_GAME_IDS`). */
  boardPresets: Record<BoardGameId, string>;
  /** Số người đang chọn của game bàn cờ cho hơn hai người (`boardMaxPlayers`); thiếu thì 2. */
  boardPlayers: Partial<Record<BoardGameId, number>>;
  /** Ghế đã lưu (đủ số người tối đa) của từng game ở trên; chỉ có tác dụng khi game bật bot (`GAME_FEATURES`). */
  boardSeats: Record<BoardGameId, SeatKind[]>;
  speed: Speed;
  showSettings: boolean;
  /** Biên bản cạnh bàn cờ, mặc định hiện (khoá cũ `showHistory` mặc định ẩn nên không đọc nữa). */
  showMoves: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  gameId: 'mnk',
  mnkPreset: '3x3',
  custom: { m: 10, n: 10, k: 5 },
  ludoPlayers: 4,
  ludoPreset: 'dan-gian',
  harvestPlayers: 2,
  harvestPreset: 'chuan',
  mnkSeats: ['human', DEFAULT_LEVEL],
  gravitySeats: ['human', DEFAULT_LEVEL],
  ludoSeats: ['human', DEFAULT_LEVEL, DEFAULT_LEVEL, DEFAULT_LEVEL],
  harvestSeats: ['human', DEFAULT_LEVEL, DEFAULT_LEVEL, DEFAULT_LEVEL],
  // Cờ đam, Đột phá, Cáo và chó săn, Cờ vua, Cờ tướng không có preset: chuỗi rỗng = luật mặc định của spec.
  boardPresets: { kalah: 'chuan', 'o-an-quan': 'chuan', 'dots-and-boxes': 'chuan', 'nine-mens-morris': 'chuan', reversi: 'chuan', draughts: '', 'co-ganh': 'chuan', oware: 'chuan', breakthrough: '', 'fox-and-hounds': '', alquerque: '', fanorona: '', 'fox-and-geese': '', 'bagh-chal': '', tafl: '', chess: '', xiangqi: '', shatranj: '', makruk: '', nim: 'chuan', congkak: 'chuan', 'snakes-and-ladders': 'chuan', 'royal-game-of-ur': 'chuan', 'game-of-the-goose': 'chuan' },
  boardPlayers: {},
  boardSeats: {
    kalah: ['human', DEFAULT_LEVEL],
    'o-an-quan': ['human', DEFAULT_LEVEL],
    'dots-and-boxes': ['human', DEFAULT_LEVEL],
    'nine-mens-morris': ['human', DEFAULT_LEVEL],
    reversi: ['human', DEFAULT_LEVEL],
    draughts: ['human', DEFAULT_LEVEL],
    'co-ganh': ['human', DEFAULT_LEVEL],
    oware: ['human', DEFAULT_LEVEL],
    breakthrough: ['human', DEFAULT_LEVEL],
    'fox-and-hounds': ['human', DEFAULT_LEVEL],
    alquerque: ['human', DEFAULT_LEVEL],
    fanorona: ['human', DEFAULT_LEVEL],
    'fox-and-geese': ['human', DEFAULT_LEVEL],
    'bagh-chal': ['human', DEFAULT_LEVEL],
    tafl: ['human', DEFAULT_LEVEL],
    chess: ['human', DEFAULT_LEVEL],
    xiangqi: ['human', DEFAULT_LEVEL],
    shatranj: ['human', DEFAULT_LEVEL],
    makruk: ['human', DEFAULT_LEVEL],
    nim: ['human', DEFAULT_LEVEL],
    congkak: ['human', DEFAULT_LEVEL],
    'snakes-and-ladders': ['human', DEFAULT_LEVEL, DEFAULT_LEVEL, DEFAULT_LEVEL],
    'royal-game-of-ur': ['human', DEFAULT_LEVEL],
    'game-of-the-goose': ['human', DEFAULT_LEVEL, DEFAULT_LEVEL, DEFAULT_LEVEL],
  },
  speed: 'normal',
  showSettings: false,
  showMoves: true,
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
      harvestPlayers: r.harvestPlayers === 2 || r.harvestPlayers === 3 || r.harvestPlayers === 4 ? r.harvestPlayers : DEFAULT_SETTINGS.harvestPlayers,
      harvestPreset: r.harvestPreset && r.harvestPreset in SPECS.harvest.presets ? r.harvestPreset : DEFAULT_SETTINGS.harvestPreset,
      mnkSeats: kinds(r.mnkSeats, 2, DEFAULT_SETTINGS.mnkSeats),
      gravitySeats: kinds(r.gravitySeats, 2, DEFAULT_SETTINGS.gravitySeats),
      ludoSeats: kinds(r.ludoSeats, 4, DEFAULT_SETTINGS.ludoSeats),
      harvestSeats: kinds(r.harvestSeats, 4, DEFAULT_SETTINGS.harvestSeats),
      boardPresets: Object.fromEntries(
        BOARD_GAME_IDS.map((g) => {
          const v = (r.boardPresets as Record<string, unknown> | undefined)?.[g];
          return [g, typeof v === 'string' && v in SPECS[g].presets ? v : DEFAULT_SETTINGS.boardPresets[g]];
        }),
      ) as Record<BoardGameId, string>,
      boardSeats: Object.fromEntries(
        BOARD_GAME_IDS.map((g) => [g, kinds((r.boardSeats as Record<string, unknown> | undefined)?.[g], boardMaxPlayers(g), DEFAULT_SETTINGS.boardSeats[g])]),
      ) as Record<BoardGameId, SeatKind[]>,
      boardPlayers: Object.fromEntries(
        BOARD_GAME_IDS.flatMap((g) => {
          const n = (r.boardPlayers as Record<string, unknown> | undefined)?.[g];
          return typeof n === 'number' && boardPlayerOptions(g).includes(n) ? [[g, n]] : [];
        }),
      ),
      speed: SPEEDS.find((s) => s === r.speed) ?? DEFAULT_SETTINGS.speed,
      showSettings: r.showSettings === true,
      showMoves: r.showMoves !== false,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Thiết lập ban đầu khi chưa lưu gì: bot theo mức mặc định của từng game (admin cấu hình ở server). */
export function freshSettings(): Settings {
  const m = defaultLevel('mnk');
  const g = defaultLevel('mnk-gravity');
  const l = defaultLevel('ludo');
  const h = defaultLevel('harvest');
  const boardSeats = Object.fromEntries(BOARD_GAME_IDS.map((b) => [b, quickSeats(boardMaxPlayers(b), 'bot', defaultLevel(b), 0)])) as Record<BoardGameId, SeatKind[]>;
  return { ...DEFAULT_SETTINGS, boardSeats, mnkSeats: ['human', m], gravitySeats: ['human', g], ludoSeats: ['human', l, l, l], harvestSeats: ['human', h, h, h] };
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
  if (isBoardGame(gameId)) return s.boardPresets[gameId] ? { preset: s.boardPresets[gameId] } : {};
  if (gameId === 'ludo') return { preset: s.ludoPreset };
  if (gameId === 'harvest') return { preset: s.harvestPreset };
  if (gameId === 'mnk-gravity') return { preset: GRAVITY_PRESET };
  return s.mnkPreset === 'custom' ? { ...s.custom } : { preset: MNK_PRESETS[s.mnkPreset].preset };
}

export function playersOf(s: Settings, gameId: GameId = s.gameId): number {
  if (gameId === 'ludo') return s.ludoPlayers;
  if (gameId === 'harvest') return s.harvestPlayers;
  return isBoardGame(gameId) ? (s.boardPlayers[gameId] ?? 2) : 2;
}

/** Khoá ghế đã lưu của từng game (game bàn cờ lưu trong `boardSeats`). */
const SEAT_KEY = { mnk: 'mnkSeats', 'mnk-gravity': 'gravitySeats', ludo: 'ludoSeats', harvest: 'harvestSeats' } as const satisfies Record<
  Exclude<GameId, BoardGameId>,
  keyof Settings
>;

/** Ghế đã lưu (chưa cắt theo số người, chưa hạ mức) của game. */
export function savedSeats(s: Settings, gameId: GameId = s.gameId): SeatKind[] {
  return isBoardGame(gameId) ? s.boardSeats[gameId] : s[SEAT_KEY[gameId]];
}

export function paramErrorOf(s: Settings, gameId: GameId = s.gameId, locale: Locale = 'vi'): string | null {
  // Chỉ caro "Tuỳ chọn" có tham số do người chơi nhập; các game khác chọn theo preset của spec.
  return gameId === 'mnk' && s.mnkPreset === 'custom' ? mnkParamError(s.custom, locale) : null;
}

/** Ghế của ván sắp bày: cắt theo số người, hạ mức bot quá chậm với cỡ bàn. */
export function seatsOf(s: Settings, gameId: GameId = s.gameId): SeatKind[] {
  const players = playersOf(s, gameId);
  // Game chưa bật bot: mọi ghế là người (hai người thay lượt trên cùng một máy).
  if (!hasBots(gameId)) return new Array<SeatKind>(players).fill('human');
  const raw = savedSeats(s, gameId).slice(0, players);
  if (paramErrorOf(s, gameId)) return raw.map((k) => (k === 'human' ? k : playerLevel(k)));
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

/** Cập nhật ghế (đủ 4 phần tử cho cá ngựa, Mùa vụ) của game đang chọn. */
export function withSeats(s: Settings, seats: readonly SeatKind[]): Settings {
  if (isBoardGame(s.gameId)) {
    const rest = s.boardSeats[s.gameId].slice(seats.length);
    return { ...s, boardSeats: { ...s.boardSeats, [s.gameId]: [...seats, ...rest] } };
  }
  const key = SEAT_KEY[s.gameId];
  if (!isPartyGame(s.gameId)) return { ...s, [key]: seats.slice(0, 2) };
  const full = s[key].slice();
  seats.forEach((k, i) => (full[i] = k));
  return { ...s, [key]: full };
}

/** Tóm tắt một dòng cho thanh trong ván, ví dụ "3×3" hoặc "Luật gốc (dân gian) · 4 người". */
export function variantLabel(gameId: GameId, params: GameParams, players: number, locale: Locale = 'vi'): string {
  const L = play[locale];
  if (gameId === 'ludo') {
    const name = params.preset ? ludoPresetLabel(String(params.preset), locale) : L.defaultLudoPreset;
    return `${name} · ${L.nPlayers(players)}`;
  }
  if (gameId === 'harvest') {
    const name = params.preset ? harvestPresetLabel(String(params.preset), locale) : harvestPresetLabel(DEFAULT_SETTINGS.harvestPreset, locale);
    return `${name} · ${L.nPlayers(players)}`;
  }
  if (gameId === 'mnk-gravity') {
    const p = effectiveParams('mnk-gravity', params);
    return L.customSize(p['m']!, p['n']!, p['k']!);
  }
  if (isBoardGame(gameId)) {
    const preset = typeof params.preset === 'string' && params.preset ? params.preset : DEFAULT_SETTINGS.boardPresets[gameId];
    return preset ? `${boardPresetLabel(gameId, preset, locale)} · ${L.nPlayers(players)}` : L.nPlayers(players);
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
  const inHarvest = q.rule !== null && q.rule in SPECS.harvest.presets;
  // Không có `game`: suy từ mã luật nếu nó chỉ thuộc một game (preset riêng của caro thả quân không suy ra).
  const owners = (['mnk', 'ludo', 'harvest'] as const).filter((_, i) => [inMnk, inLudo, inHarvest][i]);
  const gameId: GameId | null = isGameId(q.game) ? q.game : owners.length === 1 ? owners[0]! : null;
  if (!gameId) return base;
  let s: Settings = { ...base, gameId };
  if (gameId === 'mnk-gravity') {
    // Web chỉ có một cấu hình (bàn 6×7, nối 4); mã luật và cỡ bàn trong link được bỏ qua.
  } else if (isBoardGame(gameId)) {
    if (q.rule !== null && q.rule in SPECS[gameId].presets) s = { ...s, boardPresets: { ...s.boardPresets, [gameId]: q.rule } };
    else if (q.rule === null) s = { ...s, boardPresets: { ...s.boardPresets, [gameId]: DEFAULT_SETTINGS.boardPresets[gameId] } };
    if (q.players !== null && boardPlayerOptions(gameId).includes(q.players)) s = { ...s, boardPlayers: { ...s.boardPlayers, [gameId]: q.players } };
    // Chưa bật bot: bỏ qua `vs`, `level`, `side` (mọi ghế là người).
    if (!hasBots(gameId)) return s;
  } else if (gameId === 'harvest') {
    if (inHarvest) s = { ...s, harvestPreset: q.rule! };
    else if (q.rule === null) s = { ...s, harvestPreset: DEFAULT_SETTINGS.harvestPreset };
    const { min, max } = SPECS.harvest.players;
    if (q.players !== null && q.players >= Math.max(2, min) && q.players <= Math.min(4, max)) s = { ...s, harvestPlayers: q.players };
  } else if (gameId === 'mnk') {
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
    const raw = savedSeats(s, gameId).slice(0, players);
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
