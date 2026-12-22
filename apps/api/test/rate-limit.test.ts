import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src";
import { DEFAULT_RATE_LIMITS, rateLimitGroup } from "../src/rate-limit";
import { purgeExpired } from "../src/routes/archive";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

beforeEach(clearDb);

// Đồng hồ cố định: 15 giây sau đầu một cửa sổ 60 giây.
const START = 1_800_000_000_000 - (1_800_000_000_000 % 60_000);

function setup() {
  const clock = { time: START + 15_000 };
  const rule = { limit: 2, windowSeconds: 60 };
  const app = createApp({ rateLimits: { games: rule, default: rule }, now: () => clock.time });
  const send = async (method: string, path: string, headers: Record<string, string> = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { Origin: ORIGIN, "Content-Type": "application/json", ...headers },
        body: method === "GET" ? undefined : "{}",
      }),
      env,
    );
  return { clock, send };
}

async function login(id: string) {
  await insertUser(id);
  await insertSession(id, `tok-${id}`, Date.now() + 3600_000);
  return { Cookie: `gm_session=tok-${id}` };
}

const countRows = async () =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_rate_limits").first<{ n: number }>())!.n;

describe("giới hạn tần suất ghi", () => {
  it("vượt ngưỡng → 429 rate_limited kèm Retry-After; sang cửa sổ mới thì được lại", async () => {
    const { clock, send } = setup();
    const user = await login("u1");
    for (let i = 0; i < 2; i++) expect((await send("POST", "/api/games", user)).status).toBe(400);
    const res = await send("POST", "/api/games", user);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("45");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: { code: "rate_limited", message: expect.stringContaining("45 giây") } });

    clock.time = START + 60_000;
    expect((await send("POST", "/api/games", user)).status).toBe(400);
  });

  it("người dùng khác nhau và nhóm route khác nhau đếm riêng", async () => {
    const { send } = setup();
    const u1 = await login("u1");
    const u2 = await login("u2");
    for (let i = 0; i < 3; i++) await send("POST", "/api/games", u1);
    expect((await send("POST", "/api/games", u1)).status).toBe(429);
    expect((await send("POST", "/api/games", u2)).status).toBe(400);
    expect((await send("POST", "/api/matches", u1)).status).not.toBe(429);
  });

  it("chưa đăng nhập thì đếm theo CF-Connecting-IP", async () => {
    const { send } = setup();
    const a = { "CF-Connecting-IP": "203.0.113.1" };
    for (let i = 0; i < 2; i++) expect((await send("POST", "/api/games", a)).status).toBe(401);
    expect((await send("POST", "/api/games", a)).status).toBe(429);
    expect((await send("POST", "/api/games", { "CF-Connecting-IP": "203.0.113.2" })).status).toBe(401);
  });

  it("chặn cả PUT, PATCH, DELETE", async () => {
    const { send } = setup();
    const user = await login("u1");
    await send("PATCH", "/api/me", user);
    await send("PUT", "/api/me", user);
    expect((await send("DELETE", "/api/me", user)).status).toBe(429);
  });

  it("GET không bị giới hạn và không tạo bộ đếm", async () => {
    const { send } = setup();
    const user = await login("u1");
    for (let i = 0; i < 5; i++) expect((await send("GET", "/api/me", user)).status).toBe(200);
    expect(await countRows()).toBe(0);
  });

  it("cron dọn xoá bộ đếm của cửa sổ đã qua, giữ cửa sổ hiện tại", async () => {
    const { send } = setup();
    await send("POST", "/api/games");
    expect((await purgeExpired(env.DB, START + 59_999)).rateLimits).toBe(0);
    expect((await purgeExpired(env.DB, START + 60_000)).rateLimits).toBe(1);
    expect(await countRows()).toBe(0);
  });

  it("chia nhóm route; nước đi được phép nhiều hơn ghi ván", () => {
    expect(rateLimitGroup("/api/matches/abc/moves")).toBe("moves");
    expect(rateLimitGroup("/api/matches/abc/join")).toBe("matches");
    expect(rateLimitGroup("/api/games")).toBe("games");
    expect(rateLimitGroup("/api/admin/users/u1/ban")).toBe("default");
    expect(DEFAULT_RATE_LIMITS.moves.limit).toBeGreaterThan(DEFAULT_RATE_LIMITS.games.limit);
  });
});
