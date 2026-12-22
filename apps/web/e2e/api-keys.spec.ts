import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const SECRET = `gmk_${'a1B2'.repeat(10)}x7Q`;

interface Key {
  id: string;
  name: string;
  hint: string;
  createdAt: number;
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
    if (state.keys.length >= 5) return route.fulfill({ status: 409, json: { error: { code: 'too_many_api_keys', message: 'Tối đa 5.' } } });
    const { name } = req.postDataJSON() as { name: string };
    const apiKey = { id: `k${state.keys.length + 1}`, name, hint: SECRET.slice(-4), createdAt: Date.UTC(2026, 11, 22) };
    state.keys.unshift(apiKey);
    return route.fulfill({ status: 201, json: { apiKey, key: SECRET } });
  });
  return state;
}

const key = (n: number): Key => ({ id: `old${n}`, name: `Khoá ${n}`, hint: `h${n}h${n}`, createdAt: 0 });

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
