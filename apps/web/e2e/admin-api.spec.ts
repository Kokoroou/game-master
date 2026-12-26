import { expect, test } from './fixtures';

const DAY = 86_400_000;
const days = (calls: number, credits: number) =>
  Array.from({ length: 7 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 10) - i * DAY).toISOString().slice(0, 10), calls: i ? 0 : calls, credits: i ? 0 : credits }));
const defaults = { calls: 5000, credits: 1000 };

test.beforeEach(async ({ page }) => {
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 20, total: 0 } }));
});

test('mức dùng, sắp xếp, hạn mức riêng, thu hồi khoá và xoá phiên ở màn 320px', async ({ page }) => {
  const queries: URLSearchParams[] = [];
  const writes: { method: string; path: string; body: unknown }[] = [];
  let override = { calls: null as number | null, credits: null as number | null };
  let keys = [{ id: 'k1', name: 'Máy chủ', hint: 'WXYZ', createdAt: 1_700_000_000_000, lastUsedAt: null }];
  let sessions = [{ id: 's1-abcdefghijklmnopqrstuvw', gameId: 'mnk', ply: 4, terminal: false, createdAt: 1_700_000_000_000, expiresAt: 1_700_086_400_000 }];

  await page.route(/\/api\/admin\/api-usage(\?|$)/, (r) => {
    queries.push(new URL(r.request().url()).searchParams);
    return r.fulfill({
      json: {
        resetsAt: 1_700_000_000_000, defaults, system: { openSessions: 1, days: days(40, 7) }, page: 1, pageSize: 20, total: 1,
        items: [{ id: 'u1', displayName: 'An', emails: ['mot-dia-chi-thu-rat-dai@example.com'], isAdmin: true, keys: 1, openSessions: 1, calls: 40, credits: 7, limits: defaults, left: { calls: 4960, credits: 993 }, custom: false }],
      },
    });
  });
  await page.route('**/api/admin/users/u1/api', (r) =>
    r.fulfill({
      json: {
        user: { id: 'u1', displayName: 'An', isAdmin: true }, resetsAt: 1_700_000_000_000, defaults, override,
        limits: { calls: override.calls ?? 5000, credits: override.credits ?? 1000 }, days: days(40, 7), keys, sessions,
      },
    }),
  );
  await page.route(/\/api\/admin\/users\/u1\/api-(keys|sessions|quota)/, (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    writes.push({ method: req.method(), path, body: req.postDataJSON() as unknown });
    if (path.endsWith('api-quota')) {
      const b = req.postDataJSON() as { dailyCalls: number | null; dailyCredits: number | null };
      override = { calls: b.dailyCalls, credits: b.dailyCredits };
    } else if (path.includes('api-keys')) keys = [];
    else sessions = [];
    return r.fulfill({ json: { ok: true } });
  });
  const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/admin');
  await page.getByRole('tab', { name: 'API' }).click();
  const tiles = page.locator('.admin-tiles');
  await expect(tiles).toContainText('Lần gọi hôm nay40');
  await expect(tiles).toContainText('Credit hôm nay7');
  await expect(tiles).toContainText('Phiên đang mở1');
  await expect(page.getByRole('cell', { name: '4.960' })).toBeVisible();
  expect(await noScroll()).toBe(true);
  await page.getByLabel('Sắp xếp').selectOption('credits-asc');
  await expect.poll(() => queries.at(-1)?.get('sort')).toBe('credits');
  expect(queries.at(-1)!.get('order')).toBe('asc');

  await page.getByRole('button', { name: 'Xem API của An' }).click();
  await page.getByLabel('Lần gọi mỗi ngày').fill('100');
  await page.getByRole('button', { name: 'Lưu hạn mức' }).click();
  await expect(page.getByText('Đã lưu hạn mức.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Lần gọi hôm nay: 40/100, còn 60' })).toBeVisible();
  expect(writes.at(-1)).toEqual({ method: 'PUT', path: '/api/admin/users/u1/api-quota', body: { dailyCalls: 100, dailyCredits: null } });
  expect(await noScroll()).toBe(true);

  const revoke = page.getByRole('button', { name: 'Thu hồi khoá Máy chủ' });
  page.once('dialog', (d) => void d.dismiss());
  await revoke.click();
  expect(writes).toHaveLength(1);
  page.once('dialog', (d) => void d.accept());
  await revoke.click();
  await expect(page.getByText('Không có khoá nào.')).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: /^Xoá phiên s1-/ }).click();
  await expect(page.getByText('Không có phiên nào.')).toBeVisible();
  expect(writes.slice(1).map((w) => `${w.method} ${w.path}`)).toEqual([
    'DELETE /api/admin/users/u1/api-keys/k1',
    'DELETE /api/admin/users/u1/api-sessions/s1-abcdefghijklmnopqrstuvw',
  ]);
  expect(await noScroll()).toBe(true);
});

test('bản tiếng Anh: từ chi tiết người chơi mở phần API, nhãn nhật ký mới', async ({ page }) => {
  const user = { id: 'u1', displayName: 'An', avatarUrl: null, emails: [], createdAt: 1, lastActiveAt: null, gamesCount: 0, verifiedGamesCount: 0, ratings: [], ban: null };
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [user], page: 1, pageSize: 20, total: 1 } }));
  await page.route('**/api/admin/users/u1', (r) =>
    r.fulfill({
      json: {
        user: { ...user, isAdmin: false, activeSessions: 0, accounts: [] }, recentGames: [], recentMatches: [],
        audit: [{ id: 1, adminEmail: 'boss@example.com', action: 'api-quota.set', details: null, createdAt: 1 }],
      },
    }),
  );
  await page.route('**/api/admin/users/u1/api', (r) =>
    r.fulfill({
      json: { user: { id: 'u1', displayName: 'An', isAdmin: false }, resetsAt: 1, defaults, override: { calls: null, credits: null }, limits: defaults, days: days(0, 0), keys: [], sessions: [] },
    }),
  );
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/en/admin');
  await page.getByRole('button', { name: 'Details for An' }).click();
  await expect(page.getByText('Set API quota', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'API keys, sessions and quota' }).click();
  await expect(page.getByRole('heading', { name: 'API of An' })).toBeVisible();
  await expect(page.getByText('No keys.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
