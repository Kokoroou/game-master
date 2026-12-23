import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { getSpec, loadGame, SpecLoadError, variantJson, type Variant } from "../engine/specs";
import type { WasmGame } from "../engine/wasm";
import { ApiError } from "../errors";
import { applyRatingsForGame } from "../ratings/apply";
import { matchResultStmts } from "../results";
import { requireUser } from "../session";
import type { AppEnv } from "../types";
import { ParamsSchema, PresetSchema } from "./games";

/**
 * Chơi người với người không đồng bộ: mỗi nước là một request, engine (WASM) kiểm từng nước.
 *
 * Bí mật: `seed` của ván quyết định mọi lần gieo xúc xắc (`sampleChance`). Nó chỉ nằm trong D1 và trong State JSON
 * lưu ở máy chủ; mọi phản hồi trả State đã bỏ khoá `seed`. Nước may rủi do máy chủ giải ngay sau nước của người chơi,
 * nên client không bao giờ phải (và không thể) gửi nước `chance`. Khi ván kết thúc, seed được công bố cùng GameRecord
 * để ai cũng phát lại kiểm chứng được.
 *
 * Đồng thời: `move_count` là phiên bản. Client gửi `expectedMoveCount`; UPDATE chỉ thành công nếu phiên bản chưa đổi
 * (`WHERE move_count = ?`), ngược lại trả 409 `version_conflict`.
 */

/** Game mở cho chơi trực tuyến. Các game khác mà engine nhận (`getSpec`) chỉ chơi ngoại tuyến. */
const MATCH_GAME_IDS: ReadonlySet<string> = new Set(["mnk", "ludo"]);
const MAX_MATCH_MOVES = 10_000;
/** Số ván chưa kết thúc tối đa do một người tạo. Giới hạn tần suất chỉ chặn tốc độ, hạn mức này chặn tổng dung lượng D1. */
export const MAX_OPEN_MATCHES = 50;
const MAX_AUTO_STEPS = 64;
const INVITE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // 32 ký tự (Crockford), không có I, L, O, U
const GAME_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const CreateSchema = z.object({
  gameId: z.string().regex(GAME_ID_RE, "gameId không hợp lệ"),
  players: z.number().int().min(2).max(4),
  preset: PresetSchema.optional(),
  params: ParamsSchema.optional(),
});

const JoinSchema = z.object({ inviteCode: z.string().min(1).max(32) });

const MoveSchema = z.object({
  move: z.object({
    action: z.string().min(1).max(64),
    args: z.record(z.string().min(1).max(64), z.number().int()).default({}),
  }),
  expectedMoveCount: z.number().int().min(0),
});

interface Move {
  action: string;
  args: Record<string, number>;
}

interface MatchRow {
  id: string;
  game_id: string;
  variant: string;
  spec_hash: string;
  players: number;
  seed: string;
  invite_code: string;
  status: "waiting" | "active" | "finished";
  state: string;
  moves: string;
  move_count: number;
  move_times: string | null;
  current_seat: number | null;
  result: string | null;
  game_pk: string | null;
  created_by: string;
  created_at: number;
  updated_at: number;
  finished_at: number | null;
}

/** Một phần tử của `matches.move_times`: thời điểm, ghế (null: máy chủ tự đi) và thời gian nghĩ (ms). */
type MoveTime = [at: number, seat: number | null, thinkMs: number];

const autoTimes = (at: number, n: number): MoveTime[] => Array.from({ length: n }, () => [at, null, 0]);

/**
 * Thời điểm các nước sau khi `seat` vừa đi (`added` nước mới, nước đầu là của người, còn lại máy chủ tự đi). Thời gian
 * nghĩ tính từ sự kiện trước đó của trận (`updated_at`: đủ người hoặc nước trước). `null` khi trận đã đi nước trước khi có
 * cột này: thiếu thì không ghi nửa vời.
 */
function timesAfter(row: Pick<MatchRow, "move_times" | "move_count" | "updated_at">, seat: number, now: number, added: number): string | null {
  const before = row.move_times ? (JSON.parse(row.move_times) as MoveTime[]) : [];
  if (before.length !== row.move_count) return null;
  return JSON.stringify([...before, [now, seat, Math.max(0, now - row.updated_at)], ...autoTimes(now, added - 1)]);
}

interface SeatRow {
  seat: number;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
}

function randomSeed(): string {
  const b = crypto.getRandomValues(new Uint8Array(8));
  let x = 0n;
  for (const byte of b) x = (x << 8n) | BigInt(byte);
  return x.toString();
}

function randomInviteCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(b, (byte) => INVITE_ALPHABET[byte & 31]).join("");
}

/** State gửi cho client: bỏ `seed` (khoá cấp cao nhất). Số khác trong State đều nhỏ nên parse không mất chính xác. */
export function publicState(stateJson: string): Record<string, unknown> {
  const obj = JSON.parse(stateJson) as Record<string, unknown>;
  delete obj.seed;
  return obj;
}

interface EngineView {
  current_player: number | null;
  terminal: boolean;
  winner: number | null;
  returns: number[] | null;
}

function view(stateJson: string): EngineView {
  return JSON.parse(stateJson) as EngineView;
}

/**
 * Sau nước của người chơi: máy chủ tự giải mọi nút may rủi bằng seed bí mật và tự đi nước `pass` khi đó là nước
 * hợp lệ duy nhất (bỏ lượt bắt buộc). Dừng khi tới lượt một người có lựa chọn thật, hoặc ván kết thúc.
 */
function advance(game: WasmGame, state: string, moves: Move[]): string {
  for (let i = 0; i < MAX_AUTO_STEPS; i++) {
    if (game.isTerminal(state)) return state;
    const chance = game.sampleChance(state);
    let mv: string | undefined = chance;
    if (mv === undefined) {
      const legal = JSON.parse(game.legalMoves(state)) as Move[];
      if (legal.length === 1 && legal[0]!.action === "pass") mv = JSON.stringify(legal[0]);
    }
    if (mv === undefined) return state;
    state = game.apply(state, mv);
    moves.push(JSON.parse(mv) as Move);
  }
  return state;
}

function parseVariant(raw: string): Variant {
  return JSON.parse(raw) as Variant;
}

function gameFor(row: Pick<MatchRow, "game_id" | "variant">): WasmGame {
  return loadGame(row.game_id, parseVariant(row.variant));
}

async function readBody<T>(c: Context<AppEnv>, schema: z.ZodType<T>): Promise<T> {
  const text = await c.req.text();
  if (text.length > 16 * 1024) throw new ApiError(413, "too_large", "Body quá lớn.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json", "Body không phải JSON hợp lệ.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new ApiError(400, "invalid_request", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  }
  return parsed.data;
}

async function loadMatch(db: D1Database, id: string): Promise<MatchRow> {
  const row = await db.prepare("SELECT * FROM game_master_matches WHERE id = ?").bind(id).first<MatchRow>();
  if (!row) throw new ApiError(404, "not_found", "Không tìm thấy ván.");
  return row;
}

async function loadSeats(db: D1Database, id: string): Promise<SeatRow[]> {
  const { results } = await db
    .prepare(
      `SELECT s.seat, s.user_id, u.display_name, u.avatar_url FROM game_master_match_seats s JOIN game_master_users u ON u.id = s.user_id
       WHERE s.match_id = ? ORDER BY s.seat`,
    )
    .bind(id)
    .all<SeatRow>();
  return results;
}

function matchDto(row: MatchRow, seats: SeatRow[], viewerId: string | null, game: WasmGame | null) {
  const yourSeat = viewerId === null ? null : (seats.find((s) => s.user_id === viewerId)?.seat ?? null);
  const finished = row.status === "finished";
  const variant = parseVariant(row.variant);
  let legalMoves: Move[] | null = null;
  if (row.status === "active" && yourSeat !== null && yourSeat === row.current_seat && game) {
    legalMoves = JSON.parse(game.legalMoves(row.state)) as Move[];
  }
  return {
    id: row.id,
    gameId: row.game_id,
    preset: variant.preset ?? null,
    params: variant.params ?? {},
    specHash: row.spec_hash,
    players: row.players,
    status: row.status,
    // Mã mời chỉ cho người đã ngồi (để gửi cho bạn); người ngoài biết id cũng không tham gia được.
    inviteCode: yourSeat !== null && row.status === "waiting" ? row.invite_code : null,
    seats: Array.from({ length: row.players }, (_, seat) => {
      const s = seats.find((x) => x.seat === seat);
      return { seat, userId: s?.user_id ?? null, displayName: s?.display_name ?? null, avatarUrl: s?.avatar_url ?? null };
    }),
    yourSeat,
    moveCount: row.move_count,
    currentSeat: finished ? null : row.current_seat,
    state: publicState(row.state),
    legalMoves,
    moves: JSON.parse(row.moves) as Move[],
    result: row.result ? (JSON.parse(row.result) as unknown) : null,
    gameRecordId: row.game_pk,
    // Seed chỉ công bố khi ván đã kết thúc.
    seed: finished ? row.seed : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at,
  };
}

async function respondMatch(c: Context<AppEnv>, id: string, status: 200 | 201 = 200, extra: Record<string, unknown> = {}) {
  const row = await loadMatch(c.env.DB, id);
  const seats = await loadSeats(c.env.DB, id);
  const auth = c.get("auth");
  const viewer = auth?.id ?? null;
  const needsGame = row.status === "active" && seats.some((s) => s.user_id === viewer && s.seat === row.current_seat);
  return c.json({ match: matchDto(row, seats, viewer, needsGame ? gameFor(row) : null), ...extra }, status);
}

export const matchRoutes = new Hono<AppEnv>();

matchRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const body = await readBody(c, CreateSchema);
  const spec = MATCH_GAME_IDS.has(body.gameId) ? getSpec(body.gameId) : null;
  if (!spec) throw new ApiError(422, "unknown_game", `Không có game "${body.gameId}".`);
  if (body.players < spec.minPlayers || body.players > spec.maxPlayers) {
    throw new ApiError(422, "bad_players", `Game này cho ${spec.minPlayers}–${spec.maxPlayers} người.`);
  }
  const variant: Variant = { preset: body.preset, params: body.params };
  let game: WasmGame;
  try {
    game = loadGame(body.gameId, variant);
  } catch (e) {
    if (e instanceof SpecLoadError) throw new ApiError(422, "bad_variant", `Biến thể không hợp lệ: ${e.message}`);
    throw e;
  }
  const open = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_matches WHERE created_by = ? AND status <> 'finished'")
    .bind(user.id)
    .first<{ n: number }>();
  if ((open?.n ?? 0) >= MAX_OPEN_MATCHES) {
    throw new ApiError(409, "too_many_matches", `Bạn đang có ${MAX_OPEN_MATCHES} ván chưa kết thúc; hãy chơi xong bớt rồi tạo ván mới.`);
  }
  const seed = randomSeed();
  let state: string;
  try {
    state = game.newGame(BigInt(seed), body.players);
  } catch (e) {
    throw new ApiError(422, "setup_failed", e instanceof Error ? e.message : String(e));
  }
  const moves: Move[] = [];
  state = advance(game, state, moves);
  const v = view(state);
  const id = crypto.randomUUID();
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO game_master_matches (id, game_id, variant, spec_hash, players, seed, invite_code, status, state, moves, move_count,
         current_seat, created_by, created_at, updated_at, move_times)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      body.gameId,
      variantJson(variant),
      game.specHash(),
      body.players,
      seed,
      randomInviteCode(),
      state,
      JSON.stringify(moves),
      moves.length,
      v.current_player,
      user.id,
      now,
      now,
      JSON.stringify(autoTimes(now, moves.length)),
    ),
    c.env.DB.prepare("INSERT INTO game_master_match_seats (match_id, seat, user_id, joined_at) VALUES (?, 0, ?, ?)").bind(id, user.id, now),
  ]);
  return respondMatch(c, id, 201);
});

matchRoutes.get("/", async (c) => {
  const user = requireUser(c);
  if (c.req.query("mine") !== "1") throw new ApiError(400, "invalid_request", "Hiện chỉ hỗ trợ ?mine=1.");
  const { results } = await c.env.DB.prepare(
    `SELECT m.id, m.game_id, m.variant, m.players, m.status, m.move_count, m.current_seat, m.updated_at, s.seat AS your_seat,
       (SELECT COUNT(*) FROM game_master_match_seats x WHERE x.match_id = m.id) AS seated
     FROM game_master_match_seats s JOIN game_master_matches m ON m.id = s.match_id
     WHERE s.user_id = ? ORDER BY m.updated_at DESC LIMIT 50`,
  )
    .bind(user.id)
    .all<{
      id: string;
      game_id: string;
      variant: string;
      players: number;
      status: MatchRow["status"];
      move_count: number;
      current_seat: number | null;
      updated_at: number;
      your_seat: number;
      seated: number;
    }>();
  return c.json({
    matches: results.map((r) => {
      const v = parseVariant(r.variant);
      return {
        id: r.id,
        gameId: r.game_id,
        preset: v.preset ?? null,
        params: v.params ?? {},
        players: r.players,
        seated: r.seated,
        status: r.status,
        moveCount: r.move_count,
        currentSeat: r.status === "finished" ? null : r.current_seat,
        yourSeat: r.your_seat,
        yourTurn: r.status === "active" && r.current_seat === r.your_seat,
        updatedAt: r.updated_at,
      };
    }),
  });
});

matchRoutes.get("/:id", async (c) => respondMatch(c, c.req.param("id")));

matchRoutes.post("/:id/join", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  const { inviteCode } = await readBody(c, JoinSchema);
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await loadMatch(c.env.DB, id);
    const seats = await loadSeats(c.env.DB, id);
    if (seats.some((s) => s.user_id === user.id)) return respondMatch(c, id); // đã ngồi: idempotent
    if (row.status !== "waiting") throw new ApiError(409, "match_full", "Ván đã đủ người.");
    if (inviteCode.toUpperCase() !== row.invite_code) throw new ApiError(403, "bad_invite", "Mã mời không đúng.");
    const taken = new Set(seats.map((s) => s.seat));
    let seat = 0;
    while (taken.has(seat)) seat++;
    if (seat >= row.players) throw new ApiError(409, "match_full", "Ván đã đủ người.");
    const now = Date.now();
    try {
      const [ins] = await c.env.DB.batch([
        // Chỉ chèn khi ván còn chờ; PK (match_id, seat) làm người đến sau cùng ghế thất bại → thử lại.
        c.env.DB.prepare(
          `INSERT INTO game_master_match_seats (match_id, seat, user_id, joined_at)
           SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM game_master_matches WHERE id = ? AND status = 'waiting')`,
        ).bind(id, seat, user.id, now, id),
        c.env.DB.prepare(
          `UPDATE game_master_matches SET updated_at = ?,
             status = CASE WHEN (SELECT COUNT(*) FROM game_master_match_seats WHERE match_id = ?) >= players THEN 'active' ELSE status END
           WHERE id = ? AND status = 'waiting'`,
        ).bind(now, id, id),
      ]);
      if ((ins?.meta.changes ?? 0) === 1) return respondMatch(c, id);
    } catch {
      // Ghế vừa bị người khác lấy (hoặc mình vừa tham gia ở request khác): đọc lại.
    }
  }
  throw new ApiError(409, "join_conflict", "Không tham gia được do xung đột, hãy thử lại.");
});

matchRoutes.post("/:id/moves", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  const body = await readBody(c, MoveSchema);
  const row = await loadMatch(c.env.DB, id);
  const seats = await loadSeats(c.env.DB, id);
  const mySeat = seats.find((s) => s.user_id === user.id)?.seat;
  if (mySeat === undefined) throw new ApiError(403, "not_a_player", "Bạn không ngồi trong ván này.");
  if (row.status !== "active") {
    throw new ApiError(409, "match_not_active", row.status === "waiting" ? "Ván chưa đủ người." : "Ván đã kết thúc.");
  }
  if (body.expectedMoveCount !== row.move_count) {
    throw new ApiError(409, "version_conflict", `Ván đã thay đổi (moveCount hiện tại ${row.move_count}); tải lại rồi đi.`);
  }
  if (row.current_seat !== mySeat) throw new ApiError(403, "not_your_turn", "Chưa tới lượt bạn.");
  // Nước may rủi chỉ do máy chủ giải; state lưu không bao giờ dừng ở nút may rủi, nhưng vẫn chặn tường minh.
  if (body.move.action === "chance") throw new ApiError(422, "illegal_move", "Không được gửi nước may rủi.");

  const game = gameFor(row);
  const moves = JSON.parse(row.moves) as Move[];
  let state: string;
  try {
    state = game.apply(row.state, JSON.stringify(body.move));
  } catch (e) {
    throw new ApiError(422, "illegal_move", `Nước đi không hợp lệ: ${e instanceof Error ? e.message : String(e)}`);
  }
  moves.push(body.move);
  state = advance(game, state, moves);
  if (moves.length > MAX_MATCH_MOVES) throw new ApiError(409, "too_long", "Ván quá dài.");
  const v = view(state);
  const now = Date.now();
  const db = c.env.DB;
  const times = timesAfter(row, mySeat, now, moves.length - row.move_count);

  if (!v.terminal) {
    const res = await db
      .prepare(
        `UPDATE game_master_matches SET state = ?, moves = ?, move_count = ?, current_seat = ?, updated_at = ?, move_times = ?
         WHERE id = ? AND move_count = ? AND status = 'active'`,
      )
      .bind(state, JSON.stringify(moves), moves.length, v.current_player, now, times, id, row.move_count)
      .run();
    if (res.meta.changes !== 1) throw new ApiError(409, "version_conflict", "Ván vừa thay đổi; tải lại rồi đi.");
    return respondMatch(c, id);
  }

  // Kết thúc: trong cùng một giao dịch (batch D1), ghi GameRecord verified = 1 rồi chốt ván; cả hai cùng điều kiện
  // phiên bản (`move_count` chưa đổi, còn `active`), nên chỉ đúng một request ghi được ván.
  const result = { winner: v.winner, returns: v.returns ?? [] };
  const gamePk = crypto.randomUUID();
  const seatsJson = JSON.stringify(
    Array.from({ length: row.players }, (_, i) => ({ userId: seats.find((s) => s.seat === i)?.user_id ?? null, botLevel: null })),
  );
  const variant = parseVariant(row.variant);
  const [, upd] = await db.batch([
    db
      .prepare(
        `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, ranked, verified, created_by, created_at, seats, variant)
         SELECT ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM game_master_matches WHERE id = ? AND move_count = ? AND status = 'active')`,
      )
      .bind(
        gamePk,
        row.game_id,
        row.spec_hash,
        row.seed,
        row.players,
        JSON.stringify(moves),
        JSON.stringify(result),
        row.created_by,
        now,
        seatsJson,
        JSON.stringify({ preset: variant.preset ?? null, params: variant.params ?? {} }),
        id,
        row.move_count,
      ),
    db
      .prepare(
        `UPDATE game_master_matches SET state = ?, moves = ?, move_count = ?, current_seat = NULL, status = 'finished', result = ?,
           game_pk = ?, updated_at = ?, finished_at = ?, move_times = ?
         WHERE id = ? AND move_count = ? AND status = 'active'`,
      )
      .bind(state, JSON.stringify(moves), moves.length, JSON.stringify(result), gamePk, now, now, times, id, row.move_count),
    // Kết quả vào sổ cùng giao dịch: xoá tài khoản hay dọn lịch sử sau đó không làm mất.
    ...matchResultStmts(db, now, "m.id = ?2 AND m.game_pk = ?3", id, gamePk),
  ]);
  if ((upd?.meta.changes ?? 0) !== 1) throw new ApiError(409, "version_conflict", "Ván vừa thay đổi; tải lại rồi đi.");
  // Ván đã chốt; lỗi khi tính hạng không được làm hỏng phản hồi. `games.ranked = 0` cho biết cần tính lại
  // (applyRatingsForGame idempotent nên chạy lại an toàn).
  let ranked = false;
  try {
    const applied = await applyRatingsForGame(db, {
      id: gamePk,
      game_id: row.game_id,
      players: row.players,
      result: JSON.stringify(result),
      verified: 1,
      created_by: row.created_by,
      seats: seatsJson,
    });
    ranked = applied.status === "applied";
  } catch (err) {
    console.error("applyRatingsForGame failed", gamePk, err);
  }
  return respondMatch(c, id, 200, { ranked });
});
