import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { tictactoeRecord } from "./records";

beforeEach(clearDb);

const record = tictactoeRecord({ seed: "18446744073709551615" });

function post(ctx: ReturnType<typeof makeApp>, body: unknown, headers: Record<string, string> = {}) {
  return ctx.fetchApp("/api/games", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function authed() {
  await insertUser("u1");
  await insertSession("u1", "tok", Date.now() + 3600_000);
  return { Cookie: "gm_session=tok" };
}

describe("POST /api/games", () => {
  it("yêu cầu đăng nhập", async () => {
    const res = await post(makeApp(), record);
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unauthorized");
  });

  it("từ chối request khác origin", async () => {
    const ctx = makeApp();
    const cookie = await authed();
    const res = await post(ctx, record, { ...cookie, Origin: "https://evil.example" });
    expect(res.status).toBe(403);
    const none = await ctx.fetchApp("/api/games", {
      method: "POST",
      headers: { ...cookie, "Content-Type": "application/json" },
      body: JSON.stringify(record),
    });
    expect(none.status).toBe(403);
  });

  it("phát lại hợp lệ: lưu verified=1, ranked=0 và đọc lại được", async () => {
    const ctx = makeApp();
    const res = await post(ctx, record, await authed());
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const row = await env.DB.prepare("SELECT ranked, verified, created_by FROM game_master_games WHERE id = ?").bind(id).first();
    expect(row).toEqual({ ranked: 0, verified: 1, created_by: "u1" });
    const got = await ctx.fetchApp(`/api/games/${id}`);
    expect(got.status).toBe(200);
    expect(await got.json()).toMatchObject({
      id,
      gameId: "mnk",
      seed: record.seed,
      moves: record.moves,
      verified: true,
      preset: "tictactoe",
      params: {},
    });
  });

  it.each([
    ["specHash sai", { ...record, specHash: "xyz" }],
    ["seed không phải số", { ...record, seed: "12ab" }],
    ["seed vượt u64", { ...record, seed: "18446744073709551616" }],
    ["players = 5", { ...record, players: 5 }],
    ["players = 0", { ...record, players: 0 }],
    ["quá nhiều nước đi", { ...record, moves: Array.from({ length: 5001 }, () => ({ action: "a", args: {} })) }],
    ["thiếu result", { ...record, result: undefined }],
  ])("từ chối: %s", async (_name, body) => {
    const res = await post(makeApp(), body, await authed());
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_record");
  });

  it("từ chối JSON hỏng", async () => {
    const res = await post(makeApp(), "{not json", await authed());
    expect(res.status).toBe(400);
  });

  it("GET ván không tồn tại trả 404", async () => {
    expect((await makeApp().fetchApp("/api/games/nope")).status).toBe(404);
  });
});

describe("khác", () => {
  it("/api/* không biết trả 404 JSON", async () => {
    const res = await makeApp().fetchApp("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
  });

  it("có header bảo mật", async () => {
    const res = await makeApp().fetchApp("/api/me");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("GET /api/ratings/:gameId rỗng", async () => {
    const res = await makeApp().fetchApp("/api/ratings/mnk");
    expect(await res.json()).toEqual({ gameId: "mnk", total: 0, limit: 50, offset: 0, ratings: [] });
  });
});
