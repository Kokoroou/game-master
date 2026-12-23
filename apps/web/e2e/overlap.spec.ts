import { expect, test } from './fixtures';

test('cơ chế chung: vào từ phả hệ và danh sách hướng dẫn', async ({ page }) => {
  for (const [from, link, heading] of [
    ['/guide/tree', 'Xem game nào chung cơ chế chơi', 'Game chung cơ chế'],
    ['/en/guide', 'See which games share mechanics', 'Shared mechanics'],
  ] as const) {
    await page.goto(from);
    await page.getByRole('main').getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
  }
});

test('cơ chế chung: 320px chỉ cuộn trong khung bảng (vi, en)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  for (const path of ['/guide/overlap', '/en/guide/overlap']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(await page.locator('.ov-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  }
});
