import { expect, test } from './fixtures';

// Hai ngôn ngữ phải cùng bố cục: rộng thì liên kết ở bên phải, cùng hàng với câu giới thiệu; hẹp thì ở dưới.
for (const [width, sideBySide] of [
  [1440, true],
  [1100, true],
  [390, false],
] as const) {
  test(`chân trang tiếng Việt và tiếng Anh cùng bố cục ở ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/', '/en', '/guide', '/en/guide']) {
      await page.goto(path);
      const footer = page.getByRole('contentinfo');
      const text = (await footer.locator('p').boundingBox())!;
      const nav = (await footer.getByRole('navigation').boundingBox())!;
      if (sideBySide) {
        expect(nav.x, path).toBeGreaterThanOrEqual(text.x + text.width);
        expect(Math.abs(nav.y - text.y), path).toBeLessThan(2);
      } else expect(nav.y, path).toBeGreaterThanOrEqual(text.y + text.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
    }
  });
}
