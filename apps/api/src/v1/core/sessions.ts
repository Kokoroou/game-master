import type { z } from "zod";
import type { BotChoice, Checkpoint, CodedMove, HistoryEntry, LoadedGame, Move, Ports, SavedSuggestion, Session, Suggestion } from "../ports";
import { V1Error } from "./errors";
import {
  checkBatch,
  checkBoard,
  checkTranscript,
  CHECKPOINT_EVERY,
  DAY_MS,
  MAX_BOT_MOVES,
  MAX_SESSIONS,
  SESSION_REFRESH_MS,
  SESSION_TTL_MS,
} from "./limits";
import type { CreateSchema, MoveEntry, MovesSchema, RewindSchema, SuggestSchema } from "./schemas";
import { movetextBody, transcriptOf } from "./transcript";

/** Số lần thử lại khi request khác ghi phiên trước. */
const MAX_ATTEMPTS = 5;

export interface Caller {
  userId: string;
  creditsUsed: number;
  creditLimit: number;
}

type Position = ReturnType<typeof positionOf>;

/** Nơi duy nhất dựng phản hồi thế cờ. */
function positionOf(game: LoadedGame, session: Session, legalMoves: CodedMove[] = game.legalMoves(session.state)) {
  const view = game.view(session.state);
  return {
    session_id: session.id,
    expires_at: new Date(session.expiresAt).toISOString(),
    revision: session.revision,
    ply: session.history.length,
    game: session.gameId,
    players: session.players,
    to_move: view.terminal ? null : view.toMove,
    terminal: view.terminal,
    winner: view.winner,
    returns: view.returns,
    legal_moves: view.terminal ? [] : legalMoves,
    board: view.board,
    transcript: transcriptOf(game, session, view),
  };
}

export function sessionService(ports: Ports) {
  const { engine, sessions, clock } = ports;

  async function load(caller: Caller, id: string): Promise<{ session: Session; game: LoadedGame }> {
    const session = await sessions.get(id, caller.userId, clock.now());
    if (!session) throw notFound();
    return { session, game: engine.load(session.gameId, session.variant, session.specHash) };
  }

  const dueExpiry = (session: Session): number => {
    const next = clock.now() + SESSION_TTL_MS;
    return next - session.expiresAt > SESSION_REFRESH_MS ? next : session.expiresAt;
  };

  /** Gia hạn thưa cho request không đổi thế cờ. */
  async function touch(session: Session): Promise<Session> {
    const expiresAt = dueExpiry(session);
    if (expiresAt === session.expiresAt) return session;
    await sessions.extend(session.id, session.userId, expiresAt);
    return { ...session, expiresAt };
  }

  /** Ghi có điều kiện; `null` nếu request khác đã ghi trước. */
  async function save(session: Session, change: Partial<Session>): Promise<Session | null> {
    const next = { ...session, ...change, version: session.version + 1, expiresAt: dueExpiry(session) };
    return (await sessions.update(next, session.version)) ? next : null;
  }

  /** Chạy lại `attempt` với phiên mới đọc cho tới khi ghi được. */
  async function retry<T>(attempt: () => Promise<T | null>): Promise<T> {
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const done = await attempt();
      if (done !== null) return done;
    }
    throw new Error("session write kept conflicting");
  }

  async function create(caller: Caller, body: z.infer<typeof CreateSchema>): Promise<Position> {
    const start = body.transcript === undefined ? fresh(body.game!, body) : restore(body.transcript);
    const { game, variant, players, state, moves, text } = start;
    const now = clock.now();
    const session: Session = {
      id: ports.random.token(18),
      userId: caller.userId,
      gameId: game.id,
      variant,
      specHash: game.specHash,
      players,
      version: 0,
      revision: 0,
      terminal: game.view(state).terminal,
      state,
      history: moves.map((move): HistoryEntry => [move, null, 0]),
      prefix: { ply: moves.length, text },
      checkpoints: [],
      suggestion: null,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    };
    const position = positionOf(game, session);
    if (!(await sessions.create(session, MAX_SESSIONS, now))) {
      throw new V1Error(409, "too_many_sessions", `Đã đủ ${MAX_SESSIONS} phiên còn hạn. Xoá bớt rồi tạo lại.`);
    }
    return position;
  }

  function fresh(gameId: string, body: z.infer<typeof CreateSchema>) {
    const variant = { preset: body.preset, params: body.params };
    const game = engine.load(gameId, variant);
    const players = engine.players(gameId, body.players);
    const state = game.start(players);
    checkBoard(game.view(state).cells);
    return { game, variant, players, state, moves: [] as Move[], text: "" };
  }

  function restore(transcript: string) {
    const header = engine.readHeader(transcript);
    const game = engine.load(header.gameId, header.variant, header.specHash);
    const players = engine.players(header.gameId, header.players);
    let state = game.start(players);
    const { cells } = game.view(state);
    checkBoard(cells);
    checkTranscript(transcript, header.moves, Math.max(cells, game.legalMoves(state).length));
    const moves = game.decode(transcript);
    for (const move of moves) state = game.apply(state, move);
    return { game, variant: header.variant, players, state, moves, text: movetextBody(transcript) };
  }

  async function read(caller: Caller, id: string): Promise<Position> {
    const { session, game } = await load(caller, id);
    return positionOf(game, await touch(session));
  }

  function legalMoves(caller: Caller, id: string, body: z.infer<typeof MovesSchema>): Promise<Position> {
    return retry(async () => {
      const { session, game } = await load(caller, id);
      const step = advance(game, session, body);
      const saved = step.added.length > 0 ? await save(session, changeOf(game, session, step)) : await touch(session);
      return saved && positionOf(game, saved, step.legal);
    });
  }

  function suggest(caller: Caller, id: string, body: z.infer<typeof SuggestSchema>) {
    const { top } = body;
    return retry(async () => {
      const { session, game } = await load(caller, id);
      const { cells } = game.view(session.state);
      let tier = body.tier ?? "random";
      let choice: BotChoice | null;
      if (body.bot !== undefined) {
        const found = await ports.suggester.exact({ game, cells, version: body.bot });
        if (found === null) throw new V1Error(422, "bot_unavailable", `Bot ${body.bot} không chạy được cho game và bàn này.`);
        ({ tier } = found);
        choice = found;
      } else {
        choice = await ports.suggester.select({ game, cells, tier });
        if (choice === null) throw new V1Error(422, "tier_unavailable", `Tier ${tier} chưa mở cho game và bàn này.`);
      }
      const { cost, version } = choice;
      const step = advance(game, session, body);
      if (choice.bot !== null && step.added.length > MAX_BOT_MOVES) {
        throw new V1Error(413, "too_large", `Gợi ý bằng bot nhận tối đa ${MAX_BOT_MOVES} nước mới; gửi phần còn lại qua legal-moves.`);
      }
      const respond = (saved: Session, suggestions: Suggestion[], charged = 0) => ({
        position: positionOf(game, saved, step.legal),
        tier,
        bot: version,
        suggestions,
        credits_charged: charged,
        credits_remaining: Math.max(0, caller.creditLimit - caller.creditsUsed),
      });

      if (game.view(step.state).terminal) {
        // Chỉ được khi chính các nước trong request này (mới hoặc gửi lại) làm ván kết thúc.
        if (body.moves.length === 0) throw gameOver(session);
        const saved = step.added.length > 0 ? await save(session, changeOf(game, session, step)) : await touch(session);
        return saved && respond(saved, []);
      }

      const ply = session.history.length + step.added.length;
      const old = session.suggestion;
      if (old && old.revision === session.revision && old.ply === ply && old.tier === tier && old.top === top && (old.bot ?? null) === version) {
        return respond(await touch(session), old.suggestions);
      }

      const day = Math.floor(clock.now() / DAY_MS);
      await charge(caller, day, cost);
      let saved: Session | null = null;
      let suggestions: Suggestion[];
      try {
        suggestions = await ports.suggester.suggest({ choice, game, state: step.state, legalMoves: step.legal ?? game.legalMoves(step.state), top });
        const suggestion: SavedSuggestion = { revision: session.revision, ply, tier, top, bot: version, suggestions };
        saved = await save(session, { ...changeOf(game, session, step), suggestion });
      } finally {
        if (!saved) await charge(caller, day, -cost);
      }
      return saved && respond(saved, suggestions, cost);
    });
  }

  async function charge(caller: Caller, day: number, amount: number): Promise<void> {
    if (amount === 0) return;
    const used = await ports.usage.chargeCredits(caller.userId, day, amount, caller.creditLimit);
    if (used === null) throw new V1Error(429, "out_of_credits", "Đã hết credit trong ngày.");
    caller.creditsUsed = used;
  }

  function rewind(caller: Caller, id: string, body: z.infer<typeof RewindSchema>): Promise<Position> {
    return retry(async () => {
      const { session, game } = await load(caller, id);
      checkRevision(session, body.revision);
      const { ply } = body;
      if (ply > session.history.length) throw plyAhead(session);
      const history = session.history.slice(0, ply);
      const checkpoints = session.checkpoints.filter(([at]) => at <= ply);
      const state = stateAt(game, session, ply);
      const { prefix } = session;
      const saved = await save(session, {
        revision: session.revision + 1,
        state,
        terminal: game.view(state).terminal,
        history,
        prefix: ply >= prefix.ply ? prefix : { ply, text: game.movetext(session.players, history.map(([move]) => move)) },
        checkpoints,
        suggestion: null,
      });
      return saved && positionOf(game, saved);
    });
  }

  async function list(caller: Caller) {
    const rows = await sessions.list(caller.userId, clock.now());
    return {
      sessions: rows.map((s) => ({
        session_id: s.id,
        game: s.gameId,
        ply: s.ply,
        terminal: s.terminal,
        created_at: new Date(s.createdAt).toISOString(),
        expires_at: new Date(s.expiresAt).toISOString(),
      })),
    };
  }

  async function remove(caller: Caller, id: string): Promise<void> {
    if (!(await sessions.delete(id, caller.userId, clock.now()))) throw notFound();
  }

  function bots(gameId: string) {
    // Ném `unknown_game` hoặc `game_not_supported`.
    engine.players(gameId);
    return { game: gameId, bots: ports.suggester.bots(gameId) };
  }

  return { bots, create, read, legalMoves, suggest, rewind, list, remove };
}

interface Step {
  state: string;
  added: HistoryEntry[];
  checkpoints: Checkpoint[];
  /** Nước hợp lệ tại `state`, nếu đã phải tính. */
  legal: CodedMove[] | undefined;
}

function changeOf(game: LoadedGame, session: Session, step: Step): Partial<Session> {
  if (step.added.length === 0) return {};
  return {
    state: step.state,
    terminal: game.view(step.state).terminal,
    history: [...session.history, ...step.added],
    checkpoints: [...session.checkpoints, ...step.checkpoints],
    suggestion: null,
  };
}

/** Kiểm `revision`, `ply`, phần gửi lại rồi áp các nước mới (ADR 0013, mục 3 và 8). Không ghi gì. */
function advance(game: LoadedGame, session: Session, body: { revision: number; ply: number; moves: MoveEntry[] }): Step {
  const { history } = session;
  checkRevision(session, body.revision);
  if (body.ply > history.length) throw plyAhead(session);
  const overlap = history.length - body.ply;
  if (body.moves.length < overlap || !matches(game, session, body.ply, body.moves.slice(0, overlap))) {
    throw new V1Error(409, "ply_conflict", "Lịch sử từ ply này khác với máy chủ.", { ply: history.length });
  }

  const fresh = body.moves.slice(overlap);
  let { state } = session;
  if (fresh.length === 0) return { state, added: [], checkpoints: [], legal: undefined };
  let view = game.view(state);
  if (view.terminal) throw gameOver(session);
  let legal = game.legalMoves(state);
  checkBatch(fresh.length, Math.max(view.cells, legal.length));

  const added: HistoryEntry[] = [];
  const checkpoints: Checkpoint[] = [];
  fresh.forEach((entry, i) => {
    const index = overlap + i;
    if (view.terminal) throw gameOver(session, index);
    const { move, code } = resolve(game, state, legal, entry, view.toMove, index);
    added.push([move, code, legal.length === 1 ? 1 : 0]);
    state = game.apply(state, move);
    view = game.view(state);
    legal = view.terminal ? [] : game.legalMoves(state);
    const ply = history.length + added.length;
    if (ply % CHECKPOINT_EVERY === 0) checkpoints.push([ply, state]);
  });
  return { state, added, checkpoints, legal };
}

/** Kiểm theo thứ tự: mã nước, ghế, luật. */
function resolve(game: LoadedGame, state: string, legal: CodedMove[], entry: MoveEntry, toMove: number | null, index: number): CodedMove {
  const wanted = entry.move;
  let hit: CodedMove | undefined;
  if (typeof wanted === "string") {
    hit = legal.find((m) => m.code === wanted) ?? find(legal, game.moveFromCode(state, wanted));
    if (!hit) throw new V1Error(422, "bad_move_code", `Không đọc được mã nước ở thế cờ này.`, { index });
  } else {
    hit = find(legal, wanted);
  }
  if (entry.seat !== undefined && entry.seat !== toMove) {
    throw new V1Error(422, "wrong_seat", `Đang tới lượt ghế ${toMove}, không phải ghế ${entry.seat}.`, { index });
  }
  if (!hit) throw new V1Error(422, "illegal_move", "Nước không hợp lệ.", { index });
  return hit;
}

const find = (legal: CodedMove[], move: Move | null) => (move ? legal.find((m) => sameMove(m.move, move)) : undefined);

function sameMove(a: Move, b: Move): boolean {
  const x = a.args ?? {};
  const y = b.args ?? {};
  const names = Object.keys(x);
  return a.action === b.action && names.length === Object.keys(y).length && names.every((n) => Object.hasOwn(y, n) && x[n] === y[n]);
}

/** Các nước gửi lại có trùng lịch sử từ `ply` không. */
function matches(game: LoadedGame, session: Session, ply: number, moves: MoveEntry[]): boolean {
  // Chỉ dựng lại thế cờ cũ khi phải đọc một mã không so được bằng chuỗi.
  let at = ply;
  let state: string | null = null;
  return moves.every(({ move: wanted }, i) => {
    const [move, code] = session.history[ply + i]!;
    if (typeof wanted !== "string") return sameMove(move, wanted);
    if (wanted === code) return true;
    // Mã đã lưu là dạng ngắn nhất; dạng khác của cùng nước luôn dài hơn.
    if (code !== null && wanted.length <= code.length) return false;
    state ??= stateAt(game, session, ply);
    for (; at < ply + i; at++) state = game.apply(state, session.history[at]![0]);
    const read = game.moveFromCode(state, wanted);
    return read !== null && sameMove(move, read);
  });
}

/** Dựng lại thế cờ ở `ply` từ bản chụp gần nhất trước đó. */
function stateAt(game: LoadedGame, session: Session, ply: number): string {
  const [from, start] = session.checkpoints.filter(([at]) => at <= ply).at(-1) ?? [0, game.start(session.players)];
  return session.history.slice(from, ply).reduce((state, [move]) => game.apply(state, move), start);
}

function checkRevision(session: Session, revision: number): void {
  if (revision !== session.revision) {
    throw new V1Error(409, "stale_revision", "Ván đã được lùi; hãy đọc lại phiên.", { ply: session.history.length });
  }
}

const notFound = () => new V1Error(404, "session_not_found", "Không tìm thấy phiên.");
const plyAhead = (s: Session) => new V1Error(409, "ply_ahead", "Máy chủ còn thiếu nước trước ply này.", { ply: s.history.length });
const gameOver = (s: Session, index?: number) =>
  new V1Error(409, "game_over", "Ván đã kết thúc.", { ply: s.history.length, ...(index === undefined ? {} : { index }) });

