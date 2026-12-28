/**
 * Bộ test hợp đồng của API v1. Chạy hai lần: trong Node với kho trong bộ nhớ (`contract.node.test.ts`, bảo đảm `core`
 * không phụ thuộc Cloudflare) và trong workerd với D1 (`contract.workers.test.ts`). Mọi phản hồi được đối chiếu với
 * openapi.yaml.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { sha256Hex } from "../../src/crypto";
import { createV1App } from "../../src/v1/core/app";
import { DAILY_CALLS, DAILY_CREDITS, DAY_MS, HOUR_MS, maxBatchMoves, maxTranscriptMoves } from "../../src/v1/core/limits";
import { botSuggester } from "../../src/v1/core/suggester";
import { webRandom } from "../../src/v1/core/web";
import type { Ports, Suggester } from "../../src/v1/ports";
import { expectContract, requestSchemaErrors } from "./openapi";

export interface Harness {
  ports: Ports;
  addKey(userId: string, keyHash: string): Promise<void>;
  lock(userId: string): Promise<void>;
  setUsage(userId: string, day: number, calls: number, credits: number): Promise<void>;
}

type Moves = { move: unknown; seat?: number }[];

export function contractSuite(name: string, makeHarness: (clock: { now(): number }) => Promise<Harness>) {
  // 12 giờ UTC.
  const START = 20_000 * DAY_MS + 12 * HOUR_MS;
  const keyOf = (user: string) => `gmk_${user.padEnd(43, "x")}`;
  let time: number;
  let h: Harness;
  let app: ReturnType<typeof createV1App>;

  beforeEach(async () => {
    time = START;
    h = await makeHarness({ now: () => time });
    app = createV1App(h.ports);
    for (const user of ["alice", "bob"]) await h.addKey(user, await sha256Hex(keyOf(user)));
  });

  async function raw(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const url = `/api/v1/${path}`;
    const res = await app.fetch(
      new Request(`https://api.test${url}`, {
        method,
        headers: { Authorization: `Bearer ${keyOf("alice")}`, ...headers },
        ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
      }),
    );
    const { status } = res;
    const resHeaders = res.headers;
    return { status, headers: resHeaders, body: await expectContract(method, url, res) };
  }

  const as = (user: string) => ({ Authorization: `Bearer ${keyOf(user)}` });
  async function ok(method: string, path: string, body?: unknown) {
    const res = await raw(method, path, body);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body;
  }
  async function fails(status: number, code: string, method: string, path: string, body?: unknown, headers = {}) {
    const res = await raw(method, path, body, headers);
    expect([res.status, res.body?.error?.code], JSON.stringify(res.body)).toEqual([status, code]);
    return res.body.error;
  }
  const create = (body: unknown = { game: "mnk", preset: "tictactoe" }) => ok("POST", "sessions", body);
  const list = (moves: unknown[]): Moves => moves.map((move) => ({ move }));
  const play = (id: string, ply: number, moves: unknown[], revision = 0) =>
    ok("POST", `sessions/${id}/legal-moves`, { revision, ply, moves: list(moves) });

  // Ghế 0 thắng hàng dưới cùng: a1 b1 c1.
  const WIN = ["a1", "a2", "b1", "b2", "c1"];

  describe(`API v1: ${name}`, () => {
    describe("khoá và hạn mức", () => {
      it("thiếu, sai dạng hay không có khoá đều trả cùng mã", async () => {
        for (const Authorization of ["", "Bearer x", `Basic ${keyOf("alice")}`, `Bearer ${keyOf("mallory")}`]) {
          await fails(401, "invalid_api_key", "GET", "games", undefined, { Authorization });
        }
        await fails(401, "invalid_api_key", "GET", "sessions", undefined, { Authorization: "", Cookie: "gm_session=tok" });
      });

      it("tài khoản bị khoá", async () => {
        await h.lock("bob");
        await fails(403, "account_locked", "GET", "games", undefined, as("bob"));
      });

      it("đếm theo ngày UTC, chung cho mọi khoá của tài khoản", async () => {
        const second = `gmk_${"y".repeat(43)}`;
        await h.addKey("alice", await sha256Hex(second));
        await h.setUsage("alice", 20_000, DAILY_CALLS - 2, 0);
        const first = await raw("GET", "sessions");
        expect(first.headers.get("RateLimit-Remaining")).toBe("1");
        expect(first.headers.get("RateLimit-Reset")).toBe(String(12 * 3600));
        await raw("GET", "sessions", undefined, { Authorization: `Bearer ${second}` });
        await fails(429, "rate_limited", "GET", "sessions");
        await fails(429, "rate_limited", "POST", "sessions", { game: "mnk" });
        expect((await raw("GET", "sessions", undefined, as("bob"))).status).toBe(200);
        time += 12 * HOUR_MS;
        expect((await raw("GET", "sessions")).headers.get("RateLimit-Remaining")).toBe(String(DAILY_CALLS - 1));
      });
    });

    describe("danh mục", () => {
      it("đánh dấu game có ngẫu nhiên", async () => {
        const { games } = await ok("GET", "games");
        const by = Object.fromEntries(games.map((g: { id: string }) => [g.id, g]));
        expect(by.mnk).toMatchObject({ supported: true, min_players: 2, params: expect.arrayContaining([expect.objectContaining({ name: "k" })]) });
        expect(by.mnk.unsupported_reason).toBeUndefined();
        for (const id of ["ludo", "harvest"]) {
          expect(by[id]).toMatchObject({ supported: false, unsupported_reason: "randomness" });
          await fails(422, "game_not_supported", "POST", "sessions", { game: id });
        }
        expect(by["mnk-gravity"].presets.map((p: { name: string }) => p.name)).toContain("connect-4");
      });

      it("mọi game được hỗ trợ: chơi ngẫu nhiên rồi khôi phục bằng transcript", async () => {
        const { games } = await ok("GET", "games");
        for (const { id } of games.filter((g: { supported: boolean }) => g.supported)) {
          let pos = await create({ game: id });
          for (let i = 0; i < 12 && !pos.terminal; i++) {
            const { suggestions } = await ok("POST", `sessions/${pos.session_id}/suggest`, { ply: pos.ply, moves: [] });
            expect(pos.legal_moves).toContainEqual({ code: suggestions[0].code, move: suggestions[0].move });
            pos = await play(pos.session_id, pos.ply, [suggestions[0].code]);
          }
          const back = await create({ transcript: pos.transcript });
          const { session_id: _a, expires_at: _b, ...rest } = pos;
          expect(back, id).toMatchObject(rest);
          for (const p of [pos, back]) await raw("DELETE", `sessions/${p.session_id}`);
        }
        // Chơi thử mọi game trên workerd mất vài giây, máy CI bận thì quá hạn mặc định 5 giây.
      }, 30_000);
    });

    describe("tạo phiên", () => {
      it("từ thế đầu ván", async () => {
        const pos = await create();
        expect(pos).toMatchObject({ revision: 0, ply: 0, game: "mnk", players: 2, to_move: 0, terminal: false, winner: null, returns: null });
        expect(pos.legal_moves).toHaveLength(9);
        expect(pos.board.board).toMatchObject({ rows: 3, cols: 3 });
        expect(pos.board).not.toHaveProperty("seed");
        expect(pos.expires_at).toBe(new Date(START + DAY_MS).toISOString());
        expect(pos.transcript).toMatch(/^GMN1 mnk @tictactoe #[0-9a-f]{8} P2 M0\n$/);
      });

      it.each([
        [{ game: "khong-co" }, "unknown_game"],
        [{ game: "__proto__" }, "unknown_game"],
        [{ game: "mnk", preset: "khong-co" }, "bad_variant"],
        [{ game: "mnk", params: { m: 999 } }, "bad_variant"],
        [{ game: "mnk", params: { la: 1 } }, "bad_variant"],
        [{ game: "mnk", params: { m: 64, n: 64 } }, "bad_variant"],
        [{ game: "mnk", params: { m: 26, n: 25 } }, "bad_variant"],
        [{ game: "mnk", players: 3 }, "bad_players"],
        [{ transcript: "abc" }, "bad_transcript"],
        [{ transcript: "GMN1 mnk @tictactoe P2\na1a1" }, "bad_transcript"],
        [{ transcript: "GMN1 mnk @tictactoe P2 M5\na1" }, "bad_transcript"],
        [{ transcript: "GMN1 mnk @tictactoe P3\n" }, "bad_players"],
        [{ transcript: "GMN1 mnk @tictactoe #00000000 P2\na1" }, "spec_hash_mismatch"],
        [{ transcript: "GMN1 mnk @khong-co P2\n" }, "bad_variant"],
        [{ transcript: "GMN1 ludo P2\n" }, "game_not_supported"],
        [{ transcript: "GMN1 cờ P2\n" }, "bad_transcript"],
        [{ transcript: "GMN1 khong-co P2\n" }, "unknown_game"],
      ])("%j → %s", async (body, code) => {
        await fails(422, code, "POST", "sessions", body);
      });

      it("nhận bàn đúng trần 625 ô", async () => {
        const pos = await create({ game: "mnk", params: { m: 25, n: 25 } });
        expect(pos.legal_moves).toHaveLength(625);
      });

      it("body sai", async () => {
        await fails(400, "invalid_json", "POST", "sessions", "{");
        await fails(413, "too_large", "POST", "sessions", { game: "x".repeat(128 * 1024) });
        const bad = [
          {},
          [],
          { game: 1 },
          { game: "mnk", la: 1 },
          { game: "mnk", players: 0 },
          { game: "mnk", params: { m: 1.5 } },
          { game: "mnk", transcript: "GMN1" },
        ];
        for (const body of bad) {
          expect(requestSchemaErrors("CreateSessionRequest", body), JSON.stringify(body)).toBe(true);
          await fails(400, "invalid_request", "POST", "sessions", body);
        }
        await fails(400, "invalid_request", "POST", "sessions", { transcript: "GMN1 mnk P2\n", preset: "tictactoe" });
      });

      it("đọc GMN1 không có M, viết liền và có chú thích", async () => {
        const pos = await create({ transcript: "GMN1 mnk @tictactoe P2 N0=Lan D=2026-12-22\na1a2 ; mở đầu\nb1" });
        expect(pos).toMatchObject({ ply: 3, to_move: 1 });
        const next = await play(pos.session_id, 3, ["b2", "c1"]);
        expect(next).toMatchObject({ terminal: true, winner: 0 });
        expect(next.transcript).toMatch(/ P2 W0 M5\na1a2 b1 b2 c1\n$/);
        expect(await create({ transcript: next.transcript })).toMatchObject({ terminal: true, winner: 0, ply: 5, legal_moves: [] });
      });

      it("transcript dài quá trần bị từ chối trước khi phát lại", async () => {
        const max = maxTranscriptMoves(225);
        // Từ 256 ô trần thấp hơn, để khôi phục nằm trong ngân sách CPU.
        expect([225, 255, 256, 361].map(maxTranscriptMoves)).toEqual([17, 15, 11, 8]);
        await fails(413, "too_large", "POST", "sessions", { transcript: `GMN1 mnk P2 M${max + 1}\n` });
        await fails(422, "bad_transcript", "POST", "sessions", { transcript: `GMN1 mnk P2 M${max}\n` });
        await fails(413, "too_large", "POST", "sessions", { transcript: `GMN1 mnk P2\n${"a1 ".repeat(max + 1)}` });
      });

      it("tối đa 10 phiên còn hạn mỗi tài khoản", async () => {
        const ids: string[] = [];
        for (let i = 0; i < 10; i++) ids.push((await create()).session_id);
        await fails(409, "too_many_sessions", "POST", "sessions", { game: "mnk" });
        expect((await raw("POST", "sessions", { game: "mnk" }, as("bob"))).status).toBe(201);
        expect((await ok("GET", "sessions")).sessions).toHaveLength(10);
        await ok("DELETE", `sessions/${ids[0]}`);
        await create();
        time += DAY_MS;
        await create();
        expect((await ok("GET", "sessions")).sessions).toHaveLength(1);
      });
    });

    describe("quyền và thời hạn", () => {
      it("phiên của tài khoản khác coi như không có", async () => {
        const { session_id: id } = await create();
        const bob = as("bob");
        await fails(404, "session_not_found", "GET", `sessions/${id}`, undefined, bob);
        await fails(404, "session_not_found", "DELETE", `sessions/${id}`, undefined, bob);
        await fails(404, "session_not_found", "POST", `sessions/${id}/legal-moves`, { ply: 0, moves: [{ move: "a1" }] }, bob);
        await fails(404, "session_not_found", "POST", `sessions/${id}/suggest`, { ply: 0, moves: [] }, bob);
        await fails(404, "session_not_found", "POST", `sessions/${id}/rewind`, { ply: 0 }, bob);
        expect((await raw("GET", "sessions", undefined, bob)).body.sessions).toEqual([]);
        expect(await ok("GET", `sessions/${id}`)).toMatchObject({ ply: 0, revision: 0 });
      });

      it("hết hạn sau 24 giờ, chỉ gia hạn khi đã quá 1 giờ", async () => {
        const { session_id: id } = await create();
        const expiry = async () => Date.parse((await ok("GET", `sessions/${id}`)).expires_at) - START;
        time = START + HOUR_MS;
        expect(await expiry()).toBe(DAY_MS);
        time = START + HOUR_MS + 1;
        await ok("GET", "sessions"); // liệt kê không gia hạn
        expect(await expiry()).toBe(DAY_MS + HOUR_MS + 1);
        time = START + 3 * HOUR_MS;
        expect(Date.parse((await play(id, 0, ["a1"])).expires_at) - START).toBe(DAY_MS + 3 * HOUR_MS);
        time = START + DAY_MS + 3 * HOUR_MS;
        await fails(404, "session_not_found", "GET", `sessions/${id}`);
        await fails(404, "session_not_found", "DELETE", `sessions/${id}`);
      });

      it("xoá phiên", async () => {
        const { session_id: id } = await create();
        expect((await raw("DELETE", `sessions/${id}`)).status).toBe(204);
        await fails(404, "session_not_found", "DELETE", `sessions/${id}`);
      });
    });

    describe("gửi nước", () => {
      it("nhận mã, dạng dài của mã và object Move", async () => {
        const { session_id: id } = await create();
        const pos = await ok("POST", `sessions/${id}/legal-moves`, {
          ply: 0,
          moves: [{ move: "a1", seat: 0 }, { move: "[place]a2", seat: 1 }, { move: { action: "place", args: { cell: 7 } } }],
        });
        expect(pos).toMatchObject({ ply: 3, to_move: 1, revision: 0 });
        expect(pos.transcript).toMatch(/M3\na1 a2 b1\n$/);
        expect(await ok("GET", `sessions/${id}`)).toEqual(pos);
      });

      it("gửi lại thì không áp hai lần, phần dư được áp tiếp", async () => {
        const { session_id: id } = await create();
        const first = await play(id, 0, ["a1", "a2"]);
        expect(await play(id, 0, ["a1", "a2"])).toEqual(first);
        expect(await play(id, 0, ["Pa1", { action: "place", args: { cell: 3 } }])).toEqual(first);
        expect(await play(id, 1, ["a2", "b1"])).toMatchObject({ ply: 3 });
        expect(await play(id, 3, [])).toMatchObject({ ply: 3 });
      });

      it("lệch lịch sử", async () => {
        const { session_id: id } = await create();
        await play(id, 0, ["a1", "a2"]);
        const path = `sessions/${id}/legal-moves`;
        for (const moves of [["b1", "a2"], ["a1"], [], ["a1", "b3", "c1"], ["a1", "[place]b3"]]) {
          expect(await fails(409, "ply_conflict", "POST", path, { ply: 0, moves: list(moves) })).toMatchObject({ ply: 2 });
        }
        expect(await fails(409, "ply_ahead", "POST", path, { ply: 3, moves: [] })).toMatchObject({ ply: 2 });
        await fails(409, "stale_revision", "POST", path, { revision: 1, ply: 2, moves: [] });
      });

      it("cả lô được áp hoặc không; error.index chỉ mục sai", async () => {
        const { session_id: id } = await create();
        const path = `sessions/${id}/legal-moves`;
        const bad: [number, string, Moves][] = [
          [422, "bad_move_code", [{ move: "a1" }, { move: "z9" }]],
          [422, "bad_move_code", [{ move: "a1" }, { move: "a1", seat: 0 }]],
          [422, "wrong_seat", [{ move: "a1" }, { move: "a2", seat: 0 }]],
          [422, "illegal_move", [{ move: "a1" }, { move: { action: "place", args: { cell: 6 } } }]],
          [422, "illegal_move", [{ move: "a1" }, { move: { action: "place", args: { cell: 1, la: 0 } } }]],
          [422, "illegal_move", [{ move: "a1" }, { move: { action: "la" } }]],
        ];
        for (const [status, code, moves] of bad) {
          expect(await fails(status, code, "POST", path, { ply: 0, moves })).toMatchObject({ index: 1 });
        }
        expect(await fails(409, "game_over", "POST", path, { ply: 0, moves: list([...WIN, "c2"]) })).toMatchObject({ index: 5 });
        expect(await ok("GET", `sessions/${id}`)).toMatchObject({ ply: 0 });
      });

      it("ván kết thúc: gửi lại được, gửi thêm thì game_over", async () => {
        const { session_id: id } = await create();
        const end = await play(id, 0, WIN);
        expect(end).toMatchObject({ terminal: true, winner: 0, returns: [1, -1], to_move: null, legal_moves: [] });
        expect(await play(id, 4, ["c1"])).toEqual(end);
        expect(await play(id, 5, [])).toEqual(end);
        await fails(409, "game_over", "POST", `sessions/${id}/legal-moves`, { ply: 5, moves: list(["c2"]) });
        expect((await ok("GET", "sessions")).sessions[0]).toMatchObject({ session_id: id, ply: 5, terminal: true });
      });

      it("body sai", async () => {
        const { session_id: id } = await create();
        const entry = { move: "a1" };
        const bad = [
          { moves: [] },
          { ply: 0 },
          { ply: -1, moves: [] },
          { ply: 0, moves: [], la: 1 },
          { ply: 0, moves: ["a1"] },
          { ply: 0, moves: [{}] },
          { ply: 0, moves: [{ move: "" }] },
          { ply: 0, moves: [{ ...entry, la: 1 }] },
          { ply: 0, moves: [{ ...entry, seat: -1 }] },
          { ply: 0, moves: Array(513).fill(entry) },
        ];
        for (const body of bad) {
          expect(requestSchemaErrors("MovesRequest", body), JSON.stringify(body)).toBe(true);
          await fails(400, "invalid_request", "POST", `sessions/${id}/legal-moves`, body);
        }
      });

      it("lô quá lớn so với bàn", async () => {
        const { session_id: id } = await create({ game: "mnk" });
        const max = maxBatchMoves(225);
        await fails(413, "too_large", "POST", `sessions/${id}/legal-moves`, { ply: 0, moves: list(Array(max + 1).fill("a1")) });
      });

      it("hai request đồng thời: một thắng, một xử lý lại theo lịch sử mới", async () => {
        const { session_id: id } = await create();
        const send = (move: string) => raw("POST", `sessions/${id}/legal-moves`, { ply: 0, moves: [{ move }] });
        const same = await Promise.all([send("a1"), send("a1"), send("a1")]);
        expect(same.map((r) => r.status)).toEqual([200, 200, 200]);
        const { session_id: other } = await create();
        const differ = await Promise.all(
          ["a1", "b1"].map((move) => raw("POST", `sessions/${other}/legal-moves`, { ply: 0, moves: [{ move }] })),
        );
        expect(differ.map((r) => r.status).sort()).toEqual([200, 409]);
        expect(await ok("GET", `sessions/${id}`)).toMatchObject({ ply: 1 });
        expect(await ok("GET", `sessions/${other}`)).toMatchObject({ ply: 1 });
      });
    });

    describe("lùi", () => {
      it("tăng revision và chặn request của nhánh cũ", async () => {
        const { session_id: id } = await create();
        await play(id, 0, WIN);
        const pos = await ok("POST", `sessions/${id}/rewind`, { ply: 2 });
        expect(pos).toMatchObject({ revision: 1, ply: 2, to_move: 0, terminal: false, winner: null });
        expect(pos.transcript).toMatch(/P2 M2\na1 a2\n$/);
        await fails(409, "stale_revision", "POST", `sessions/${id}/legal-moves`, { ply: 2, moves: list(["b1"]) });
        await fails(409, "stale_revision", "POST", `sessions/${id}/rewind`, { ply: 1 });
        await fails(409, "ply_ahead", "POST", `sessions/${id}/rewind`, { revision: 1, ply: 3 });
        await fails(400, "invalid_request", "POST", `sessions/${id}/rewind`, { revision: 1 });
        expect(await play(id, 2, ["c3"], 1)).toMatchObject({ ply: 3 });
      });

      it("lùi vào phần lấy từ transcript", async () => {
        const { session_id: id } = await create({ transcript: "GMN1 mnk @tictactoe P2 M4\na1a2b1b2" });
        expect((await play(id, 4, ["c3"])).transcript).toMatch(/M5\na1a2b1b2 c3\n$/);
        expect(await play(id, 2, ["b1", "b2", "c3"])).toMatchObject({ ply: 5 }); // mã so được với nước từ transcript
        const pos = await ok("POST", `sessions/${id}/rewind`, { ply: 3 });
        expect(await create({ transcript: pos.transcript })).toMatchObject({ ply: 3, board: pos.board });
        expect((await play(id, 3, ["c3"], 1)).transcript).toMatch(/M4\na1a2b1 c3\n$/);
      });
    });

    it("ván dài: gửi theo lô, lùi qua các bản chụp thế cờ", async () => {
      const { session_id: id } = await create({ game: "nine-mens-morris" });
      const seen: any[] = [await ok("GET", `sessions/${id}`)];
      const codes: string[] = [];
      while (seen.length <= 120 && !seen.at(-1).terminal) {
        const pos = seen.at(-1);
        codes.push(pos.legal_moves[(pos.ply * 7) % pos.legal_moves.length].code);
        seen.push(await play(id, pos.ply, codes.slice(-1)));
      }
      const last = seen.length - 1;
      expect(last).toBeGreaterThan(100);
      const targets = [last - 1, 101, 100, 99, 51, 50, 7, 0];
      for (const [revision, ply] of targets.entries()) {
        const pos = await ok("POST", `sessions/${id}/rewind`, { ply, revision });
        expect(pos).toEqual({ ...seen[ply], revision: revision + 1 });
      }
      // Dựng lại cả ván bằng danh sách nước đã lưu, theo lô.
      const step = maxBatchMoves(24);
      let pos = seen[0];
      for (let i = 0; i < last; i += step) pos = await play(id, i, codes.slice(i, i + step), targets.length);
      expect(pos).toEqual({ ...seen[last], revision: targets.length });
      expect(await play(id, 60, [`[${seen[60].legal_moves.find((m: any) => m.code === codes[60]).move.action}]${codes[60]}`, ...codes.slice(61)], targets.length)).toEqual(pos);
    });

    describe("gợi ý", () => {
      it("random: một nước hợp lệ, không trừ credit, gọi lại trả cùng kết quả", async () => {
        const { session_id: id } = await create();
        const path = `sessions/${id}/suggest`;
        const body = { ply: 0, moves: [{ move: "b2", seat: 0 }] };
        const first = await ok("POST", path, body);
        expect(first).toMatchObject({ tier: "random", credits_charged: 0, credits_remaining: DAILY_CREDITS });
        expect(first.suggestions).toHaveLength(1);
        expect(first.suggestions[0]).toMatchObject({ share: null, score: null });
        expect(first.position).toMatchObject({ ply: 1, to_move: 1 }); // không tự áp nước gợi ý
        for (let i = 0; i < 5; i++) expect((await ok("POST", path, body)).suggestions).toEqual(first.suggestions);
        expect((await ok("POST", path, { ply: 1, moves: [], tier: "random" })).suggestions).toEqual(first.suggestions);
        const parallel = await Promise.all([1, 2, 3].map(() => ok("POST", path, { ply: 1, moves: [], top: 5 })));
        expect(parallel[1].suggestions).toEqual(parallel[0].suggestions);
        expect(parallel[2].suggestions).toEqual(parallel[0].suggestions);
      });

      it("tier chưa có: báo lỗi và không áp nước", async () => {
        const { session_id: id } = await create();
        for (const tier of ["realtime", "standard", "deep"]) {
          await fails(422, "tier_unavailable", "POST", `sessions/${id}/suggest`, { ply: 0, moves: list(["a1"]), tier });
        }
        for (const extra of [{ tier: "la" }, { top: 0 }, { top: 21 }]) {
          expect(requestSchemaErrors("SuggestRequest", { ply: 0, moves: [], ...extra })).toBe(true);
          await fails(400, "invalid_request", "POST", `sessions/${id}/suggest`, { ply: 0, moves: [], ...extra });
        }
        expect(await ok("GET", `sessions/${id}`)).toMatchObject({ ply: 0 });
      });

      it("nước làm ván kết thúc: vẫn áp, gợi ý rỗng; xin gợi ý sau đó thì game_over", async () => {
        const { session_id: id } = await create();
        await play(id, 0, WIN.slice(0, 4));
        const body = { ply: 4, moves: list(["c1"]) };
        const end = await ok("POST", `sessions/${id}/suggest`, body);
        expect(end).toMatchObject({ suggestions: [], credits_charged: 0, position: { ply: 5, terminal: true, winner: 0 } });
        expect(await ok("POST", `sessions/${id}/suggest`, body)).toEqual(end);
        await fails(409, "game_over", "POST", `sessions/${id}/suggest`, { ply: 5, moves: [] });
      });

      it("tier có giá: trừ credit một lần, hoàn lại khi hỏng, hết thì 429", async () => {
        let broken = false;
        const paid: Suggester = {
          bots: () => [],
          exact: async () => null,
          select: async () => ({ bot: "paid", version: "9.9", cost: 10 }),
          suggest: async ({ legalMoves, top }) => {
            if (broken) throw new Error("bot hỏng");
            return legalMoves.slice(0, top).map((m) => ({ ...m, share: 0.5, score: 0.5 }));
          },
        };
        app = createV1App({ ...h.ports, suggester: paid });
        const { session_id: id } = await create();
        const path = `sessions/${id}/suggest`;
        const body = { ply: 0, moves: [], tier: "standard" };
        expect(await ok("POST", path, body)).toMatchObject({ credits_charged: 10, credits_remaining: DAILY_CREDITS - 10 });
        expect(await ok("POST", path, body)).toMatchObject({ credits_charged: 0, credits_remaining: DAILY_CREDITS - 10 });
        broken = true;
        const { error } = console;
        console.error = () => {};
        await fails(500, "internal_error", "POST", path, { ...body, top: 1 });
        console.error = error;
        broken = false;
        await h.setUsage("alice", 20_000, 0, DAILY_CREDITS - 10);
        expect(await ok("POST", path, { ...body, top: 2 })).toMatchObject({ credits_charged: 10, credits_remaining: 0 });
        await fails(429, "out_of_credits", "POST", path, { ...body, moves: list(["a1"]) });
        expect(await ok("GET", `sessions/${id}`)).toMatchObject({ ply: 0 });
      });
    });

    it("tier realtime chạy bot đã chọn: thống kê, trừ credit, tối đa 2 nước mới", async () => {
      app = createV1App({ ...h.ports, suggester: botSuggester(webRandom, async (gameId, _cells, tier) => (gameId === "mnk" && tier === "realtime" ? { version: "9.1", bot: "mcts:100" } : null)) });
      const { session_id: id } = await create();
      const path = `sessions/${id}/suggest`;
      const res = await ok("POST", path, { ply: 0, moves: [], tier: "realtime", top: 3 });
      expect(res).toMatchObject({ tier: "realtime", bot: "9.1", credits_charged: 1 });
      expect(res.suggestions).toHaveLength(3);
      expect(res.suggestions[0].share).toBeGreaterThan(0);
      expect(res.suggestions[0].score).toBeGreaterThanOrEqual(0);
      expect(res.position.legal_moves.map((m: { code: string }) => m.code)).toContain(res.suggestions[0].code);
      await fails(413, "too_large", "POST", path, { ply: 0, moves: list(["a1", "a2", "b1"]), tier: "realtime" });
      await fails(422, "tier_unavailable", "POST", path, { ply: 0, moves: [], tier: "deep" });
    });

    it("gọi đúng một bot theo phiên bản", async () => {
      const catalog = {
        list: () => [{ version: "0.1", bot: "random", available: true }, { version: "9.1", bot: "mcts:100", available: true }, { version: "9.3", bot: "mcts:5000", available: false }],
        find: (_game: string, version: string) => (version === "9.1" ? { version, bot: "mcts:100" } : version === "0.1" ? { version, bot: "random" } : null),
      };
      app = createV1App({ ...h.ports, suggester: botSuggester(webRandom, undefined, catalog) });
      const listed = await ok("GET", "games/mnk/bots");
      expect(listed.bots).toEqual([
        { version: "0.1", algorithm: "random", available: true, credits: 0 },
        { version: "9.1", algorithm: "mcts", available: true, credits: 1 },
        { version: "9.3", algorithm: "mcts", available: false, credits: 1 },
      ]);
      await fails(422, "unknown_game", "GET", "games/nope/bots");
      await fails(422, "game_not_supported", "GET", "games/ludo/bots");
      const { session_id: id } = await create();
      const path = `sessions/${id}/suggest`;
      expect(await ok("POST", path, { ply: 0, moves: [], bot: "9.1" })).toMatchObject({ tier: "realtime", bot: "9.1", credits_charged: 1 });
      expect(await ok("POST", path, { ply: 0, moves: [], bot: "0.1" })).toMatchObject({ tier: "random", bot: "0.1", credits_charged: 0 });
      await fails(422, "bot_unavailable", "POST", path, { ply: 0, moves: [], bot: "9.3" });
      await fails(400, "invalid_request", "POST", path, { ply: 0, moves: [], bot: "9.1", tier: "realtime" });
    });

    it("dọn phiên hết hạn và bộ đếm cũ", async () => {
      await create();
      expect(await h.ports.sessions.purge(START + DAY_MS - 1)).toBe(0);
      expect(await h.ports.sessions.purge(START + DAY_MS)).toBe(1);
      expect(await h.ports.usage.purge(20_000)).toBe(0);
      expect(await h.ports.usage.purge(20_001)).toBe(1);
    });
  });
}
