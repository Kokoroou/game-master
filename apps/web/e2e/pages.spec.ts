import { expect, test } from './fixtures';

const PAGES = [
  { path: '/', lang: 'vi', heading: /Bot cho nhiều/ },
  { path: '/guide', lang: 'vi' },
  { path: '/en', lang: 'en', heading: /Bots for many/ },
  { path: '/en/guide', lang: 'en' },
  { path: '/developers', lang: 'vi' },
  { path: '/en/developers', lang: 'en' },
];

for (const { path, lang, heading } of PAGES) {
  test(`trang ${path} hiển thị`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.ok()).toBe(true);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    const h1 = page.getByRole('main').getByRole('heading', { level: 1 });
    await expect(h1).toBeVisible();
    if (heading) await expect(h1).toHaveText(heading);
  });
}

test('tìm game trong Hướng dẫn không cần gõ dấu', async ({ page }) => {
  await page.goto('/guide');
  const box = page.getByRole('searchbox', { name: 'Tìm game' });
  await box.fill('co vay');
  await expect(page.getByRole('main').getByRole('heading', { level: 3 })).toHaveText(['Cờ vây']);
  await box.fill('zzzz');
  await expect(page.getByRole('status')).toHaveText('Không có game nào khớp.');
});

test('trang chủ, Hướng dẫn và API không cuộn ngang trên màn hẹp', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  for (const path of ['/', '/developers', '/guide']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
});
