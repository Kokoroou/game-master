import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { accountSummary } from "./admin/access";
import { heartbeat } from "./admin/botStore";
import { errorCode, purgeErrors, recordError } from "./admin/errorLog";
import { ApiError } from "./errors";
import { defaultProviders } from "./oauth/registry";
import type { ProviderRegistry } from "./oauth/types";
import { DEFAULT_RATE_LIMITS, rateLimit, type RateLimits } from "./rate-limit";
import type { verifyRecord } from "./verify";
import { archiveRoutes, purgeExpired } from "./routes/archive";
import { accountRoutes } from "./routes/account";
import { apiKeyRoutes } from "./routes/api-keys";
import { apiSessionRoutes, apiUsageRoutes } from "./routes/api-usage";
import { adminRoutes } from "./routes/admin";
import { authRoutes } from "./routes/auth";
import { botRatingsRoutes } from "./routes/bot-ratings";
import { botLotsRoutes } from "./routes/bot-lots";
import { configRoutes } from "./routes/config";
import { gameRoutes } from "./routes/games";
import { studioRoutes } from "./routes/studio";
import { studioRunnerRoutes } from "./routes/studio-runner";
import type { AiFactory } from "./studio/ai";
import { purgeStudio } from "./studio/store";
import { matchRoutes } from "./routes/matches";
import { MAX_REQUEST_BODY_BYTES } from "./limits";
import { ratingRoutes } from "./routes/ratings";
import { routeTemplate } from "./route-template";
import { loadSession, requireSameOrigin } from "./session";
import type { AppEnv, Bindings } from "./types";
import { handleV1, purgeV1 } from "./v1/adapters/cloudflare";

export interface AppOptions {
  providers?: ProviderRegistry;
  verify?: typeof verifyRecord;
  /** Nhà cung cấp AI của Studio (test tiêm bản giả; mặc định Workers AI qua binding `AI`). */
  ai?: AiFactory;
  /** Ghi đè ngưỡng giới hạn tần suất của từng nhóm route. */
  rateLimits?: Partial<RateLimits>;
  /** Đồng hồ của bộ giới hạn tần suất (test dùng để cố định cửa sổ). */
  now?: () => number;
}

export function createApp(options: AppOptions = {}): Hono<AppEnv> {
  const registry = options.providers ?? defaultProviders;
  const app = new Hono<AppEnv>();

  app.use("*", secureHeaders());
  app.use("/api/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });
  // API tích hợp xác thực bằng khoá và có hạn mức riêng: đặt trước để không đọc cookie, không kiểm Origin.
  app.all("/api/v1/*", (c) => handleV1(c.req.raw, c.env.DB));
  app.route("/api/admin/bot-ratings", botRatingsRoutes);
  app.route("/api/admin/bot-lots", botLotsRoutes);
  app.route("/api/admin/studio-runner", studioRunnerRoutes);
  app.use("/api/*", requireSameOrigin);
  // Chặn body lớn trước khi route đọc cả body vào bộ nhớ (c.req.text()); từng route vẫn có giới hạn riêng nhỏ hơn.
  app.use(
    "/api/*",
    bodyLimit({
      maxSize: MAX_REQUEST_BODY_BYTES,
      onError: () => {
        throw new ApiError(413, "too_large", "Dữ liệu gửi lên quá lớn.");
      },
    }),
  );
  app.use("/api/*", loadSession);
  app.use("/api/*", rateLimit({ ...DEFAULT_RATE_LIMITS, ...options.rateLimits }, options.now));

  app.route("/api/auth", authRoutes(registry));
  app.route("/api/games", gameRoutes(options.verify));
  app.route("/api/ratings", ratingRoutes);
  app.route("/api/matches", matchRoutes);
  app.route("/api/studio", studioRoutes(options.ai));
  app.route("/api/archive", archiveRoutes);
  app.route("/api/me/api-keys", apiKeyRoutes);
  app.route("/api/me/api-usage", apiUsageRoutes);
  app.route("/api/me/api-sessions", apiSessionRoutes);
  app.route("/api/me", accountRoutes);
  app.route("/api/config", configRoutes);
  app.route("/api/admin", adminRoutes);

  app.get("/api/me", async (c) => {
    const auth = c.get("auth");
    if (!auth) return c.json({ user: null });
    const { providers, isAdmin } = await accountSummary(c.env, auth.id);
    return c.json({
      user: {
        id: auth.id,
        displayName: auth.displayName,
        handle: auth.handle,
        avatarUrl: auth.avatarUrl,
        providers,
        isAdmin,
      },
    });
  });

  app.notFound((c) => c.json({ error: { code: "not_found", message: "Không tìm thấy." } }, 404));
  app.onError(async (err, c) => {
    if (err instanceof ApiError) {
      if (err.status >= 500) await recordError(c.env.DB, { source: "http", route: routeTemplate(c), code: err.code, status: err.status });
      return c.json({ error: { code: err.code, message: err.message } }, err.status);
    }
    console.error(err);
    await recordError(c.env.DB, { source: "http", route: routeTemplate(c), code: errorCode(err), status: 500 });
    return c.json({ error: { code: "internal_error", message: "Lỗi máy chủ." } }, 500);
  });

  return app;
}

const app = createApp();

export default {
  fetch: app.fetch,
  // Cron Trigger (wrangler.toml `[triggers]`): xoá lịch sử ván quá 7 ngày (kết quả giữ trong sổ), phiên hết hạn, bộ đếm tần suất cũ,
  // phiên ván và hạn mức cũ của API tích hợp (ADR 0013), sổ lỗi quá 30 ngày.
  scheduled(_controller, env, ctx) {
    // Việc hỏng được đếm vào sổ lỗi rồi ném lại để Cloudflare vẫn thấy lần chạy thất bại.
    const job = (name: string, work: Promise<unknown>) =>
      ctx.waitUntil(
        work.then(
          (n) => console.log(name, JSON.stringify(n)),
          async (err: unknown) => {
            await recordError(env.DB, { source: "cron", route: name, code: errorCode(err), status: 0 });
            throw err;
          },
        ),
      );
    job("purge", purgeExpired(env.DB));
    job("purge v1", purgeV1(env.DB));
    job("purge errors", purgeErrors(env.DB));
    job("purge studio", purgeStudio(env.DB));
    if (env.BOT_DATA) job("bot data", heartbeat(env.DB, env.BOT_DATA, Date.now()));
  },
} satisfies ExportedHandler<Bindings>;
