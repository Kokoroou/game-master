/// <reference types="node" />
import { defineConfig, devices } from '@playwright/test';

// E2E chạy trên bản build tĩnh (`astro preview` phục vụ dist/); chạy `npm run build` trước. API được giả lập bằng
// `page.route` (e2e/fixtures.ts) nên không cần Worker.
const PORT = 4329;
// Chỉ đặt khi máy đã có Chromium không khớp bản của @playwright/test; CI không đặt.
const executablePath = process.env['PW_CHROMIUM_PATH'];

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    screenshot: 'only-on-failure',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // --ignore-lock: luôn chạy ở tiền cảnh (Astro tự chuyển preview xuống nền khi chạy trong công cụ AI).
    command: `npx astro preview --ignore-lock --host 127.0.0.1 --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
  },
});
