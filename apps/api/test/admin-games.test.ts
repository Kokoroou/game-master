import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { tictactoeRecord } from "./records";

beforeEach(async () => {
  await clearDb();
  await env.DB.prepare("DELETE FROM game_master_admin_audit").run();
});

async function setup() {
  const app = makeApp();
  const admin = { ...env, ADMIN_EMAILS: "boss@example.com" };
  for (const [id, email] of [["a1", "boss@example.com"], ["u1", "an@example.com"], ["u2", "binh@example.com"]] as const) {
    await insertUser(id, id);
    await insertSession(id, `tok-${id}`, Date.now() + 3600_000);
    await env.DB.prepare(
      "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?, ?, ?, 1, 0)",
    )
      .bind(`g-${id}`, id, email)
      .run();
  }
  const call = (path: string, { as = "a1", method = "GET", origin = ORIGIN }: { as?: string | null; method?: string; origin?: string | null } = {}) =>
    app.app.fetch(
      new Request(`${ORIGIN}${path}`, { method, headers: { ...(as && { Cookie: `gm_session=tok-${as}` }), ...(origin && { Origin: origin }) } }),
      admin,
    );
  const save = async (user: string, body: unknown) => {
    const res = await app.fetchApp("/api/archive", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: `gm_session=tok-${user}` },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };
  const record = tictactoeRecord({ seats: [{ userId: "u1", botLevel: null }, { userId: null, botLevel: 2 }] });
  const id = await save("u1", record);
  const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())!.n;
  const games = () => count("SELECT COUNT(*) AS n FROM game_master_archived_games");
  const audits = () => count("SELECT COUNT(*) AS n FROM game_master_admin_audit");
  return { call, save, record, id, games, audits };
}

interface Item {
  id: string;
  finished: boolean;
  seats: unknown;
}

describe("quản trị: lịch sử ván 7 ngày", () => {
  it("chưa đăng nhập 401, không phải admin 403, khác Origin không xoá được", async () => {
    const { call, id, games, audits } = await setup();
    const routes = [
      ["GET", "/api/admin/users/u1/games"],
      ["GET", `/api/admin/users/u1/games/${id}`],
      ["DELETE", `/api/admin/users/u1/games/${id}`],
    ] as const;
    for (const [method, path] of routes) {
      expect((await call(path, { method, as: null })).status, `${method} ${path}`).toBe(401);
      for (const as of ["u1", "u2"]) expect((await call(path, { method, as })).status, `${method} ${path} ${as}`).toBe(403);
    }
    for (const origin of [null, "https://evil.example"]) {
      expect((await call(`/api/admin/users/u1/games/${id}`, { method: "DELETE", origin })).status).toBe(403);
    }
    expect(await games()).toBe(1);
    expect(await audits()).toBe(0);
  });

  it("liệt kê và mở ván, chỉ trả những gì cần để xem lại", async () => {
    const { call, save, record, id } = await setup();
    const open = await save("u1", { ...record, moves: record.moves.slice(0, 2), result: null });
    const list = (await (await call("/api/admin/users/u1/games?pageSize=1")).json()) as { items: Item[]; total: number };
    expect(list.total).toBe(2);
    expect(list.items).toHaveLength(1);

    const res = await call(`/api/admin/users/u1/games/${id}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown> & { record: Record<string, unknown> };
    expect(body).toMatchObject({
      id,
      gameId: "mnk",
      finished: true,
      seats: [
        { player: true, botLevel: null },
        { player: false, botLevel: 2 },
      ],
    });
    expect(Object.keys(body).sort()).toEqual(
      ["createdAt", "expiresAt", "finished", "gameId", "id", "moveCount", "players", "record", "seats", "source", "variant", "winner"].sort(),
    );
    expect(Object.keys(body.record).sort()).toEqual(["moves", "result", "specHash"]);
    expect(body.record["moves"]).toEqual(record.moves);
    expect(JSON.stringify(body)).not.toContain("u1");

    const unfinished = (await (await call(`/api/admin/users/u1/games/${open}`)).json()) as { finished: boolean; record: { result: unknown } };
    expect(unfinished).toMatchObject({ finished: false, record: { result: null } });
  });

  it("không đọc được ván của người khác, ván hết hạn, tham số sai; chuỗi SQL chỉ là dữ liệu", async () => {
    const { call, id, games } = await setup();
    expect((await call(`/api/admin/users/u2/games/${id}`)).status).toBe(404);
    expect((await call(`/api/admin/users/u2/games/${id}`, { method: "DELETE" })).status).toBe(404);
    expect((await call("/api/admin/users/nobody/games")).status).toBe(404);
    for (const bad of ["x' OR '1'='1", "a;b"]) {
      expect((await call(`/api/admin/users/u1/games/${encodeURIComponent(bad)}`, { method: "DELETE" })).status).toBe(404);
      expect((await call(`/api/admin/users/${encodeURIComponent(bad)}/games`)).status).toBe(404);
    }
    expect((await call("/api/admin/users/u1/games?page=0")).status).toBe(400);
    expect((await call("/api/admin/users/u1/games?pageSize=101")).status).toBe(400);
    expect(await games()).toBe(1);
    await env.DB.prepare("UPDATE game_master_archived_games SET expires_at = ?").bind(Date.now() - 1).run();
    expect(((await (await call("/api/admin/users/u1/games")).json()) as { total: number }).total).toBe(0);
    expect((await call(`/api/admin/users/u1/games/${id}`)).status).toBe(404);
  });

  it("xoá ván ghi nhật ký đúng một lần", async () => {
    const { call, id, games, audits } = await setup();
    const res = await call(`/api/admin/users/u1/games/${id}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(await games()).toBe(0);
    expect((await call(`/api/admin/users/u1/games/${id}`, { method: "DELETE" })).status).toBe(404);
    expect(await audits()).toBe(1);
    const row = await env.DB.prepare("SELECT admin_email, action, target_type, target_id, details FROM game_master_admin_audit").first<{ details: string }>();
    expect(row).toMatchObject({ admin_email: "boss@example.com", action: "game.delete", target_type: "user", target_id: "u1" });
    expect(JSON.parse(row!.details)).toMatchObject({ recordId: id, gameId: "mnk", moveCount: expect.any(Number) });
  });
});
