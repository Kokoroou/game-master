import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    test: {
      projects: [
        {
          plugins: [
            cloudflareTest({
              wrangler: { configPath: "./wrangler.toml" },
              // Không nối tới Cloudflare (binding AI): test và CI không cần thông tin đăng nhập.
              remoteBindings: false,
              miniflare: {
                // Không đặt tên BOT_DATA: mặc định test chạy như khi chưa có R2; test R2 tự gắn (test/bot-r2.test.ts).
                r2Buckets: ["TEST_BUCKET"],
                bindings: {
                  APP_ORIGIN: "https://game.kokoroou.com",
                  TEST_MIGRATIONS: migrations,
                },
              },
            }),
          ],
          test: {
            name: "workers",
            include: ["test/**/*.test.ts"],
            exclude: ["test/**/*.node.test.ts"],
            setupFiles: ["./test/apply-migrations.ts"],
          },
        },
        // Phần không phụ thuộc Cloudflare của API v1 chạy trong Node (ADR 0013, mục 10).
        {
          assetsInclude: ["**/*.wasm"],
          test: { name: "node", include: ["test/**/*.node.test.ts"], environment: "node" },
        },
      ],
    },
  };
});
