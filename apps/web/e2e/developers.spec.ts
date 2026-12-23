import { expect, test } from './fixtures';

for (const { path, toc, errors } of [
  { path: '/developers', toc: 'Mục lục', errors: 'Bảng mã lỗi' },
  { path: '/en/developers', toc: 'Contents', errors: 'Table of error codes' },
]) {
  test(`${path}: mục lục, tra cứu endpoint và bảng lỗi`, async ({ page }) => {
    await page.goto(path);
    const main = page.getByRole('main');
    await expect(main.getByRole('region', { name: errors }).getByText('too_many_sessions')).toBeVisible();
    await expect(main.getByRole('heading', { name: 'POST /api/v1/sessions/{id}/suggest' })).toBeVisible();
    await expect(main.locator('time[datetime="2026-12-22"]')).toBeVisible();

    const nav = main.getByRole('navigation', { name: toc }).filter({ visible: true });
    await nav.getByRole('link', { name: 'DELETE /api/v1/sessions/{id}' }).click();
    await expect(page).toHaveURL(/#op-deleteSession$/);
    await expect(main.getByRole('heading', { name: 'DELETE /api/v1/sessions/{id}' })).toBeInViewport();
  });

  test(`${path}: không cuộn ngang ở 320px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(path);
    // Mở cả mục lục thu gọn: tên endpoint dài cũng không được làm trang cuộn ngang.
    await page.getByRole('main').locator('summary').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

test('trang tiếng Anh không còn câu tiếng Việt trong phần tra cứu', async ({ page }) => {
  await page.goto('/en/developers');
  await expect(page.getByRole('main').locator('[lang="vi"]')).toHaveCount(0);
});
