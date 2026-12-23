import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";

const DAY = 86_400_000;
const { fetchApp } = makeApp();

/** Request của người cầm `token`; request ghi kèm Origin đúng. */
function as(token: string | null, path: string, method = "GET", origin: string | null = ORIGIN) {
  const headers: Record<string, string> = {};
  if (token) headers["Cookie"] = `gm_session=${token}`;
  if (method !== "GET" && origin) headers["Origin"] = origin;
  return fetchApp(path, { method, headers });
}

interface SessionDto {
  id: string;
  createdAt: number;
  expiresAt: number;
  current: boolean;
}

async function sessions(token: string): Promise<SessionDto[]> {
  const res = await as(token, "/api/me/sessions");
  expect(res.status).toBe(200);
  return ((await res.json()) as { sessions: SessionDto[] }).sessions;
}

const count = async (userId: string) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_sessions WHERE user_id = ?").bind(userId).first<{ n: number }>())!.n;

beforeEach(async () => {
  await clearDb();
  await insertUser("u1", "Một");
  await insertUser("u2", "Hai");
  await insertSession("u1", "tok-a", Date.now() + 30 * DAY);
  await insertSession("u1", "tok-b", Date.now() + 20 * DAY);
  await insertSession("u1", "tok-old", Date.now() - DAY);
  await insertSession("u2", "tok-other", Date.now() + 30 * DAY);
});

describe("phiên đăng nhập của tôi", () => {
  it("cần đăng nhập", async () => {
    expect((await as(null, "/api/me/sessions")).status).toBe(401);
    expect((await as(null, "/api/me/sessions", "DELETE")).status).toBe(401);
    expect((await as(null, "/api/me/sessions/x", "DELETE")).status).toBe(401);
  });

  it("chỉ liệt kê phiên còn hạn của mình, đánh dấu phiên đang dùng, không lộ token hay mã băm", async () => {
    const res = await as("tok-a", "/api/me/sessions");
    const text = await res.text();
    const list = (JSON.parse(text) as { sessions: SessionDto[] }).sessions;
    expect(list).toHaveLength(2);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    for (const s of list) expect(Object.keys(s).sort()).toEqual(["createdAt", "current", "expiresAt", "id"]);
    const { results } = await env.DB.prepare("SELECT id FROM game_master_sessions").all<{ id: string }>();
    for (const { id } of results) expect(text).not.toContain(id);
    expect(text).not.toContain("tok-");
    // Mã công khai giữ nguyên giữa các lần đọc.
    expect((await sessions("tok-a")).map((s) => s.id)).toEqual(list.map((s) => s.id));
  });

  it("đăng xuất một phiên khác", async () => {
    const other = (await sessions("tok-a")).find((s) => !s.current)!;
    expect((await as("tok-a", `/api/me/sessions/${other.id}`, "DELETE")).status).toBe(204);
    expect((await as("tok-b", "/api/me/sessions")).status).toBe(401);
    expect(await sessions("tok-a")).toHaveLength(1);
  });

  it("không đăng xuất phiên đang dùng qua đường này", async () => {
    const mine = (await sessions("tok-a")).find((s) => s.current)!;
    const res = await as("tok-a", `/api/me/sessions/${mine.id}`, "DELETE");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "current_session" } });
    expect(await sessions("tok-a")).toHaveLength(2);
  });

  it("không đụng được phiên của người khác", async () => {
    const theirs = (await sessions("tok-other"))[0]!;
    expect((await as("tok-a", `/api/me/sessions/${theirs.id}`, "DELETE")).status).toBe(404);
    expect((await as("tok-a", "/api/me/sessions", "DELETE")).status).toBe(200);
    expect(await count("u2")).toBe(1);
  });

  it("đăng xuất mọi phiên khác, giữ phiên đang dùng", async () => {
    const res = await as("tok-b", "/api/me/sessions", "DELETE");
    expect(await res.json()).toEqual({ signedOut: 2 });
    expect(await count("u1")).toBe(1);
    expect(await sessions("tok-b")).toMatchObject([{ current: true }]);
  });

  it("request ghi thiếu hoặc sai Origin bị chặn", async () => {
    for (const origin of [null, "https://evil.example"]) {
      expect((await as("tok-a", "/api/me/sessions", "DELETE", origin)).status).toBe(403);
      expect((await as("tok-a", "/api/me/export", "POST", origin)).status).toBe(403);
    }
    expect(await count("u1")).toBe(3);
  });
});

describe("tải dữ liệu của tôi", () => {
  const run = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).run();

  async function seed() {
    const now = Date.now();
    for (const [u, mail] of [["u1", "mot@example.com"], ["u2", "hai@example.com"]]) {
      await run(
        "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?, ?, ?, 1, ?)",
        `sub-${u}`, u, mail, now,
      );
      await run("INSERT INTO game_master_api_keys (id, user_id, key_hash, hint, name, created_at) VALUES (?, ?, ?, 'h1nt', ?, ?)", `key-${u}`, u, `hash-${u}`, `khoá ${u}`, now);
      await run("INSERT INTO game_master_api_usage (user_id, day, calls, credits) VALUES (?, 20000, 3, 4)", u);
      await run("INSERT INTO game_master_ratings (user_id, game_id, mu, sigma, games_played, updated_at) VALUES (?, 'mnk', 1500, 0, 1, ?)", u, now);
      await run(
        `INSERT INTO game_master_archived_games (id, user_id, game_id, variant, players, seats, winner, move_count, notation, source, created_at, expires_at)
         VALUES (?, ?, 'mnk', '{"preset":null,"params":{}}', 2, ?, 0, 5, ?, 'play', ?, ?)`,
        `arch-${u}`, u, JSON.stringify([{ userId: u, botLevel: null }, { userId: null, botLevel: 2 }]), `GMN-${u}`, now, now + DAY,
      );
    }
    const insertGame = (id: string, by: string, seats: unknown) =>
      run(
        `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, verified, created_by, created_at, seats)
         VALUES (?, 'mnk', 'h', '1', 2, '[]', '{"winner":null}', 1, ?, ?, ?)`,
        id, by, now, JSON.stringify(seats),
      );
    await insertGame("g-mine", "u1", [{ userId: "u2", botLevel: null }, { userId: "u1", botLevel: null }]);
    await insertGame("g-theirs", "u2", [{ userId: "u2", botLevel: null }, { userId: "u1", botLevel: null }]);
    await insertGame("g-match", "u1", [{ userId: "u1", botLevel: null }, { userId: "u2", botLevel: null }]);
    const insertMatch = async (id: string, by: string, seats: string[], gamePk: string | null) => {
      await run(
        `INSERT INTO game_master_matches (id, game_id, variant, spec_hash, players, seed, invite_code, status, state, moves, move_count, game_pk, created_by, created_at, updated_at)
         VALUES (?, 'mnk', '{}', 'h', 2, '987654321', ?, 'active', '{"seed":987654321}', '[{"action":"place","args":{"cell":1}}]', 1, ?, ?, ?, ?)`,
        id, `INVITE-${id}`, gamePk, by, now, now,
      );
      for (const [seat, u] of seats.entries()) {
        await run("INSERT INTO game_master_match_seats (match_id, seat, user_id, joined_at) VALUES (?, ?, ?, ?)", id, seat, u, now);
      }
    };
    await insertMatch("m-shared", "u2", ["u2", "u1"], null);
    await insertMatch("m-done", "u1", ["u1", "u2"], "g-match");
    await insertMatch("m-theirs", "u2", ["u2"], null);
  }

  it("cần đăng nhập", async () => {
    expect((await as(null, "/api/me/export", "POST")).status).toBe(401);
  });

  it("tải tệp JSON chỉ gồm dữ liệu của mình, không có bí mật hay dữ liệu riêng của người khác", async () => {
    await seed();
    const res = await as("tok-a", "/api/me/export", "POST");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment; filename="game-master-data-\d{4}-\d\d-\d\d\.json"$/);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    const text = await res.text();
    const data = JSON.parse(text) as Record<string, any>;

    expect(data.profile).toMatchObject({ id: "u1", displayName: "Một", handle: null });
    expect(data.linkedProviders).toMatchObject([{ provider: "google", email: "mot@example.com", emailVerified: true }]);
    expect(data.sessions).toHaveLength(2);
    expect(data.ratings).toMatchObject([{ gameId: "mnk", gamesPlayed: 1 }]);
    expect(data.savedGames).toMatchObject([{ id: "arch-u1", notation: "GMN-u1", seats: [{ you: true, botLevel: null }, { you: false, botLevel: 2 }] }]);
    expect(data.recordedGames).toMatchObject([{ id: "g-mine", seats: [{ you: false, botLevel: null }, { you: true, botLevel: null }] }]);
    expect(data.recordedGames).toHaveLength(1);
    expect(data.matches.map((m: { id: string }) => m.id).sort()).toEqual(["m-done", "m-shared"]);
    expect(data.matches.find((m: { id: string }) => m.id === "m-shared")).toMatchObject({ yourSeat: 1, createdByYou: false, moveCount: 1 });
    expect(data.apiKeys).toEqual([{ id: "key-u1", name: "khoá u1", hint: "h1nt", createdAt: expect.any(Number) }]);
    expect(data.apiUsage).toEqual([{ date: "2024-10-04", calls: 3, credits: 4 }]);
    expect(data.truncated).toEqual([]);

    const { results } = await env.DB.prepare("SELECT id FROM game_master_sessions").all<{ id: string }>();
    for (const secret of [
      ...results.map((r) => r.id), "tok-", "hai@example.com", "sub-u2", "Hai", "\"u2\"", "arch-u2", "GMN-u2", "key-u2", "hash-u", "987654321", "INVITE-", "g-theirs",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
