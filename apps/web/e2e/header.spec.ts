import { expect, test } from '@playwright/test';
import { test as mocked } from './fixtures';

const user = { id: 'u1', displayName: 'Nguyễn Thị Phương Thảo Quỳnh Anh', handle: 'thao', avatarUrl: null, providers: ['google'] };

for (const width of [320, 768, 900]) {
  test(`khung điều hướng không cuộn ngang với tên dài ở ${width}px`, async ({ page }) => {
    await page.route('**/api/me', (route) => route.fulfill({ json: { user } }));
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/guide', '/']) {
      await page.goto(path);
      await expect(page.locator('.user-btn')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
  });
}

test('màn rộng: thanh bên; mục Quản trị chỉ hiện với quản trị viên', async ({ page }) => {
  let isAdmin = false;
  await page.route('**/api/me', (route) => route.fulfill({ json: { user: { ...user, isAdmin } } }));
  await page.goto('/guide');
  const nav = page.getByRole('navigation', { name: 'Chính' });
  await expect(nav.getByRole('button', { name: `Tôi: ${user.displayName}` })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Luật' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Quản trị' })).toHaveCount(0);
  const box = (await nav.boundingBox())!;
  expect(box.width).toBeLessThan(100);

  isAdmin = true;
  await page.reload();
  await expect(nav.getByRole('link', { name: 'Quản trị' })).toHaveAttribute('href', '/admin');
  // Menu mở ra trong màn hình, đóng bằng Escape và trả focus về nút.
  const me = nav.getByRole('button', { name: /^Tôi/ });
  await me.click();
  await expect(nav.getByRole('button', { name: 'Đăng xuất' })).toBeInViewport({ ratio: 1 });
  await expect(nav.getByRole('link', { name: 'Tài khoản' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(nav.getByRole('button', { name: 'Đăng xuất' })).toBeHidden();
  await expect(me).toBeFocused();
});

test('màn hẹp: thanh đáy đủ mục, không che chân trang; Quản trị nằm trong menu', async ({ page }) => {
  await page.route('**/api/me', (route) => route.fulfill({ json: { user: { ...user, isAdmin: true } } }));
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto('/en/guide');
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const name of ['Play', 'Rules', 'Studio', 'API']) await expect(nav.getByRole('link', { name, exact: true })).toBeInViewport({ ratio: 1 });
  await expect(nav.getByRole('link', { name: 'Admin' })).toBeHidden();
  await nav.getByRole('button', { name: /^Me/ }).click();
  await expect(nav.getByRole('link', { name: 'Admin' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');

  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const last = (await page.getByRole('contentinfo').getByRole('link').last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual((await nav.boundingBox())!.y);
});

mocked('mục Đã lưu mở sẵn danh sách ván đã lưu, cả khi đang ở trang Chơi', async ({ page }) => {
  await page.goto('/guide');
  const saved = page.getByRole('navigation', { name: 'Chính' }).getByRole('link', { name: 'Đã lưu' });
  await saved.click();
  const toggle = page.getByRole('main').getByRole('button', { name: /^Ván đã lưu/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page).toHaveURL('/play');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await saved.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});
