import { expect, test } from './fixtures';

const overview = {
  users: { total: 1234, new: { today: 2, week: 15, month: 60 }, active: { today: 7, week: 41 } },
  games: [
    { gameId: 'nine-mens-morris', saved: { today: 3, week: 12, month: 30 }, online: { week: 0, month: 0 } },
    { gameId: 'mnk', saved: { today: 0, week: 4, month: 9 }, online: { week: 0, month: 0 } },
  ],
  api: { days: [{ date: '2026-12-23', calls: 4021, credits: 1001 }], openSessions: 2 },
  quota: { used: 4, near: 1, exhausted: 2 },
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 20, total: 0 } }));
  await page.route('**/api/admin/overview', (r) => r.fulfill({ json: overview }));
  await page.setViewportSize({ width: 320, height: 700 });
});

for (const [path, tab, lines] of [
  ['/admin', 'Tổng quan', ['Phiên đang mở: 2.', 'Hạn mức API hôm nay: 4 tài khoản đã dùng, 1 từ 80% trở lên, 2 đã hết.']],
  ['/en/admin', 'Overview', ['Open sessions: 2.', 'API quota today: 4 accounts used it, 1 at 80% or more, 2 used up.']],
] as const) {
  test(`tab tổng quan của ${path} không cuộn ngang ở màn 320px`, async ({ page }) => {
    await page.goto(path);
    await page.getByRole('tab', { name: tab }).click();
    for (const line of lines) await expect(page.getByText(line)).toBeVisible();
    // Số liệu vẽ thành biểu đồ; bảng đầy đủ gập bên dưới.
    await expect(page.getByText(path === '/admin' ? '1.234' : '1,234', { exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: /(Cờ Mill|Nine Men's Morris): 12/ })).toBeVisible();
    await page.getByText(path === '/admin' ? 'Bảng số liệu' : 'Data table').first().click();
    await expect(page.getByRole('rowheader', { name: "Cờ Mill" }).or(page.getByRole('rowheader', { name: "Nine Men's Morris" }))).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('lỗi máy chủ hiện thành thông báo', async ({ page }) => {
  await page.route('**/api/admin/overview', (r) => r.fulfill({ status: 500, json: { error: { code: 'internal_error', message: 'Lỗi máy chủ.' } } }));
  await page.goto('/admin');
  await page.getByRole('tab', { name: 'Tổng quan' }).click();
  await expect(page.getByRole('alert')).toContainText('Lỗi máy chủ.');
});
