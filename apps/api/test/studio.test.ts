import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import mnk from "../../../games/mnk/spec.json";
import { createApp } from "../src";
import { sha256Hex } from "../src/crypto";
import { AiError, workersAi, type AiProvider, type AiRequest } from "../src/studio/ai";
import { DAILY_CREDITS } from "../src/studio/limits";
import { purgeStudio } from "../src/studio/store";
import { clearDb, insertSession, insertUser, ORIGIN } from "./helpers";

const keyOf = (id: string) => `gmk_${id.padEnd(43, "x")}`;

beforeEach(async () => {
  await clearDb();
  for (const t of ["studio_drafts", "studio_jobs", "studio_credits", "studio_ai_days", "api_keys", "user_bans"]) {
    await env.DB.prepare(`DELETE FROM game_master_${t}`).run();
  }
  for (const [id, email] of [["u1", "u1@example.com"], ["u2", "u2@example.com"], ["boss", "boss@example.com"]] as const) {
    await insertUser(id);
    await env.DB.prepare(
      "INSERT INTO game_master_oauth_accounts (provider, provider_user_id, user_id, email, email_verified, created_at) VALUES ('google', ?1, ?1, ?2, 1, 0)",
    )
      .bind(id, email)
      .run();
    await insertSession(id, `tok-${id}`, Date.now() + 1e9);
    await env.DB.prepare("INSERT INTO game_master_api_keys (id, user_id, key_hash, hint, name, created_at) VALUES (?1, ?1, ?2, 'xxxx', 'test', 0)")
      .bind(id, await sha256Hex(keyOf(id)))
      .run();
  }
});

/** Bản giả của mô hình: trả lần lượt các câu trả lời; `Error` thì ném. */
function fakeAi(...answers: unknown[]) {
  const requests: AiRequest[] = [];
  const provider: AiProvider = {
    model: "fake",
    async complete(request) {
      requests.push(structuredClone(request));
      const next = answers.length > 1 ? answers.shift() : answers[0];
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return { provider, requests };
}

const variant = (ops: object[]) => ({ name: "Caro thua", description: "ai tạo chuỗi thì thua", ops, unsupported: [] });
const misere = variant([{ op: "replace", path: "/termination/rules/0/outcome", value_json: '"draw"' }]);

function client(provider: AiProvider | null = fakeAi(misere).provider) {
  const app = createApp({ ai: () => provider, rateLimits: { studio: { limit: 1000, windowSeconds: 60 } } });
  const send = async (user: string, method: string, path: string, body?: unknown) => {
    const res = await app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { Cookie: `gm_session=tok-${user}`, Origin: ORIGIN, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      { ...env, ADMIN_EMAILS: "boss@example.com" },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (res.status === 204 ? null : await res.json()) as any };
  };
  const runner = async (path: string, data: unknown, id = "boss") => {
    const res = await app.fetch(
      new Request(`${ORIGIN}/api/admin/studio-runner/${path}`, { method: "POST", headers: { Authorization: `Bearer ${keyOf(id)}` }, body: JSON.stringify(data) }),
      { ...env, ADMIN_EMAILS: "boss@example.com" },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json()) as any };
  };
  return { send, runner };
}

const draftBody = { title: "Thử", rules: "Caro mà ai tạo được năm quân liền nhau thì hoà.", mode: "variant", base: "mnk" };
const used = async (user = "u1") => (await client().send(user, "GET", "/api/studio")).body.credits.used as number;

const rate = { rate: 0.5, ci95: [0.4, 0.6] };
const play = { bot: "random", games: 10, seats: [rate, rate], draws: rate, truncated: rate, length: { mean: 9, median: 9, p95: 9, min: 5, max: 9 } };
const report = { players: 2, cells: 9, random: play, strong: null, skill: { bot: "mcts:100", games: 10, wins: rate, draws: rate, fairShare: 0.5 } };

describe("chuyển luật thành spec", () => {
  it("biến thể: áp diff, engine kiểm, tốn một credit; người khác không xem được", async () => {
    const { send } = client();
    const res = await send("u1", "POST", "/api/studio/drafts", draftBody);
    expect(res.status).toBe(201);
    expect(res.body.draft).toMatchObject({ status: "valid", attempts: 1, mode: "variant", base: "mnk" });
    expect(JSON.parse(res.body.draft.spec).termination.rules[0].outcome).toBe("draw");
    expect(res.body.draft.check.info.cells).toBe(225);
    expect(await used()).toBe(1);
    expect((await send("u2", "GET", `/api/studio/drafts/${res.body.draft.id}`)).status).toBe(404);
    expect((await send("u2", "DELETE", `/api/studio/drafts/${res.body.draft.id}`)).status).toBe(404);
    expect((await send("u2", "POST", "/api/studio/jobs", { draftId: res.body.draft.id })).status).toBe(404);
  });

  it("lỗi của engine được gửi lại cho mô hình, tối đa hai lần sửa", async () => {
    const bad = variant([{ op: "replace", path: "/khong/co", value_json: "1" }]);
    const ai = fakeAi(bad, misere);
    const fixed = await client(ai.provider).send("u1", "POST", "/api/studio/drafts", draftBody);
    expect(fixed.body.draft).toMatchObject({ status: "valid", attempts: 2 });
    expect(ai.requests[1]!.messages.at(-1)!.content).toContain("engine_errors");

    const stubborn = fakeAi(bad);
    const failed = await client(stubborn.provider).send("u1", "POST", "/api/studio/drafts", draftBody);
    expect(failed.body.draft).toMatchObject({ status: "invalid", attempts: 3, spec: null });
    expect(failed.body.draft.check.errors[0].code).toBe("apply");
    expect(stubborn.requests).toHaveLength(3);
  });

  it("game mới: id do máy chủ đặt, bàn quá lớn bị engine từ chối", async () => {
    const huge = { ...mnk, parameters: mnk.parameters.map((p) => (p.name === "k" ? p : { ...p, default: 64 })) };
    const res = await client(fakeAi({ spec: huge, unsupported: ["xúc xắc"] }).provider).send("u1", "POST", "/api/studio/drafts", {
      ...draftBody,
      mode: "new",
      base: null,
    });
    expect(res.body.draft.status).toBe("invalid");
    expect(res.body.draft.check.errors[0].code).toBe("board");
    expect(res.body.draft.check.notes).toEqual(["xúc xắc"]);
    expect(JSON.parse(res.body.draft.spec).id).toMatch(/^u-/);
  });

  it("không gọi được AI thì hoàn credit và không để lại bản nháp", async () => {
    const { send } = client(fakeAi(new AiError("quota")).provider);
    const res = await send("u1", "POST", "/api/studio/drafts", draftBody);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("ai_failed");
    const state = await send("u1", "GET", "/api/studio");
    expect(state.body.drafts).toEqual([]);
    expect(state.body.credits.used).toBe(0);
    expect((await client(null).send("u1", "POST", "/api/studio/drafts", draftBody)).body.error.code).toBe("ai_unavailable");
  });

  it("hết credit, trần AI toàn hệ thống và đầu vào sai", async () => {
    const { send } = client();
    expect((await send("u1", "POST", "/api/studio/drafts", { ...draftBody, rules: "x".repeat(9000) })).status).toBe(422);
    expect((await send("u1", "POST", "/api/studio/drafts", { ...draftBody, base: "nope" })).body.error.code).toBe("bad_base");
    await env.DB.prepare("INSERT INTO game_master_studio_credits (user_id, day, used) VALUES ('u1', ?, ?)")
      .bind(Math.floor(Date.now() / 86_400_000), DAILY_CREDITS)
      .run();
    expect((await send("u1", "POST", "/api/studio/drafts", draftBody)).body.error.code).toBe("no_credits");
    await env.DB.prepare("INSERT INTO game_master_studio_ai_days (day, calls) VALUES (?, 100)").bind(Math.floor(Date.now() / 86_400_000)).run();
    expect((await send("u2", "POST", "/api/studio/drafts", draftBody)).body.error.code).toBe("ai_busy");
    expect(await used("u2")).toBe(0);
  });

  it("sửa tay rồi kiểm lại, không tốn credit", async () => {
    const { send } = client();
    const { body } = await send("u1", "POST", "/api/studio/drafts", draftBody);
    const path = `/api/studio/drafts/${body.draft.id}/spec`;
    const broken = await send("u1", "PUT", path, { spec: "{ not json" });
    expect(broken.body.draft).toMatchObject({ status: "invalid", spec: "{ not json" });
    expect((await send("u1", "POST", "/api/studio/jobs", { draftId: body.draft.id })).body.error.code).toBe("invalid_spec");
    expect((await send("u1", "PUT", path, { spec: JSON.stringify(mnk) })).body.draft.status).toBe("valid");
    expect(await used()).toBe(1);
  });
});

describe("hàng đợi đánh giá", () => {
  async function queued(send: ReturnType<typeof client>["send"]) {
    const { body } = await send("u1", "POST", "/api/studio/drafts", draftBody);
    return send("u1", "POST", "/api/studio/jobs", { draftId: body.draft.id });
  }

  it("xếp hàng, máy chạy nhận, nộp báo cáo một lần", async () => {
    const { send, runner } = client();
    const job = await queued(send);
    expect(job.status).toBe(201);
    expect(await used()).toBe(6);
    expect((await runner("claim", { worker: "a" }, "u1")).status).toBe(403);

    const claim = (await runner("claim", { worker: "a" })).body.job;
    expect(claim).toMatchObject({ id: job.body.job.id, cells: 225, players: 2 });
    expect((await runner("claim", { worker: "b" })).body.job).toBeNull();
    expect((await send("u1", "DELETE", `/api/studio/jobs/${claim.id}`)).body.error.code).toBe("running");
    expect((await runner("renew", { job: claim.id, lease: claim.lease })).status).toBe(200);
    expect((await runner("result", { job: claim.id, lease: "khac", report })).status).toBe(409);
    expect((await runner("result", { job: claim.id, lease: claim.lease, report: { ...report, extra: "bỏ" } })).status).toBe(200);
    expect((await runner("result", { job: claim.id, lease: claim.lease, report })).status).toBe(409);

    const done = (await send("u1", "GET", `/api/studio/jobs/${claim.id}`)).body.job;
    expect(done).toMatchObject({ status: "done", report });
    expect(done.report.extra).toBeUndefined();
    expect((await send("u2", "GET", `/api/studio/jobs/${claim.id}`)).status).toBe(404);
    const list = await send("boss", "GET", "/api/admin/studio/jobs");
    expect(list.body.jobs[0]).toMatchObject({ status: "done", worker: "a", userId: "u1" });
    expect((await send("u1", "GET", "/api/admin/studio/jobs")).status).toBe(403);
  });

  it("huỷ việc đang chờ và lỗi của máy chạy được hoàn credit; lỗi do spec thì không", async () => {
    const { send, runner } = client();
    const first = await queued(send);
    expect((await send("u1", "DELETE", `/api/studio/jobs/${first.body.job.id}`)).status).toBe(204);
    expect(await used()).toBe(1);

    await queued(send);
    let claim = (await runner("claim", { worker: "a" })).body.job;
    await runner("result", { job: claim.id, lease: claim.lease, error: "runner" });
    expect(await used()).toBe(2);

    await queued(send);
    claim = (await runner("claim", { worker: "a" })).body.job;
    await runner("result", { job: claim.id, lease: claim.lease, error: "timeout" });
    expect(await used()).toBe(8);
  });

  it("tối đa ba việc đang mở, từ chối thì không mất credit", async () => {
    const { send } = client();
    const { body } = await send("u1", "POST", "/api/studio/drafts", draftBody);
    for (let i = 0; i < 3; i++) expect((await send("u1", "POST", "/api/studio/jobs", { draftId: body.draft.id })).status).toBe(201);
    await env.DB.prepare("UPDATE game_master_studio_credits SET used = 1").run();
    const fourth = await send("u1", "POST", "/api/studio/jobs", { draftId: body.draft.id });
    expect(fourth.body.error.code).toBe("too_many_jobs");
    expect(await used()).toBe(1);
  });

  it("lượt giữ hết hạn: máy khác nhận lại; quá ba lần thì hỏng và hoàn credit", async () => {
    const { send, runner } = client();
    await queued(send);
    for (let i = 0; i < 3; i++) {
      expect((await runner("claim", { worker: `w${i}` })).body.job).not.toBeNull();
      await env.DB.prepare("UPDATE game_master_studio_jobs SET lease_until = 0").run();
    }
    expect((await runner("claim", { worker: "w3" })).body.job).toBeNull();
    expect((await send("u1", "GET", "/api/studio")).body.jobs[0]).toMatchObject({ status: "failed", error: "runner" });
    expect(await used()).toBe(1);
  });

  it("dọn: chuyển đổi bị đứt được hoàn credit; dữ liệu quá hạn bị xoá", async () => {
    const { send } = client();
    await queued(send);
    await env.DB.prepare("UPDATE game_master_studio_drafts SET status = 'converting', updated_at = 0").run();
    expect(await purgeStudio(env.DB)).toMatchObject({ stuck: 1, drafts: 0, jobs: 0 });
    expect(await used()).toBe(5);
    expect(await purgeStudio(env.DB, Date.now() + 40 * 86_400_000)).toMatchObject({ drafts: 1, jobs: 1 });
  });

  it("xuất dữ liệu có bản nháp và việc; xoá tài khoản xoá cả", async () => {
    const { send } = client();
    await queued(send);
    const data = (await send("u1", "POST", "/api/me/export")).body;
    expect(data.studioDrafts).toHaveLength(1);
    expect(data.studioJobs).toHaveLength(1);
    const me = (await send("u1", "GET", "/api/me")).body.user.displayName;
    expect((await send("u1", "DELETE", "/api/me", { confirm: me })).status).toBeLessThan(300);
    for (const t of ["studio_drafts", "studio_jobs", "studio_credits"]) {
      expect((await env.DB.prepare(`SELECT COUNT(*) AS n FROM game_master_${t}`).first<{ n: number }>())!.n).toBe(0);
    }
  });
});

describe("nhà cung cấp Workers AI", () => {
  it("gửi JSON Mode và đọc response dạng đối tượng hoặc chuỗi", async () => {
    const calls: unknown[] = [];
    let response: unknown = { a: 1 };
    const provider = workersAi({ run: async (model, input) => (calls.push({ model, input }), { response }) }, "@cf/test");
    const request = { messages: [], schema: { type: "object" }, maxTokens: 10 };
    expect(await provider.complete(request)).toEqual({ a: 1 });
    response = '```json\n{"b":2}\n```';
    expect(await provider.complete(request)).toEqual({ b: 2 });
    response = "không";
    await expect(provider.complete(request)).rejects.toThrow(AiError);
    expect(calls[0]).toMatchObject({ model: "@cf/test", input: { max_tokens: 10, response_format: { type: "json_schema" } } });
  });
});
