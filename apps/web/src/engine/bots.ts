/**
 * Mức bot và giới hạn theo cỡ bàn. Bot chạy trong trình duyệt của người chơi (Web Worker), nên mức quá chậm
 * với một cỡ bàn bị tắt thay vì để người chơi chờ quá lâu mỗi nước (`THINK_BUDGET_MS`).
 */
import { INTL_TAG, type Locale } from '../i18n';
import { botsOf, defaultVersion, iterationsOf, searchCost } from './botRegistry';
import type { BotLevel, GameParams } from './EngineClient';
import { effectiveParams, isBoardGame, type BoardGameId, type GameId } from './specs';

export type SeatKind = 'human' | BotLevel;

export const LEVELS: readonly BotLevel[] = ['random', 'easy', 'medium', 'hard'];
/** Mức người chơi được chọn. `random` chỉ còn để đọc dữ liệu cũ (cài đặt, link, ván đã lưu, cấu hình quản trị) và cho test. */
export const PLAYER_LEVELS: readonly BotLevel[] = LEVELS.filter((l) => l !== 'random');

/** Mức tương ứng trong lựa chọn của người chơi: `random` thành `easy`. */
export function playerLevel(level: BotLevel): BotLevel {
  return level === 'random' ? 'easy' : level;
}
export const LEVEL_LABEL: Record<BotLevel, string> = { random: 'Ngẫu nhiên', easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' };
export const LEVEL_LABEL_EN: Record<BotLevel, string> = { random: 'Random', easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/** Tên mức bot theo ngôn ngữ ("Trung bình" / "Medium"). */
export function levelLabel(level: BotLevel, locale: Locale = 'vi'): string {
  return (locale === 'en' ? LEVEL_LABEL_EN : LEVEL_LABEL)[level];
}
/** Số vòng tìm kiếm mỗi nước của bot họ MCTS ở mỗi mức (khớp `gm_bot::Level::iterations`). */
export const LEVEL_ITERATIONS: Record<BotLevel, number> = { random: 0, easy: 100, medium: 1000, hard: 5000 };
/** Mã số mức bot gửi lên API (`seats[].botLevel`). */
export const LEVEL_NUMBER: Record<BotLevel, number> = { random: 0, easy: 1, medium: 2, hard: 3 };
export const DEFAULT_LEVEL: BotLevel = 'medium';

/**
 * Cấu hình bot do admin đặt ở server (`GET /api/config/bots`): mức nào bật, phiên bản bot mỗi mức, mức mặc định.
 * Chưa tải xong hoặc API lỗi thì dùng mặc định (mọi mức bật, bot mang tag của mức trong `games/bots.json`).
 */
export type PlayerLevel = 'easy' | 'medium' | 'hard';
export interface GameBotConfig {
  defaultLevel: BotLevel;
  levels: Record<PlayerLevel, { enabled: boolean; version: string }>;
}
export type BotConfig = Partial<Record<string, GameBotConfig>>;

let serverConfig: BotConfig | null = null;
let loading: Promise<BotConfig | null> | null = null;

function isGameBotConfig(v: unknown, gameId: string): v is GameBotConfig {
  if (!v || typeof v !== 'object') return false;
  const g = v as Partial<GameBotConfig>;
  if (!LEVELS.includes(g.defaultLevel as BotLevel) || !g.levels || typeof g.levels !== 'object') return false;
  return PLAYER_LEVELS.every((l) => {
    const x = (g.levels as Record<string, unknown>)[l] as { enabled?: unknown; version?: unknown } | undefined;
    return !!x && typeof x.enabled === 'boolean' && botsOf(gameId).some((b) => b.version === x.version);
  });
}

/** Đặt cấu hình (đã kiểm hình dạng; game sai hình dạng bị bỏ). `null` = về mặc định. Dùng cho test và `loadBotConfig`. */
export function setBotConfig(raw: unknown): void {
  if (!raw || typeof raw !== 'object') {
    serverConfig = null;
    return;
  }
  const out: BotConfig = {};
  for (const [gameId, g] of Object.entries((raw as { games?: Record<string, unknown> }).games ?? {})) {
    if (isGameBotConfig(g, gameId)) out[gameId] = g;
  }
  serverConfig = out;
}

/** Tải cấu hình một lần; mọi lỗi (mạng, 404, JSON sai) giữ mặc định. */
export function loadBotConfig(fetchImpl: typeof fetch = fetch): Promise<BotConfig | null> {
  loading ??= fetchImpl('/api/config/bots', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then(async (res) => {
      if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
      setBotConfig(((await res.json()) as { config?: unknown }).config);
      return serverConfig;
    })
    .catch(() => null);
  return loading;
}

// Tải sớm trong trình duyệt để lựa chọn mức bot đã đúng khi người chơi bắt đầu ván.
if (typeof window !== 'undefined') void loadBotConfig();

function gameConfig(gameId: string): GameBotConfig | undefined {
  return serverConfig?.[gameId];
}

/** Admin có bật mức này cho game không (mặc định: bật). */
export function levelEnabled(level: BotLevel, gameId: string): boolean {
  return level === 'random' || (gameConfig(gameId)?.levels[level].enabled ?? true);
}

/** Phiên bản bot đang dùng cho mức này. */
export function levelVersion(level: BotLevel, gameId: string): string {
  return (level === 'random' ? undefined : gameConfig(gameId)?.levels[level].version) ?? defaultVersion(gameId, level);
}

/** Chuỗi bot của phiên bản đang dùng, ví dụ `guided:1000`. */
function levelBot(level: BotLevel, gameId: string): string {
  const version = levelVersion(level, gameId);
  return botsOf(gameId).find((b) => b.version === version)?.bot ?? 'random';
}

/** Số mô phỏng mỗi nước của mức này. */
export function levelIterations(level: BotLevel, gameId: string): number {
  return iterationsOf(levelBot(level, gameId));
}

/** Mức mặc định theo game (cấu hình server, nếu không có thì `DEFAULT_LEVEL`). */
export function defaultLevel(gameId: string): BotLevel {
  return gameConfig(gameId)?.defaultLevel ?? DEFAULT_LEVEL;
}

/**
 * Chuỗi bot gửi cho engine WASM: tên mức nếu đang dùng phiên bản mặc định của mức (engine tự chọn đúng bot đó), ngược lại
 * chuỗi bot của phiên bản.
 */
export function botSpec(level: BotLevel, gameId: string): string {
  const bot = levelBot(level, gameId);
  return level !== 'random' && bot !== 'random' && levelVersion(level, gameId) === defaultVersion(gameId, level) ? level : bot;
}

/**
 * Mức bot bị tắt khi thời gian đi nước ước lượng vượt ngưỡng này, coi như thời gian người chơi nghĩ một nước. So với p90
 * (90% số nước không lâu hơn) ở các game bàn cờ có số đo, ước lượng trên máy tầm trung.
 */
export const THINK_BUDGET_MS = 10_000;

/**
 * Thời gian một mô phỏng MCTS (ms), đo trong Node với gói wasm (opt-level 3), xem `crates/gm-wasm/README.md`:
 * caro tỉ lệ với số ô (15×15 Trung bình ≈ 0,6 s/nước; caro thả quân dùng cùng công thức), cá ngựa theo số người
 * (4 người Trung bình ≈ 0,85 s/nước có lựa chọn), Mùa vụ theo số người và số vòng tối đa (ván mô phỏng dài).
 */
export function msPerIteration(gameId: GameId, params: GameParams, players: number): number {
  if (gameId === 'mnk' || gameId === 'mnk-gravity') {
    const p = effectiveParams(gameId, params);
    return p['m']! * p['n']! * 0.0027;
  }
  if (isBoardGame(gameId)) return boardMsPerIteration(gameId, params);
  if (gameId === 'harvest') {
    const p = effectiveParams('harvest', params);
    return HARVEST_MS_PER_ROUND_PLAYER * players * p['max_rounds']!;
  }
  const pieces = effectiveParams('ludo', params)['pieces']!;
  return 0.28 * (players - 1) * (pieces / 4);
}

/**
 * Các game bàn cờ: ms mỗi vòng tìm kiếm của bot có hàm đánh giá, theo preset (`''` = game hoặc preset không ghi riêng).
 * Đo bằng gói wasm trong Node 22: hai ván mỗi preset, hỏi `guided:300` ở một phần tư số vị trí có từ hai nước trở lên,
 * lấy mức mà 90% vị trí không vượt quá (làm tròn lên).
 */
export const BOARD_MS_PER_ITERATION: Record<BoardGameId, Record<string, number>> = {
  kalah: { '': 0.045 },
  'o-an-quan': { '': 0.045 },
  'dots-and-boxes': { '': 0.18, '2x2': 0.055, '5x5': 0.97 },
  'nine-mens-morris': { '': 0.4 },
  reversi: { '': 1.4, '6x6': 0.5, '10x10': 3.1 },
  draughts: { '': 0.26 },
  'co-ganh': { '': 0.78 },
  oware: { '': 0.051 },
  breakthrough: { '': 0.59 },
  'fox-and-hounds': { '': 0.16 },
  // Năm game này đo trên máy khác, nhân 1,7 (tỉ lệ đo lại Cờ đam trên máy đó) để cùng thước với các dòng trên.
  alquerque: { '': 0.27 },
  fanorona: { '': 0.72 },
  'fox-and-geese': { '': 0.09 },
  'bagh-chal': { '': 0.23 },
  tafl: { '': 2.3 },
  // Bốn game này đo ở `guided:5000`: cây lớn thì mỗi vòng chậm hơn (Cờ vua 1,5 ms ở 300 vòng, 2,0 ms ở 5.000 vòng).
  chess: { '': 2.1 },
  xiangqi: { '': 1.3 },
  shatranj: { '': 0.8 },
  makruk: { '': 1.0 },
  nim: { '': 0.03 },
  congkak: { '': 0.1 },
  // Mỗi lượt chỉ có một nước nên bot không tìm kiếm.
  'snakes-and-ladders': { '': 0.001 },
  'royal-game-of-ur': { '': 0.05 },
  'game-of-the-goose': { '': 0.001 },
};

function boardMsPerIteration(gameId: BoardGameId, params: GameParams): number {
  const table = BOARD_MS_PER_ITERATION[gameId];
  return table[String(params.preset ?? '')] ?? table['']!;
}

/** Mùa vụ: ms mỗi mô phỏng chia cho (số người × số vòng tối đa), đo bằng gói wasm trong Node. */
export const HARVEST_MS_PER_ROUND_PLAYER = 0.0015;

export function estimateMs(level: BotLevel, gameId: GameId, params: GameParams, players: number): number {
  return searchCost(levelBot(level, gameId)) * msPerIteration(gameId, params, players);
}

/** Mức được chọn: admin bật và không quá chậm với thiết lập này. */
export function levelAllowed(level: BotLevel, gameId: GameId, params: GameParams, players: number): boolean {
  return levelEnabled(level, gameId) && estimateMs(level, gameId, params, players) <= THINK_BUDGET_MS;
}

/**
 * Mức người chơi cao nhất được phép, không vượt `level`; nếu không có thì mức thấp nhất được phép, cuối cùng là 'easy'.
 * Không bao giờ trả về 'random' (xem `playerLevel`).
 */
export function clampLevel(level: BotLevel, gameId: GameId, params: GameParams, players: number): BotLevel {
  for (let i = PLAYER_LEVELS.indexOf(playerLevel(level)); i >= 0; i--) {
    if (levelAllowed(PLAYER_LEVELS[i]!, gameId, params, players)) return PLAYER_LEVELS[i]!;
  }
  return PLAYER_LEVELS.find((l) => levelAllowed(l, gameId, params, players)) ?? 'easy';
}

export function seatKindLabel(kind: SeatKind, locale: Locale = 'vi'): string {
  if (kind === 'human') return locale === 'en' ? 'Human' : 'Người';
  return locale === 'en' ? `${LEVEL_LABEL_EN[kind]} bot` : `Bot ${LEVEL_LABEL[kind]}`;
}

/**
 * "< 0,1 ms" / "3,2 ms" / "1.448 ms", cho bảng quản trị. Số đo lấy từ biểu đồ có ô rộng gấp √2 nên chỉ đúng xấp xỉ;
 * dưới cạnh của ô đầu (0,1 ms) thì không biết rõ hơn.
 */
export function formatMs(ms: number, locale: Locale = 'vi'): string {
  const tag = INTL_TAG[locale];
  if (ms < 0.1) return `< ${(0.1).toLocaleString(tag)} ms`;
  return `${ms.toLocaleString(tag, { maximumFractionDigits: ms < 10 ? 1 : 0 })} ms`;
}

/** "khoảng 0,7 giây" / "dưới 0,1 giây" (en: "about 0.7 seconds" / "under 0.1 seconds"). */
export function formatSeconds(ms: number, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  if (ms < 100) return en ? `under ${(0.1).toLocaleString(INTL_TAG.en)} seconds` : 'dưới 0,1 giây';
  const n = (ms / 1000).toLocaleString(INTL_TAG[locale], { maximumFractionDigits: 1 });
  return en ? `about ${n} seconds` : `khoảng ${n} giây`;
}
