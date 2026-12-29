import { test as base, expect } from '@playwright/test';

const USER = { id: 'e2e-user', displayName: 'Người thử', handle: 'e2e', avatarUrl: null, providers: ['google'] };

/** Phản hồi giả cho các `/api/*` mà trang gọi; khoá là "METHOD đường-dẫn". */
const API: Record<string, unknown> = {
  'GET /api/me': { user: USER },
  'GET /api/config/bots': { config: { games: {} } },
  'GET /api/me/sessions': { sessions: [] },
  'GET /api/archive': { games: [], ttlDays: 7 },
  'GET /api/me/stats': { games: 0, verifiedGames: 0, vsBot: { wins: 0, losses: 0, draws: 0 }, byGame: [] },
  'GET /api/me/api-usage': {
    limits: { calls: 5000, credits: 1000 },
    resetsAt: Date.UTC(2026, 11, 24),
    days: [{ date: '2026-12-23', calls: 0, credits: 0 }],
  },
  'GET /api/me/api-sessions': { sessions: [], maxSessions: 10 },
  'POST /api/archive': { id: 'e2e-game', notation: '', createdAt: 0, expiresAt: Date.now() + 7 * 86_400_000 },
};

/**
 * `page` đã giả lập API (không cần backend) và ghi lại lỗi JavaScript; test hỏng nếu trang ném lỗi hoặc gọi
 * một API chưa được giả lập.
 */
export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (e) => problems.push(e.message));
      await page.route('**/api/**', (route) => {
        const req = route.request();
        const key = `${req.method()} ${new URL(req.url()).pathname}`;
        if (key in API) return route.fulfill({ json: API[key] });
        problems.push(`API chưa giả lập: ${key}`);
        return route.fulfill({ status: 404, json: { error: { code: 'not_found' } } });
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Đặt tốc độ ván "Tức thì": test kiểm luật và lượt, không chờ hoạt ảnh. */
export async function instantPlay(page: import('@playwright/test').Page) {
  await page.addInitScript(() => localStorage.setItem('gm.play.v2', JSON.stringify({ speed: 'instant' })));
}
