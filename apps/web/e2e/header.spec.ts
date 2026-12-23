import { expect, test } from '@playwright/test';

const user = { id: 'u1', displayName: 'Nguyễn Thị Phương Thảo Quỳnh Anh', handle: 'thao', avatarUrl: null };

for (const width of [320, 768, 900]) {
  test(`thanh trên không cuộn ngang với tên dài ở ${width}px`, async ({ page }) => {
    await page.route('**/api/me', (route) => route.fulfill({ json: { user } }));
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/guide');
    await expect(page.locator('.user-btn')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}
