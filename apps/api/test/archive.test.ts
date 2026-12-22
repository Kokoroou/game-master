import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { wasmApplyDiff, wasmFromSpec } from "../src/engine/wasm";
import { ARCHIVE_MAX_ITEMS, ARCHIVE_TTL_MS, purgeExpired } from "../src/routes/archive";
import { CATALOG } from "../src/v1/adapters/wasm/catalog";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { playRandom, randomRecord, tictactoeRecord, type ApiRecord } from "./records";

beforeEach(clearDb);

type Ctx = ReturnType<typeof makeApp>;

async function login(id = "u1", name = "Lan Anh") {
  await insertUser(id, name);
  await insertSession(id, `tok-${id}`, Date.now() + 3600_000);
  return { Cookie: `gm_session=tok-${id}` };
}

function save(ctx: Ctx, body: unknown, cookie: Record<string, string>) {
  return ctx.fetchApp("/api/archive", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...cookie },
    body: JSON.stringify(body),
  });
}

function importText(ctx: Ctx, text: string, cookie: Record<string, string>, query = "") {
  return ctx.fetchApp(`/api/archive/import${query}`, {
    method: "POST",
    headers: { "Content-Type": "text/plain", Origin: ORIGIN, ...cookie },
    body: text,
  });
}

const errorCode = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe("/api/archive", () => {
  it("cần đăng nhập", async () => {
    const res = await makeApp().fetchApp("/api/archive");
    expect(res.status).toBe(401);
  });

  it("lưu ván caro bằng GMN1 gọn, liệt kê, xem lại và tải về", async () => {
    const ctx = makeApp();
    const cookie = await login();
    const record = tictactoeRecord({ seats: [{ userId: "u1", botLevel: null }, { userId: null, botLevel: 2 }] });
    const res = await save(ctx, record, cookie);
    expect(res.status).toBe(201);
    const saved = (await res.json()) as { id: string; notation: string; expiresAt: number; createdAt: number };
    expect(saved.expiresAt - saved.createdAt).toBe(ARCHIVE_TTL_MS);
    // tictactoe: hàng trên của X; hàng 0 là hàng trên cùng = hàng 3 tính từ dưới.
    expect(saved.notation).toMatch(/^GMN1 mnk @tictactoe #[0-9a-f]{8} P2 S1 W0\na3a2b3b2c3\n$/);
    const row = await env.DB.prepare("SELECT notation, winner, move_count, user_id FROM game_master_archived_games").first();
    expect(row).toEqual({ notation: saved.notation, winner: 0, move_count: 5, user_id: "u1" });

    const list = (await (await ctx.fetchApp("/api/archive", { headers: cookie })).json()) as {
      ttlDays: number;
      games: { id: string; gameId: string; favorite: boolean; moveCount: number; variant: { preset: string } }[];
    };
    expect(list.ttlDays).toBe(7);
    expect(list.games).toHaveLength(1);
    expect(list.games[0]).toMatchObject({ id: saved.id, gameId: "mnk", favorite: false, moveCount: 5, variant: { preset: "tictactoe" } });

    const detail = (await (await ctx.fetchApp(`/api/archive/${saved.id}`, { headers: cookie })).json()) as {
      record: ApiRecord;
    };
    expect(detail.record.moves).toEqual(record.moves);
    expect(detail.record.specHash).toBe(record.specHash);
    expect(detail.record.seed).toBe("1");

    const exp = await ctx.fetchApp(`/api/archive/${saved.id}/export`, { headers: cookie });
    expect(exp.status).toBe(200);
    expect(exp.headers.get("Content-Disposition")).toMatch(/attachment; filename="mnk-\d{4}-\d\d-\d\d-[0-9a-f]{8}\.gmn"/);
    const text = await exp.text();
    expect(text.split("\n")[0]).toContain("N0=Lan%20Anh N1=TicTacToe%20GM%20Bot%201.2%20(Medium) D=");
    expect(text.split("\n")[1]).toBe("a3 a2 b3 b2 c3");
  });

  it("cá ngựa 4 người: GMN1 ngắn hơn JSON nhiều lần và nhập lại ra đúng ván", async () => {
    const ctx = makeApp();
    const cookie = await login();
    const record = randomRecord("ludo", { preset: "dan-gian" }, 4, 99n);
    const res = await save(ctx, record, cookie);
    expect(res.status).toBe(201);
    const { notation } = (await res.json()) as { notation: string };
    expect(notation).toContain(" S99~ ");
    expect(notation.length * 20).toBeLessThan(JSON.stringify(record.moves).length);

    const imp = await importText(ctx, notation, cookie);
    expect(imp.status).toBe(201);
    const body = (await imp.json()) as { id: string; record: ApiRecord; variant: { preset: string } };
    expect(body.record.moves).toEqual(record.moves);
    expect(body.record.result).toEqual(record.result);
    expect(body.variant.preset).toBe("dan-gian");
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_archived_games WHERE source = 'import'").first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("nhập chỉ để xem (?save=0) không ghi D1; tệp dễ đọc có chú thích vẫn đọc được", async () => {
    const ctx = makeApp();
    const cookie = await login();
    const rec = tictactoeRecord();
    const text = `GMN1 mnk @tictactoe P2 S1 W0 N0=Tôi\r\na3 a2 ; khai cuộc\r\nb3 b2\r\nc3\r\n`;
    const res = await importText(ctx, text, cookie, "?save=0");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { record: ApiRecord; header: { names: Record<string, string> } };
    expect(body.record.moves).toEqual(rec.moves);
    expect(body.header.names["0"]).toBe("Tôi");
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_archived_games").first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it.each([
    ["không phải GMN1", "hello", "bad_header"],
    ["game lạ", "GMN1 shogi P2\ne4", "unknown_game"],
    ["nước sai", "GMN1 mnk @tictactoe P2\na3a3", "bad_token"],
    ["chưa xong", "GMN1 mnk @tictactoe P2\na3", "not_terminal"],
    ["kết quả sai", "GMN1 mnk @tictactoe P2 W1\na3a2b3b2c3", "result_mismatch"],
    ["mã băm sai", "GMN1 mnk @tictactoe #00000000 P2\na3a2b3b2c3", "spec_hash_mismatch"],
  ])("nhập bị từ chối: %s", async (_n, text, code) => {
    const res = await importText(makeApp(), text, await login());
    expect(res.status).toBe(422);
    expect(await errorCode(res)).toBe(code);
  });

  it("từ chối tệp quá lớn và ván sai luật / khai người khác", async () => {
    const ctx = makeApp();
    const cookie = await login();
    const big = await importText(ctx, `GMN1 mnk P2\n${" ".repeat(70 * 1024)}`, cookie);
    expect(big.status).toBe(413);
    const bad = await save(ctx, tictactoeRecord({ moves: [0, 0].map((cell) => ({ action: "place", args: { cell } })) }), cookie);
    expect(bad.status).toBe(422);
    expect(await errorCode(bad)).toBe("illegal_move");
    const other = await save(ctx, tictactoeRecord({ seats: [{ userId: "u2", botLevel: null }, { userId: null, botLevel: 1 }] }), cookie);
    expect(other.status).toBe(403);
  });

  it("chỉ chủ ván thấy/sửa/xoá được; yêu thích không kéo dài hạn", async () => {
    const ctx = makeApp();
    const mine = await login("u1");
    const theirs = await login("u2");
    const { id } = (await (await save(ctx, tictactoeRecord(), mine)).json()) as { id: string };
    expect((await ctx.fetchApp(`/api/archive/${id}`, { headers: theirs })).status).toBe(404);
    const list2 = (await (await ctx.fetchApp("/api/archive", { headers: theirs })).json()) as { games: unknown[] };
    expect(list2.games).toHaveLength(0);
    const patch = (body: unknown, cookie: Record<string, string>) =>
      ctx.fetchApp(`/api/archive/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Origin: ORIGIN, ...cookie },
        body: JSON.stringify(body),
      });
    expect((await patch({ favorite: true }, theirs)).status).toBe(404);
    expect((await patch({ favorite: "yes" }, mine)).status).toBe(400);
    const before = await env.DB.prepare("SELECT expires_at FROM game_master_archived_games WHERE id = ?").bind(id).first<{ expires_at: number }>();
    const fav = await patch({ favorite: true }, mine);
    expect(fav.status).toBe(200);
    expect(((await fav.json()) as { favorite: boolean }).favorite).toBe(true);
    const after = await env.DB.prepare("SELECT favorite, expires_at FROM game_master_archived_games WHERE id = ?").bind(id).first();
    expect(after).toEqual({ favorite: 1, expires_at: before!.expires_at });
    const del = (cookie: Record<string, string>) =>
      ctx.fetchApp(`/api/archive/${id}`, { method: "DELETE", headers: { Origin: ORIGIN, ...cookie } });
    expect((await del(theirs)).status).toBe(404);
    expect((await del(mine)).status).toBe(204);
    expect((await del(mine)).status).toBe(404);
  });

  it("ván quá hạn không hiện ra; cron xoá ván quá hạn, ván bot cũ và phiên hết hạn", async () => {
    const ctx = makeApp();
    const cookie = await login();
    const { id } = (await (await save(ctx, tictactoeRecord(), cookie)).json()) as { id: string };
    await env.DB.prepare("UPDATE game_master_archived_games SET expires_at = ? WHERE id = ?").bind(Date.now() - 1, id).run();
    expect((await ctx.fetchApp(`/api/archive/${id}`, { headers: cookie })).status).toBe(404);

    // Ván có bot ở bảng games: cũ (bị xoá) và mới (giữ); ván người-người cũ (giữ).
    const old = Date.now() - ARCHIVE_TTL_MS - 1000;
    const insertGame = (gid: string, createdAt: number, seats: unknown) =>
      env.DB.prepare(
        `INSERT INTO game_master_games (id, game_id, spec_hash, seed, players, moves, result, ranked, verified, created_by, created_at, seats)
         VALUES (?, 'mnk', 'h', '1', 2, '[]', '{}', 0, 1, 'u1', ?, ?)`,
      )
        .bind(gid, createdAt, JSON.stringify(seats))
        .run();
    const bot = [{ userId: "u1", botLevel: null }, { userId: null, botLevel: 2 }];
    await insertGame("g-old-bot", old, bot);
    await insertGame("g-new-bot", Date.now(), bot);
    await insertGame("g-old-human", old, [{ userId: "u1", botLevel: null }, { userId: null, botLevel: null }]);
    await insertSession("u1", "expired", Date.now() - 1);

    const n = await purgeExpired(env.DB);
    expect(n).toEqual({ archived: 1, games: 1, sessions: 1, signups: 0, rateLimits: 0 });
    const { results } = await env.DB.prepare("SELECT id FROM game_master_games ORDER BY id").all<{ id: string }>();
    expect(results.map((r) => r.id)).toEqual(["g-new-bot", "g-old-human"]);
    expect((await ctx.fetchApp("/api/archive", { headers: cookie })).status).toBe(200);
  });

  const fill = (favorite: (i: number) => number) => {
    const now = Date.now();
    return env.DB.batch(
      Array.from({ length: ARCHIVE_MAX_ITEMS }, (_, i) =>
        env.DB.prepare(
          `INSERT INTO game_master_archived_games (id, user_id, game_id, variant, players, winner, move_count, notation, favorite, source, created_at, expires_at)
           VALUES (?, 'u1', 'mnk', '{}', 2, 0, 5, 'x', ?, 'play', ?, ?)`,
        ).bind(`a${i}`, favorite(i), now - ARCHIVE_MAX_ITEMS + i, now + ARCHIVE_TTL_MS),
      ),
    );
  };
  const ids = async () =>
    (await env.DB.prepare("SELECT id FROM game_master_archived_games ORDER BY created_at, id").all<{ id: string }>()).results.map((r) => r.id);

  it("đủ trần thì bỏ ván cũ nhất chưa yêu thích", async () => {
    const ctx = makeApp();
    const cookie = await login();
    await fill((i) => (i < 2 ? 1 : 0));
    const res = await save(ctx, tictactoeRecord(), cookie);
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const left = await ids();
    expect(left).toHaveLength(ARCHIVE_MAX_ITEMS);
    expect(left.slice(0, 3)).toEqual(["a0", "a1", "a3"]);
    expect(left.at(-1)).toBe(id);
  });

  it("không bỏ ván yêu thích: mọi ván đều yêu thích thì báo đầy", async () => {
    const ctx = makeApp();
    const cookie = await login();
    await fill(() => 1);
    const res = await save(ctx, tictactoeRecord(), cookie);
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("archive_full");
    expect(await ids()).toHaveLength(ARCHIVE_MAX_ITEMS);
  });

  it("ván dở dang: lưu, chơi tiếp thì cập nhật cùng bản ghi, bản đến muộn không đè", async () => {
    const ctx = makeApp();
    const cookie = await login();
    const id = crypto.randomUUID();
    const full = tictactoeRecord({ seats: [{ userId: "u1", botLevel: null }, { userId: null, botLevel: 1 }] });
    const part = { ...full, id, moves: full.moves.slice(0, 3), result: null };
    const first = await save(ctx, part, cookie);
    expect(first.status).toBe(201);
    expect(((await first.json()) as { notation: string }).notation).toMatch(/ M3\na3a2b3\n$/);

    const detail = async () =>
      (await (await ctx.fetchApp(`/api/archive/${id}`, { headers: cookie })).json()) as Record<string, unknown> & { record: ApiRecord };
    const d = await detail();
    expect(d).toMatchObject({ finished: false, winner: null, moveCount: 3 });
    expect(d.record).toMatchObject({ moves: part.moves, result: null });

    // Tệp tải về của ván dở nhập lại được.
    const text = await (await ctx.fetchApp(`/api/archive/${id}/export`, { headers: cookie })).text();
    const imp = await importText(ctx, text, cookie, "?save=0");
    expect(imp.status).toBe(200);
    expect(((await imp.json()) as { record: ApiRecord }).record.moves).toEqual(part.moves);

    await env.DB.prepare("UPDATE game_master_archived_games SET favorite = 1 WHERE id = ?").bind(id).run();
    expect((await save(ctx, { ...full, id }, cookie)).status).toBe(201);
    expect((await save(ctx, part, cookie)).status).toBe(201);
    expect(await detail()).toMatchObject({ finished: true, winner: 0, moveCount: 5, favorite: true });
    expect(await ids()).toEqual([id]);
  });

  it("không ghi đè được ván của người khác qua id", async () => {
    const ctx = makeApp();
    const id = crypto.randomUUID();
    const full = tictactoeRecord();
    await save(ctx, { ...full, id, moves: full.moves.slice(0, 3), result: null }, await login("u1"));
    expect((await save(ctx, { ...full, id }, await login("u2"))).status).toBe(409);
    const row = await env.DB.prepare("SELECT user_id, move_count FROM game_master_archived_games").all();
    expect(row.results).toEqual([{ user_id: "u1", move_count: 3 }]);
  });

  it("ván dở vẫn được engine kiểm luật và mã băm", async () => {
    const ctx = makeApp();
    const cookie = await login();
    const rec = tictactoeRecord({ result: null as never });
    const move = (cell: number) => ({ action: "place", args: { cell } });
    const bad = await save(ctx, { ...rec, moves: [move(0), move(0)] }, cookie);
    expect([bad.status, await errorCode(bad)]).toEqual([422, "illegal_move"]);
    const hash = await save(ctx, { ...rec, moves: [move(0)], specHash: "b".repeat(64) }, cookie);
    expect([hash.status, await errorCode(hash)]).toEqual([422, "spec_hash_mismatch"]);
    const claim = await save(ctx, tictactoeRecord({ moves: [move(0)] }), cookie);
    expect([claim.status, await errorCode(claim)]).toEqual([422, "not_terminal"]);
  });

  it("ghi mức, phiên bản bot và thời gian nghĩ của từng ghế", async () => {
    const ctx = makeApp();
    const cookie = await login();
    const seats = [{ userId: "u1", botLevel: null, thinkMs: 5200 }, { userId: null, botLevel: 3, botVersion: "2.0" }];
    await save(ctx, { ...tictactoeRecord(), seats }, cookie);
    await save(ctx, tictactoeRecord({ seats: [{ userId: null, botLevel: 1 }, { userId: "u1", botLevel: null }] }), cookie);
    const { games } = (await (await ctx.fetchApp("/api/archive", { headers: cookie })).json()) as { games: { seats: unknown }[] };
    expect(games.map((g) => g.seats)).toEqual(
      expect.arrayContaining([seats, [{ userId: null, botLevel: 1, botVersion: "1.1" }, { userId: "u1", botLevel: null }]]),
    );
  });

  it.each([...CATALOG.keys()])("lưu và mở lại được ván %s", async (gameId) => {
    const ctx = makeApp();
    const cookie = await login();
    const [spec] = CATALOG.get(gameId)!;
    const json = "diff" in spec ? wasmApplyDiff(JSON.stringify(spec.base), JSON.stringify(spec.diff)) : JSON.stringify(spec);
    const { min } = (JSON.parse(json) as { players: { min: number } }).players;
    const record = playRandom(wasmFromSpec(json, "{}"), gameId, {}, min, 5n);
    const res = await save(ctx, record, cookie);
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const detail = (await (await ctx.fetchApp(`/api/archive/${id}`, { headers: cookie })).json()) as { record: ApiRecord };
    expect(detail.record).toMatchObject({ moves: record.moves, result: record.result, specHash: record.specHash });
  });
});
