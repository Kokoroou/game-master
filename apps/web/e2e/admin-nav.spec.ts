import { expect, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 20, total: 0 } }));
  await page.route('**/api/admin/lots', (r) => r.fulfill({ json: { now: 0, campaigns: [], scales: [], open: [], recent: [] } }));
  const none = { games: {} };
  await page.route('**/api/admin/bots', (r) =>
    r.fulfill({ json: { config: none, updatedAt: null, defaults: none, stats: {}, sampledGames: 0, unverifiedGames: 0, ratings: null } }),
  );
  await page.route(/\/api\/admin\/audit(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 30, total: 0, actors: [], actions: [] } }));
});

test('mục là liên kết theo nhóm; bàn phím, Back và tải lại giữ đúng mục', async ({ page }) => {
  await page.goto('/admin');
  const users = page.getByRole('tab', { name: 'Người chơi' });
  const audit = page.getByRole('tab', { name: 'Nhật ký' });
  await expect(users).toHaveAttribute('aria-selected', 'true');
  await expect(users).toHaveAccessibleDescription('Tài khoản');
  await expect(audit).toHaveAccessibleDescription('Hệ thống');
  await expect(audit).toHaveAttribute('href', '#audit');

  await users.press('End');
  await expect(page).toHaveURL(/#audit$/);
  await expect(audit).toBeFocused();
  await audit.press('ArrowRight');
  await expect(users).toBeFocused();
  await page.getByRole('tab', { name: 'Bot' }).press(' ');
  await expect(page).toHaveURL(/#bots$/);

  await page.goBack();
  await expect(users).toHaveAttribute('aria-selected', 'true');
  await page.goForward();
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Bot' })).toHaveAttribute('aria-selected', 'true');
});

test('chưa đăng nhập: link đăng nhập nhớ mục đang mở', async ({ page }) => {
  await page.route('**/api/admin/me', (r) => r.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: '' } } }));
  await page.goto('/admin#bots/ratings');
  await expect(page.getByRole('alert').getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute('href', '/login?next=%2Fadmin%23bots%2Fratings');
});

for (const path of ['/admin', '/en/admin']) {
  test(`thanh mục của ${path} không làm cuộn ngang ở màn 320px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(path);
    await expect(page.getByRole('tab')).toHaveCount(7);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
