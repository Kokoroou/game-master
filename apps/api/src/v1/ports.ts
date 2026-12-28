/**
 * Những gì `core` cần từ bên ngoài (ADR 0013, mục 10). Không import gì của Cloudflare ở đây hay trong `core/`:
 * `adapters/` cài các interface này cho từng nền tảng.
 */
import type { QuotaOverride } from "./core/limits";

export interface Move {
  action: string;
  args?: Record<string, number>;
}

export interface CodedMove {
  code: string;
  move: Move;
}

export interface Variant {
  preset?: string;
  params?: Record<string, number>;
}

export interface GameInfo {
  id: string;
  name: string;
  description: string;
  min_players: number;
  max_players: number;
  supported: boolean;
  unsupported_reason?: "randomness" | "hidden_information";
  params: { name: string; description: string; default: number; min: number; max: number }[];
  presets: { name: string; description: string; params: Record<string, number> }[];
}

/** Phần đọc được của một State. */
export interface StateView {
  cells: number;
  toMove: number | null;
  terminal: boolean;
  winner: number | null;
  returns: number[] | null;
  board: { board: unknown; vars: unknown };
}

/** Một game đã nạp với biến thể. `state` là chuỗi do engine sinh, `core` không tự đọc. */
export interface LoadedGame {
  readonly id: string;
  readonly specHash: string;
  start(players: number): string;
  view(state: string): StateView;
  /** Nước hợp lệ kèm mã; rỗng khi ván đã xong. */
  legalMoves(state: string): CodedMove[];
  /** Nước mà mã chỉ tới (nhận cả dạng dài), `null` nếu không có. */
  moveFromCode(state: string, code: string): Move | null;
  apply(state: string, move: Move): string;
  /** Chạy bot (`guided:100`…) ở `state`: nước nó chọn và thống kê các nước đã xét. Tất định theo (bot, state). */
  search(state: string, bot: string): { best: Move; moves: { move: Move; visits: number; value: number }[] };
  /** Các nước của một GMN1, đã phát lại và kiểm luật. Sai thì ném `V1Error`. */
  decode(transcript: string): Move[];
  /** Dòng đầu của GMN1, không có kết quả và số nước. */
  header(players: number): string;
  /** Movetext GMN1 của các nước từ đầu ván. */
  movetext(players: number, moves: Move[]): string;
}

export interface TranscriptHeader {
  gameId: string;
  variant: Variant;
  players: number;
  /** Phần đầu mã băm spec, nếu có. */
  specHash?: string;
  /** Trường `M<n>`, nếu có. */
  moves: number | null;
}

export interface Engine {
  games(): GameInfo[];
  /**
   * Ném `V1Error`: `unknown_game`, `game_not_supported`, `bad_variant`, `spec_hash_mismatch`. Có `specHash` (cả mã hoặc
   * phần đầu) thì trả đúng bản luật đó, không thì bản hiện hành.
   */
  load(gameId: string, variant: Variant, specHash?: string): LoadedGame;
  /** Ném `V1Error` `bad_players` nếu game không chơi được với số người này; bỏ trống thì trả số người ít nhất. */
  players(gameId: string, requested?: number): number;
  readHeader(transcript: string): TranscriptHeader;
}

/** `[nước, mã, bắt buộc]`. Mã là `null` với các nước lấy từ transcript lúc tạo phiên. */
export type HistoryEntry = [move: Move, code: string | null, forced: 0 | 1];

export type Checkpoint = [ply: number, state: string];

export interface Suggestion extends CodedMove {
  share: number | null;
  score: number | null;
}

export interface SavedSuggestion {
  revision: number;
  ply: number;
  tier: Tier;
  top: number;
  /** Phiên bản bot đã chạy; thiếu hoặc `null` = ngẫu nhiên. */
  bot?: string | null;
  suggestions: Suggestion[];
}

export interface Session {
  id: string;
  userId: string;
  gameId: string;
  variant: Variant;
  specHash: string;
  players: number;
  /** Tăng ở mỗi lần ghi. */
  version: number;
  revision: number;
  terminal: boolean;
  state: string;
  history: HistoryEntry[];
  /** Movetext của `ply` nước đầu, lấy từ transcript lúc tạo phiên. */
  prefix: { ply: number; text: string };
  /** Bản chụp thế cờ ở vài ply cũ, theo thứ tự tăng dần. */
  checkpoints: Checkpoint[];
  suggestion: SavedSuggestion | null;
  createdAt: number;
  expiresAt: number;
}

export interface SessionSummary {
  id: string;
  gameId: string;
  ply: number;
  terminal: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface SessionStore {
  /** `false` nếu tài khoản đã có `max` phiên còn hạn. Đếm và ghi phải nguyên tử. */
  create(session: Session, max: number, now: number): Promise<boolean>;
  /** `null` nếu không có, đã hết hạn hoặc của tài khoản khác. */
  get(id: string, userId: string, now: number): Promise<Session | null>;
  list(userId: string, now: number): Promise<SessionSummary[]>;
  /** Ghi khi phiên trong kho vẫn ở `expectedVersion`; `false` nếu đã có request khác ghi trước. */
  update(session: Session, expectedVersion: number): Promise<boolean>;
  extend(id: string, userId: string, expiresAt: number): Promise<void>;
  delete(id: string, userId: string, now: number): Promise<boolean>;
  purge(now: number): Promise<number>;
}

export interface KeyStore {
  /** Chủ của khoá có mã băm SHA-256 (hex) này, kèm hạn mức riêng nếu admin đã đặt. */
  findOwner(keyHash: string): Promise<{ userId: string; locked: boolean; quota?: QuotaOverride } | null>;
  /** Ghi lần dùng gần nhất của khoá; bỏ qua nếu lần ghi trước còn mới hơn `LAST_USED_STEP_MS`. */
  markUsed(keyHash: string, now: number): Promise<void>;
}

export interface Usage {
  calls: number;
  credits: number;
}

export interface UsageStore {
  /** Đếm một lần gọi, nguyên tử; `null` nếu đã đủ `limit` (khi đó không đếm thêm). */
  countCall(userId: string, day: number, limit: number): Promise<Usage | null>;
  /** Trừ credit, nguyên tử; trả số đã dùng, hoặc `null` nếu vượt `limit`. `amount` âm để hoàn lại. */
  chargeCredits(userId: string, day: number, amount: number, limit: number): Promise<number | null>;
  purge(beforeDay: number): Promise<number>;
}

export const TIERS = ["random", "realtime", "standard", "deep"] as const;
export type Tier = (typeof TIERS)[number];

/** Cách gợi ý đã chọn cho một request. `bot: null` = ngẫu nhiên. */
export interface BotChoice {
  bot: string | null;
  version: string | null;
  cost: number;
}

/** Một phiên bản bot của game, như API công bố. Không kèm điểm mạnh yếu (chỉ quản trị viên được xem). */
export interface BotInfo {
  version: string;
  algorithm: string;
  /** Máy chủ chạy được bản này trên bàn mặc định. */
  available: boolean;
  credits: number;
}

export interface Suggester {
  bots(gameId: string): BotInfo[];
  /** Đúng một phiên bản; `null` nếu game không có hoặc máy chủ không chạy được trên bàn `cells` ô. */
  exact(request: { game: LoadedGame; cells: number; version: string }): Promise<(BotChoice & { tier: Tier }) | null>;
  /** `null` nếu tier chưa mở cho game và bàn `cells` ô này. */
  select(request: { game: LoadedGame; cells: number; tier: Tier }): Promise<BotChoice | null>;
  suggest(request: { choice: BotChoice; game: LoadedGame; state: string; legalMoves: CodedMove[]; top: number }): Promise<Suggestion[]>;
}

export interface Clock {
  now(): number;
}

export interface Random {
  /** Mã ngẫu nhiên an toàn, dạng base64url. */
  token(bytes: number): string;
  /** Số nguyên phân bố đều trong `[0, n)`. */
  below(n: number): number;
}

export interface Ports {
  sessions: SessionStore;
  keys: KeyStore;
  usage: UsageStore;
  engine: Engine;
  suggester: Suggester;
  clock: Clock;
  random: Random;
  /** Đếm lỗi ngoài dự kiến theo mẫu đường dẫn; không được ném. Bỏ trống thì không đếm. */
  reportError?(route: string, error: unknown): Promise<void>;
}
