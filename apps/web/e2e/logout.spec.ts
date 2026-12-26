import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures';

const user = { id: 'u1', displayName: 'Quản Trị', handle: 'qt', avatarUrl: null, providers: ['google'], isAdmin: true };

/** Phiên giả dùng chung mọi tab: đăng xuất xong thì `/api/me` trả về chưa đăng nhập. */
async function fakeSession(context: BrowserContext) {
  const state = { signedIn: true };
  await context.route('**/api/me', (r) => r.fulfill({ json: { user: state.signedIn ? user : null } }));
  await context.route('**/api/auth/logout', (r) => {
    state.signedIn = false;
    return r.fulfill({ json: { ok: true } });
  });
  await context.route('**/api/admin/**', (r) =>
    state.signedIn
      ? r.fulfill({ json: { admin: { email: 'admin@example.com' }, items: [], page: 1, pageSize: 20, total: 0 } })
      : r.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: '' } } }),
  );
  return state;
}

async function signOutFromMenu(page: Page, en = false) {
  await page.getByRole('button', { name: en ? /^Me:/ : /^Tôi:/ }).click();
  await page.getByRole('button', { name: en ? 'Sign out' : 'Đăng xuất', exact: true }).click();
}

// `page.route` của fixture được ưu tiên hơn `context.route`, nên bỏ đi cho các đường dẫn giả ở đây.
test.beforeEach(async ({ page }) => {
  await page.unrouteAll();
});

for (const [from, home] of [
  ['/admin', '/'],
  ['/guide', '/'],
  ['/en/admin', '/en'],
  ['/en/guide', '/en'],
] as const) {
  test(`đăng xuất ở ${from} thì về trang chủ ${home}`, async ({ page, context }) => {
    await fakeSession(context);
    await page.goto(from);
    await signOutFromMenu(page, from.startsWith('/en'));
    await expect(page).toHaveURL(new RegExp(`:\\d+${home}$`));
    await expect(page.locator('.nav-signin')).toBeVisible();
  });
}

test('nút đăng xuất ở trang tài khoản đưa về trang chủ', async ({ page, context }) => {
  await fakeSession(context);
  await context.route('**/api/me/**', (r) => r.fulfill({ json: { sessions: [], games: 0, verifiedGames: 0, vsBot: { wins: 0, losses: 0, draws: 0 }, byGame: [] } }));
  await page.goto('/account');
  await page.getByRole('main').getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
});

test('tab khác cũng rời trang khi đăng xuất', async ({ page, context }) => {
  await fakeSession(context);
  await page.goto('/admin');
  await expect(page.getByRole('tab').first()).toBeVisible();
  const other = await context.newPage();
  await other.goto('/guide');
  await signOutFromMenu(other);
  await expect(other).toHaveURL(/:\d+\/$/);
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(page.locator('.nav-signin')).toBeVisible();
});

test('Back sau khi đăng xuất không hiện lại trang quản trị có dữ liệu', async ({ page, context }) => {
  await fakeSession(context);
  await page.goto('/guide');
  await page.goto('/admin');
  await expect(page.getByRole('tab').first()).toBeVisible();
  await signOutFromMenu(page);
  await expect(page).toHaveURL(/:\d+\/$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/guide$/);
  await expect(page.locator('.nav-signin')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Tôi:/ })).toHaveCount(0);
});
