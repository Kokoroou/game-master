/**
 * Đo thời gian lưu và mở ván dài qua `/api/archive` trong workerd (trần 10 ms CPU mỗi request ở gói miễn phí). In dòng
 * `[bench]`; chạy riêng: `npx vitest run test/archive-cpu.test.ts --silent=false`. Số đo gồm cả thời gian chờ D1 cục bộ,
 * nên in kèm một request không chạy engine (`nền`) để trừ ra.
 */
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { wasmFromSpec } from "../src/engine/wasm";
import { CATALOG } from "../src/v1/adapters/wasm/catalog";
import { clearDb, insertSession, insertUser, makeApp, ORIGIN } from "./helpers";
import { playRandom, type ApiRecord } from "./records";

const ROUNDS = 10;

async function ms(run: () => Response | Promise<Response>): Promise<string> {
  const times: number[] = [];
  for (let i = 0; i <= ROUNDS; i++) {
    const t0 = performance.now();
    const res = await run();
    await res.text();
    await env.DB.prepare("SELECT 1").first();
    times.push(performance.now() - t0);
    expect(res.status).toBeLessThan(300);
  }
  times.shift();
  return times.sort((a, b) => a - b)[ROUNDS >> 1]!.toFixed(1);
}

it.each([
  ["chess", {}, 2],
  ["xiangqi", {}, 2],
  ["mnk", {}, 2],
  ["mnk", { params: { m: 19, n: 19 } }, 2],
  ["co-ganh", {}, 2],
  ["reversi", {}, 2],
  ["ludo", {}, 4],
] as const)("%s %o", { timeout: 60_000 }, async (gameId, variant, players) => {
  await clearDb();
  await insertUser("u1", "Lan");
  await insertSession("u1", "tok", Date.now() + 3_600_000);
  const app = makeApp();
  const headers = { "Content-Type": "application/json", Origin: ORIGIN, Cookie: "gm_session=tok" };
  const game = wasmFromSpec(JSON.stringify(CATALOG.get(gameId)![0]), JSON.stringify(variant));
  let record: ApiRecord | undefined;
  for (let pick = 1; pick <= 8; pick++) {
    const r = playRandom(game, gameId, variant, players, 5n, pick);
    if (!record || r.moves.length > record.moves.length) record = r;
  }
  const post = () => app.fetchApp("/api/archive", { method: "POST", headers, body: JSON.stringify(record) });
  const { id } = (await (await post()).json()) as { id: string };
  const base = await ms(() => app.fetchApp(`/api/archive/${id}`, { method: "PATCH", headers, body: '{"favorite":false}' }));
  console.log(
    `[bench] ${gameId} ${JSON.stringify(variant)} ${record!.moves.length} nước: lưu ${await ms(post)}, ` +
      `mở ${await ms(() => app.fetchApp(`/api/archive/${id}`, { headers }))}, nền ${base} ms`,
  );
});
