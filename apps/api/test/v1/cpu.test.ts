/**
 * Đo CPU của API v1 trong workerd ở đúng các trần của `core/limits.ts` (ADR 0013, mục 14). In dòng `[bench]`; chạy riêng:
 * `npx vitest run test/v1/cpu.test.ts --silent=false`. Đồng hồ trong workerd chỉ nhích khi có I/O, nên mỗi phép đo kẹp
 * giữa hai truy vấn D1. Kho phiên trong bộ nhớ để không đo thời gian chờ D1; số đo gồm cả `JSON.stringify` phản hồi.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../src/crypto";
import { cloudflarePorts } from "../../src/v1/adapters/cloudflare";
import { createV1App } from "../../src/v1/core/app";
import { maxBatchMoves, maxTranscriptMoves } from "../../src/v1/core/limits";
import { memoryStores } from "./memory";

const KEY = `gmk_${"k".repeat(43)}`;
const ROUNDS = 10;

async function setup() {
  const { owners, sessions, keys, usage } = memoryStores();
  owners.set(await sha256Hex(KEY), { userId: "u", locked: false });
  const ports = { ...cloudflarePorts(env.DB), keys, usage, sessions: { ...sessions, create: async (s: Parameters<typeof sessions.create>[0]) => sessions.create(s, Infinity, 0) } };
  const app = createV1App(ports);
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(
      new Request(`https://api.test/api/v1/${path}`, {
        method,
        headers: { Authorization: `Bearer ${KEY}` },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    const json = (await res.json()) as any;
    if (!res.ok) throw new Error(`${method} ${path}: ${JSON.stringify(json)}`);
    return json;
  };
  return call;
}

async function ms(run: (i: number) => Promise<unknown>): Promise<string> {
  await run(-1);
  await env.DB.prepare("SELECT 1").first();
  const t0 = performance.now();
  for (let i = 0; i < ROUNDS; i++) await run(i);
  await env.DB.prepare("SELECT 1").first();
  return ((performance.now() - t0) / ROUNDS).toFixed(1);
}

describe("đo CPU API v1", () => {
  it.each([
    { game: "mnk", params: { m: 15, n: 15 } },
    { game: "mnk", params: { m: 19, n: 19 } },
    { game: "mnk", params: { m: 25, n: 25 } },
    { game: "reversi", params: { half: 8 } },
    { game: "chess" },
    { game: "xiangqi" },
    { game: "makruk" },
    { game: "co-ganh" },
    { game: "nine-mens-morris" },
    { game: "draughts" },
    { game: "dots-and-boxes", preset: "5x5" },
    { game: "breakthrough" },
    { game: "oware" },
  ])("$game $preset $params", { timeout: 60_000 }, async (start) => {
    const call = await setup();
    let pos = await call("POST", "sessions", start);
    const { session_id: id } = pos;
    const size = Math.max(pos.board.board.cells.length, pos.legal_moves.length);
    const codes: string[] = [];
    let transcript = pos.transcript;
    for (let i = 0; !pos.terminal && i < 200; i++) {
      codes.push(pos.legal_moves[(i * 7919) % pos.legal_moves.length].code);
      pos = await call("POST", `sessions/${id}/legal-moves`, { ply: i, moves: [{ move: codes[i] }] });
      if (codes.length <= maxTranscriptMoves(size)) transcript = pos.transcript;
    }
    const batch = codes.slice(0, maxBatchMoves(size)).map((move) => ({ move }));
    const fresh = await Promise.all(Array.from({ length: ROUNDS + 1 }, () => call("POST", "sessions", start)));

    const read = await ms(() => call("GET", `sessions/${id}`));
    const one = await ms((i) => call("POST", `sessions/${fresh[i + 1].session_id}/legal-moves`, { ply: 0, moves: batch.slice(0, 1) }));
    const many = await ms((i) => call("POST", `sessions/${fresh[i + 1].session_id}/legal-moves`, { ply: 0, moves: batch }));
    const restore = await ms(() => call("POST", "sessions", { transcript }));
    let revision = 0;
    const rewind = await ms(() => call("POST", `sessions/${id}/rewind`, { ply: codes.length - (codes.length % 50 === 0 ? 0 : 1), revision: revision++ }));
    console.log(
      `[bench] ${JSON.stringify(start)} cỡ ${size}, ván ${codes.length} nước: đọc ${read}, một nước ${one}, ` +
        `lô ${batch.length} nước ${many}, khôi phục ${/ M(\d+)/.exec(transcript)![1]} nước ${restore}, lùi ${rewind} ms`,
    );
    expect(Number(read)).toBeGreaterThanOrEqual(0);
  });
});
