import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import published from "../../../docs/research/bot-ratings/ratings.json";
import { createApp } from "../src";
import { MAX_RATINGS_BYTES } from "../src/admin/botRatings";
import { sha256Hex } from "../src/crypto";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

const PATH = "/api/admin/bot-ratings";
const keyOf = (id: string) => `gmk_${id.padEnd(43, "x")}`;

beforeEach(async () => {
  await clearDb();
  for (const t of ["bot_ratings", "admin_audit", "user_bans", "api_keys"]) await env.DB.prepare(`DELETE FROM game_master_${t}`).run();
  await insertUser("user");
  await insertUser("boss");
  for (const [id, email] of [["user", "user@example.com"], ["boss", "Boss@example.com"]] as const) {
    await env.DB.prepare(
      "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?1, ?1, ?2, 1, 0)",
    )
      .bind(id, email)
      .run();
    await env.DB.prepare("INSERT INTO game_master_api_keys (id, user_id, key_hash, hint, name, created_at) VALUES (?1, ?1, ?2, 'xxxx', 'test', 0)")
      .bind(id, await sha256Hex(keyOf(id)))
      .run();
    await insertSession(id, `tok-${id}`, Date.now() + 1e9);
  }
});

function send(path: string, init: RequestInit = {}) {
  return createApp().fetch(new Request(`${ORIGIN}${path}`, init), { ...env, ADMIN_EMAILS: "boss@example.com" });
}
const upload = (headers: Record<string, string>, body: unknown = published) =>
  send(PATH, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
const bearer = (id: string) => ({ Authorization: `Bearer ${keyOf(id)}` });
const stored = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM game_master_bot_ratings").first<{ n: number }>())!.n;
const readBots = async () =>
  (await (await send("/api/admin/bots", { headers: { Cookie: "gm_session=tok-boss" } })).json()) as { ratings: { data: unknown; uploadedAt: number } | null };

describe("tải lên Elo của bot", () => {
  it("chỉ khoá API của admin được tải; cookie admin không có tác dụng", async () => {
    expect((await upload({})).status).toBe(401);
    expect((await upload({ Cookie: "gm_session=tok-boss", Origin: ORIGIN })).status).toBe(401);
    expect((await upload(bearer("unknown"))).status).toBe(401);
    expect((await upload(bearer("user"))).status).toBe(403);
    // Cookie admin đi kèm không nâng quyền cho khoá thường.
    expect((await upload({ ...bearer("user"), Cookie: "gm_session=tok-boss" })).status).toBe(403);
    await env.DB.prepare("INSERT INTO game_master_user_bans (user_id, reason, banned_by, created_at) VALUES ('boss', NULL, 'x', 0)").run();
    expect((await upload(bearer("boss"))).status).toBe(403);
    expect(await stored()).toBe(0);
  });

  it("file trong repo được nhận; trang quản trị đọc bản mới nhất và có nhật ký", async () => {
    expect((await readBots()).ratings).toBeNull();
    const res = await upload(bearer("boss"));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ scales: published.scales.length });
    expect((await readBots()).ratings!.data).toEqual(published);

    const next = { ...published, seed: 1 };
    expect((await upload(bearer("boss"), next)).status).toBe(201);
    expect((await readBots()).ratings!.data).toEqual(next);
    const audit = await env.DB.prepare("SELECT action, admin_user_id, details FROM game_master_admin_audit").all<{ action: string; admin_user_id: string; details: string }>();
    expect(audit.results.map((a) => [a.action, a.admin_user_id])).toEqual([["bots.ratings", "boss"], ["bots.ratings", "boss"]]);
    expect(JSON.stringify(audit.results)).not.toContain("gmk_");
  });

  it("từ chối dữ liệu sai hình dạng, số ván không khớp, body quá lớn", async () => {
    const edit = (fn: (r: typeof published) => void) => {
      const r = structuredClone(published);
      fn(r);
      return r;
    };
    const bad: unknown[] = [
      "not json",
      {},
      { ...published, schema: 2 },
      { ...published, extra: 1 },
      edit((r) => void (r.scales[0]!.pairs[0]!.a_wins += 1)),
      edit((r) => void (r.scales[0]!.bots[0]!.games += 1)),
      edit((r) => void (r.scales[0]!.name = "<img>")),
      edit((r) => void r.scales.push(r.scales[0]!)),
    ];
    for (const body of bad) expect((await upload(bearer("boss"), body)).status).toBe(400);
    expect((await upload(bearer("boss"), " ".repeat(MAX_RATINGS_BYTES + 1))).status).toBe(413);
    expect(await stored()).toBe(0);
  });
});
