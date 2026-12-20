import { ELO_INITIAL, eloUpdate } from "./elo";
import { WL_MU, WL_SIGMA, wengLinUpdate } from "./weng-lin";

export type Algorithm = "elo" | "weng_lin";

export interface Seat {
  userId: string | null;
  botLevel: number | null;
}

/** Hạng 1..n từ `returns` (lớn hơn = tốt hơn); bằng nhau thì chung hạng (hạng cạnh tranh: 1,1,3). */
export function placesFromReturns(returns: readonly number[]): number[] {
  return returns.map((r) => 1 + returns.filter((o) => o > r).length);
}

export interface RatingState {
  mu: number;
  sigma: number;
  gamesPlayed: number;
}

export function initialRating(algorithm: Algorithm): RatingState {
  return algorithm === "elo"
    ? { mu: ELO_INITIAL, sigma: 0, gamesPlayed: 0 }
    : { mu: WL_MU, sigma: WL_SIGMA, gamesPlayed: 0 };
}

/** Tính trạng thái mới cho từng ghế. Thuần tuý. */
export function computeUpdate(algorithm: Algorithm, before: readonly RatingState[], places: readonly number[]): RatingState[] {
  if (algorithm === "elo") {
    const [a, b] = before;
    if (before.length !== 2 || !a || !b) throw new Error("Elo cần đúng 2 người chơi");
    const pa = places[0]!;
    const pb = places[1]!;
    const scoreA = pa < pb ? 1 : pa > pb ? 0 : 0.5;
    const next = eloUpdate({ rating: a.mu, gamesPlayed: a.gamesPlayed }, { rating: b.mu, gamesPlayed: b.gamesPlayed }, scoreA);
    return [
      { mu: next.a, sigma: 0, gamesPlayed: a.gamesPlayed + 1 },
      { mu: next.b, sigma: 0, gamesPlayed: b.gamesPlayed + 1 },
    ];
  }
  const next = wengLinUpdate(before, places);
  return next.map((p, i) => ({ mu: p.mu, sigma: p.sigma, gamesPlayed: before[i]!.gamesPlayed + 1 }));
}

export function algorithmFor(players: number): Algorithm | null {
  if (players === 2) return "elo";
  if (players >= 3) return "weng_lin";
  return null;
}

export interface RatedGameRow {
  id: string;
  game_id: string;
  players: number;
  result: string;
  verified: number;
  created_by: string;
  seats: string | null;
}

export type ApplyResult =
  | { status: "applied" }
  | {
      status: "skipped";
      reason:
        | "not_verified"
        | "no_seats"
        | "has_non_user_seat"
        | "duplicate_user"
        | "too_few_players"
        | "invalid_result"
        | "unknown_user"
        | "algorithm_mismatch"
        | "already_applied";
    };

function skip(reason: Extract<ApplyResult, { status: "skipped" }>["reason"]): ApplyResult {
  return { status: "skipped", reason };
}

function parseSeats(raw: string | null): Seat[] | null {
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return null;
    return v.map((s) => {
      const o = (s ?? {}) as { userId?: unknown; botLevel?: unknown };
      return {
        userId: typeof o.userId === "string" ? o.userId : null,
        botLevel: typeof o.botLevel === "number" ? o.botLevel : null,
      };
    });
  } catch {
    return null;
  }
}

function parseReturns(raw: string, players: number): number[] | null {
  try {
    const v = JSON.parse(raw) as { returns?: unknown } | null;
    const r = v?.returns;
    if (!Array.isArray(r) || r.length !== players) return null;
    if (!r.every((x) => typeof x === "number" && Number.isFinite(x))) return null;
    return r as number[];
  } catch {
    return null;
  }
}

/** Số lần thử lại khi một ván khác của cùng người chơi cập nhật hạng xen giữa lúc đọc và lúc ghi. */
const MAX_ATTEMPTS = 5;

/**
 * Cập nhật xếp hạng cho một ván đã ghi. Chỉ tính khi `verified = 1` và mọi ghế là người dùng thật (khác nhau).
 * Idempotent: UNIQUE (game_pk, user_id) trên `rating_events` làm batch (một giao dịch) thất bại ở lần gọi thứ hai,
 * nên không có gì thay đổi.
 *
 * Đồng thời: đọc hạng rồi ghi trong một batch có điều kiện phiên bản, dùng `games_played` làm phiên bản (mỗi ván
 * được tính tăng đúng 1). Dòng đã có: `games_before` của sự kiện lấy bằng truy vấn con chỉ khớp khi `games_played`
 * chưa đổi; nếu đổi, giá trị NULL vi phạm NOT NULL và cả batch bị huỷ. Dòng mới: INSERT không ON CONFLICT, nên nếu
 * ván khác vừa tạo dòng đó thì batch cũng bị huỷ. Bị huỷ → đọc lại và tính lại (tối đa MAX_ATTEMPTS lần).
 */
export async function applyRatingsForGame(db: D1Database, row: RatedGameRow, now = Date.now()): Promise<ApplyResult> {
  if (row.verified !== 1) return skip("not_verified");
  const algorithm = algorithmFor(row.players);
  if (!algorithm) return skip("too_few_players");
  const seats = parseSeats(row.seats);
  if (!seats || seats.length !== row.players) return skip("no_seats");
  const userIds: string[] = [];
  for (const s of seats) {
    if (s.userId === null || s.botLevel !== null) return skip("has_non_user_seat");
    userIds.push(s.userId);
  }
  if (new Set(userIds).size !== userIds.length) return skip("duplicate_user");
  const returns = parseReturns(row.result, row.players);
  if (!returns) return skip("invalid_result");

  const marks = userIds.map(() => "?").join(",");
  const { results: users } = await db.prepare(`SELECT id FROM game_master_users WHERE id IN (${marks})`).bind(...userIds).all<{ id: string }>();
  if (users.length !== userIds.length) return skip("unknown_user");
  const places = placesFromReturns(returns);

  for (let attempt = 1; ; attempt++) {
    const existingRows = await db
      .prepare(`SELECT user_id, mu, sigma, games_played, algorithm FROM game_master_ratings WHERE game_id = ? AND user_id IN (${marks})`)
      .bind(row.game_id, ...userIds)
      .all<{ user_id: string; mu: number; sigma: number; games_played: number; algorithm: Algorithm }>();
    const existing = new Map(existingRows.results.map((r) => [r.user_id, r]));
    // Một game_id chỉ nên có một số người chơi cố định; trộn Elo và Weng-Lin trên cùng một dòng là vô nghĩa.
    for (const r of existing.values()) if (r.algorithm !== algorithm) return skip("algorithm_mismatch");

    const before: RatingState[] = userIds.map((u) => {
      const r = existing.get(u);
      return r ? { mu: r.mu, sigma: r.sigma, gamesPlayed: r.games_played } : initialRating(algorithm);
    });
    const after = computeUpdate(algorithm, before, places);

    const stmts: D1PreparedStatement[] = [];
    userIds.forEach((userId, i) => {
      const b = before[i]!;
      const a = after[i]!;
      const had = existing.has(userId);
      const eventSql = `INSERT INTO game_master_rating_events (game_pk, game_id, user_id, algorithm, seat, place, mu_before, sigma_before, mu_after, sigma_after, games_before, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${
             had ? "(SELECT games_played FROM game_master_ratings WHERE user_id = ? AND game_id = ? AND games_played = ?)" : "?"
           }, ?)`;
      const eventBinds: unknown[] = [row.id, row.game_id, userId, algorithm, i, places[i]!, b.mu, b.sigma, a.mu, a.sigma];
      if (had) eventBinds.push(userId, row.game_id, b.gamesPlayed);
      else eventBinds.push(b.gamesPlayed);
      eventBinds.push(now);
      stmts.push(db.prepare(eventSql).bind(...eventBinds));
      stmts.push(
        had
          ? db
              .prepare(
                `UPDATE game_master_ratings SET mu = ?, sigma = ?, games_played = ?, updated_at = ?
                 WHERE user_id = ? AND game_id = ? AND games_played = ?`,
              )
              .bind(a.mu, a.sigma, a.gamesPlayed, now, userId, row.game_id, b.gamesPlayed)
          : db
              .prepare("INSERT INTO game_master_ratings (user_id, game_id, mu, sigma, games_played, updated_at, algorithm) VALUES (?, ?, ?, ?, ?, ?, ?)")
              .bind(userId, row.game_id, a.mu, a.sigma, a.gamesPlayed, now, algorithm),
      );
    });
    stmts.push(db.prepare("UPDATE game_master_games SET ranked = 1 WHERE id = ?").bind(row.id));

    try {
      await db.batch(stmts);
      return { status: "applied" };
    } catch (err) {
      const dup = await db.prepare("SELECT 1 AS x FROM game_master_rating_events WHERE game_pk = ? LIMIT 1").bind(row.id).first();
      if (dup) return skip("already_applied");
      if (attempt >= MAX_ATTEMPTS) throw err;
      // Xung đột phiên bản với một ván khác: đọc lại và tính lại.
    }
  }
}
