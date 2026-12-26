import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const SECRET = `gmk_${'a1B2'.repeat(10)}x7Q`;

interface Key {
  id: string;
  name: string;
  hint: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** `/api/me/api-keys` giả có trạng thái, đúng hợp đồng trong docs/api/openapi.yaml. */
async function fakeKeys(page: Page, initial: Key[] = []) {
  const state = { keys: [...initial], calls: [] as string[] };
  await page.route(/\/api\/me\/api-keys(\/[^/]*)?$/, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    state.calls.push(`${req.method()} ${path}`);
    if (req.method() === 'GET') return route.fulfill({ json: { apiKeys: state.keys } });
    if (req.method() === 'DELETE') {
      state.keys = state.keys.filter((k) => !path.endsWith(`/${k.id}`));
      return route.fulfill({ status: 204 });
    }
    if (req.method() === 'PATCH') {
      const found = state.keys.find((k) => path.endsWith(`/${k.id}`))!;
      found.name = (req.postDataJSON() as { name: string }).name.trim();
      return route.fulfill({ json: { apiKey: found } });
    }
    if (state.keys.length >= 5) return route.fulfill({ status: 409, json: { error: { code: 'too_many_api_keys', message: 'Tối đa 5.' } } });
    const { name } = req.postDataJSON() as { name: string };
    const apiKey = { id: `k${state.keys.length + 1}`, name, hint: SECRET.slice(-4), createdAt: Date.UTC(2026, 11, 22), lastUsedAt: null };
    state.keys.unshift(apiKey);
    return route.fulfill({ status: 201, json: { apiKey, key: SECRET } });
  });
  return state;
}

const key = (n: number): Key => ({ id: `old${n}`, name: `Khoá ${n}`, hint: `h${n}h${n}`, createdAt: 0, lastUsedAt: null });

test('từ /account: tạo khoá, sao chép, khoá chỉ hiện một lần, thu hồi có xác nhận', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const state = await fakeKeys(page);
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));

  await page.goto('/account');
  await page.getByRole('link', { name: 'Quản lý khoá API' }).click();
  await expect(page).toHaveURL(/\/account\/api-keys\/?$/);
  await expect(page.getByText('Chưa có khoá nào.')).toBeVisible();

  await page.getByLabel('Tên khoá').fill('  Máy chủ thử  ');
  await page.getByRole('button', { name: 'Tạo khoá' }).click();
  await expect(page.getByText(SECRET)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Khoá mới: Máy chủ thử' })).toBeVisible();

  await page.getByRole('button', { name: 'Sao chép' }).click();
  await expect(page.getByText('Đã sao chép khoá.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SECRET);
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href]));
  expect(stored).not.toContain(SECRET);
  expect(logs.join('\n')).not.toContain(SECRET);

  await page.reload();
  await expect(page.getByText('Máy chủ thử')).toBeVisible();
  await expect(page.getByText(SECRET)).toHaveCount(0);

  const revoke = page.getByRole('button', { name: 'Thu hồi khoá Máy chủ thử' });
  page.once('dialog', (d) => void d.dismiss());
  await revoke.click();
  await expect(revoke).toBeVisible();
  expect(state.calls.filter((c) => c.startsWith('DELETE'))).toEqual([]);

  page.once('dialog', (d) => void d.accept());
  await revoke.click();
  await expect(page.getByText('Đã thu hồi khoá Máy chủ thử.')).toBeVisible();
  await expect(page.getByText('Chưa có khoá nào.')).toBeVisible();
});

test('đủ 5 khoá thì không tạo thêm được', async ({ page }) => {
  await fakeKeys(page, [1, 2, 3, 4, 5].map(key));
  await page.goto('/en/account/api-keys');
  await expect(page.getByRole('heading', { name: 'Your keys (5/5)' })).toBeVisible();
  await page.getByLabel('Key name').fill('Sixth');
  await expect(page.getByRole('button', { name: 'Create key' })).toBeDisabled();
  await expect(page.getByText('You already have 5 keys.')).toBeVisible();
});

test('máy chủ báo đã đủ khoá (tạo ở tab khác): hiện lỗi và tải lại danh sách', async ({ page }) => {
  const state = await fakeKeys(page, [1, 2, 3, 4].map(key));
  await page.goto('/en/account/api-keys');
  await expect(page.getByRole('heading', { name: 'Your keys (4/5)' })).toBeVisible();
  state.keys.push(key(5));
  await page.getByLabel('Key name').fill('Sixth');
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByText('Each account can have up to 5 keys.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your keys (5/5)' })).toBeVisible();
});

test('đổi tên khoá, lần dùng gần nhất và liên kết tới hướng dẫn', async ({ page }) => {
  const state = await fakeKeys(page, [{ ...key(1), lastUsedAt: Date.UTC(2026, 11, 22, 5) }, key(2)]);
  await page.goto('/account/api-keys');
  await expect(page.getByRole('link', { name: 'Hướng dẫn tích hợp API' })).toHaveAttribute('href', '/developers');
  await expect(page.getByText(/Dùng lần cuối .*22\/12/)).toBeVisible();
  await expect(page.getByText('Chưa dùng', { exact: true })).toBeVisible();

  const rename = page.getByRole('button', { name: 'Đổi tên khoá Khoá 1' });
  await rename.click();
  await page.getByLabel('Tên mới cho Khoá 1').press('Escape');
  await expect(rename).toBeFocused();
  expect(state.calls.filter((c) => c.startsWith('PATCH'))).toEqual([]);

  await rename.click();
  await page.getByLabel('Tên mới cho Khoá 1').fill('  Máy chủ chính  ');
  await page.getByRole('button', { name: 'Lưu' }).click();
  await expect(page.getByText('Đã đổi tên thành Máy chủ chính.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Đổi tên khoá Máy chủ chính' })).toBeFocused();
  expect(state.calls).toContain('PATCH /api/me/api-keys/old1');
});

test('mức dùng, phiên ván và xoá phiên; không cuộn ngang ở 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await fakeKeys(page, [{ ...key(1), name: 'x'.repeat(40) }]);
  await page.route('**/api/me/api-usage', (route) =>
    route.fulfill({
      json: {
        limits: { calls: 5000, credits: 1000 },
        resetsAt: Date.UTC(2026, 11, 24),
        days: [
          { date: '2026-12-23', calls: 1234, credits: 70 },
          { date: '2026-12-22', calls: 5, credits: 0 },
        ],
      },
    }),
  );
  const id = 'abcdef0123456789';
  const deleted: string[] = [];
  await page.route(/\/api\/me\/api-sessions(\/[^/]*)?$/, (route) => {
    if (route.request().method() === 'DELETE') {
      deleted.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 204 });
    }
    const session = { id, gameId: 'nine-mens-morris', ply: 12, terminal: true, createdAt: 0, expiresAt: Date.UTC(2026, 11, 24) };
    return route.fulfill({ json: { sessions: [session], maxSessions: 10 } });
  });

  await page.goto('/en/account/api-keys');
  await expect(page.getByRole('link', { name: 'API integration guide' })).toHaveAttribute('href', '/en/developers');
  const stats = page.locator('.usage-stats');
  await expect(stats).toContainText('930 / 1,000');
  await expect(stats).toContainText('1,234 / 5,000');
  await expect(stats).toContainText('1 / 10');
  await expect(page.getByRole('row', { name: /12\/22\/2026/ })).toContainText('5');
  await expect(page.getByText('12 moves')).toContainText('finished');

  const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await noScroll()).toBe(0);
  await page.getByRole('button', { name: `Rename key ${'x'.repeat(40)}` }).click();
  expect(await noScroll()).toBe(0);

  const remove = page.getByRole('button', { name: "Delete session Nine Men's Morris abcdef" });
  page.once('dialog', (d) => void d.dismiss());
  await remove.click();
  expect(deleted).toEqual([]);
  page.once('dialog', (d) => void d.accept());
  await remove.click();
  await expect(page.getByText('Session abcdef deleted.')).toBeVisible();
  await expect(page.getByText('No open sessions.')).toBeVisible();
  await expect(stats).toContainText('0 / 10');
  expect(deleted).toEqual([`/api/me/api-sessions/${id}`]);
});

test('không tải được mức dùng: báo lỗi, thử lại được', async ({ page }) => {
  await fakeKeys(page);
  let fail = true;
  await page.route('**/api/me/api-sessions', (route) =>
    fail
      ? route.fulfill({ status: 500, json: { error: { code: 'internal_error', message: 'Lỗi máy chủ.' } } })
      : route.fulfill({ json: { sessions: [], maxSessions: 10 } }),
  );
  await page.goto('/account/api-keys');
  await expect(page.getByRole('alert')).toHaveText('Lỗi máy chủ.');
  fail = false;
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(page.getByText('Không có phiên nào đang mở.')).toBeVisible();
});
