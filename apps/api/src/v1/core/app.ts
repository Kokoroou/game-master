import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { sha256Hex } from "../../crypto";
import { routeTemplate } from "../../route-template";
import type { Ports } from "../ports";
import { V1Error } from "./errors";
import { dailyLimits, DAY_MS, MAX_BODY_BYTES } from "./limits";
import { CreateSchema, MovesSchema, readBody, RewindSchema, SuggestSchema } from "./schemas";
import { sessionService, type Caller } from "./sessions";

type Env = { Variables: { caller: Caller } };

const KEY = /^Bearer +(gmk_[A-Za-z0-9_-]{43})$/i;

/** `/api/v1` (ADR 0013). Chỉ dùng Web API chuẩn; mọi thứ của nền tảng đi qua `ports`. */
export function createV1App(ports: Ports): Hono<Env> {
  const app = new Hono<Env>().basePath("/api/v1");
  const service = sessionService(ports);

  app.use("*", authenticate(ports));
  app.use(
    "*",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: () => {
        throw new V1Error(413, "too_large", "Dữ liệu gửi lên quá lớn.");
      },
    }),
  );

  app.get("/games", (c) => c.json({ games: ports.engine.games() }));
  app.get("/games/:id/bots", (c) => c.json(service.bots(c.req.param("id"))));
  app.get("/sessions", async (c) => c.json(await service.list(c.var.caller)));
  app.post("/sessions", async (c) => c.json(await service.create(c.var.caller, await readBody(c.req, CreateSchema)), 201));
  app.get("/sessions/:id", async (c) => c.json(await service.read(c.var.caller, c.req.param("id"))));
  app.delete("/sessions/:id", async (c) => {
    await service.remove(c.var.caller, c.req.param("id"));
    return c.body(null, 204);
  });
  app.post("/sessions/:id/legal-moves", async (c) =>
    c.json(await service.legalMoves(c.var.caller, c.req.param("id"), await readBody(c.req, MovesSchema))),
  );
  app.post("/sessions/:id/suggest", async (c) =>
    c.json(await service.suggest(c.var.caller, c.req.param("id"), await readBody(c.req, SuggestSchema))),
  );
  app.post("/sessions/:id/rewind", async (c) =>
    c.json(await service.rewind(c.var.caller, c.req.param("id"), await readBody(c.req, RewindSchema))),
  );

  app.notFound((c) => c.json({ error: { code: "not_found", message: "Không tìm thấy." } }, 404));
  app.onError(async (err, c) => {
    if (err instanceof V1Error) {
      if (err.status === 429) c.header("Retry-After", String(secondsToReset(ports.clock.now())));
      return c.json({ error: { code: err.code, message: err.message, ...err.extra } }, err.status);
    }
    console.error(err);
    await ports.reportError?.(routeTemplate(c), err);
    return c.json({ error: { code: "internal_error", message: "Lỗi máy chủ." } }, 500);
  });
  return app;
}

const secondsToReset = (now: number) => Math.ceil((DAY_MS - (now % DAY_MS)) / 1000);

/** Tra khoá theo mã băm rồi đếm lần gọi. Khoá chỉ nhận qua `Authorization`; cookie không có tác dụng. */
function authenticate(ports: Ports): MiddlewareHandler<Env> {
  return async (c, next) => {
    const key = KEY.exec(c.req.header("Authorization") ?? "")?.[1];
    const keyHash = key ? await sha256Hex(key) : "";
    const owner = key ? await ports.keys.findOwner(keyHash) : null;
    if (!owner) throw new V1Error(401, "invalid_api_key", "Thiếu khoá API hoặc khoá không hợp lệ.");
    if (owner.locked) throw new V1Error(403, "account_locked", "Tài khoản đã bị khoá.");

    const now = ports.clock.now();
    await ports.keys.markUsed(keyHash, now);
    const limits = dailyLimits(owner.quota);
    const usage = await ports.usage.countCall(owner.userId, Math.floor(now / DAY_MS), limits.calls);
    c.header("RateLimit-Limit", String(limits.calls));
    c.header("RateLimit-Remaining", String(usage ? limits.calls - usage.calls : 0));
    c.header("RateLimit-Reset", String(secondsToReset(now)));
    if (!usage) throw new V1Error(429, "rate_limited", "Đã hết hạn mức.");
    c.set("caller", { userId: owner.userId, creditsUsed: usage.credits, creditLimit: limits.credits });
    await next();
  };
}
