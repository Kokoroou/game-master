import { expect, test } from './fixtures';

const PAGES = [
  { path: '/', lang: 'vi', heading: /Đặt quân\./ },
  { path: '/guide', lang: 'vi' },
  { path: '/en', lang: 'en', heading: /Place a piece\./ },
  { path: '/en/guide', lang: 'en' },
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
