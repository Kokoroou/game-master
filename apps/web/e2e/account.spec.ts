import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** `/api/me/sessions` và `/api/me/export` giả, đúng hợp đồng trong apps/api/README.md. */
async function fakeMyData(page: Page) {
  const at = Date.UTC(2026, 11, 20, 8, 30);
  const state = {
    sessions: [
      { id: 'cur', createdAt: at, expiresAt: at + 30 * 86_400_000, current: true },
      { id: 'old1', createdAt: at - 86_400_000, expiresAt: at + 86_400_000, current: false },
      { id: 'old2', createdAt: at - 2 * 86_400_000, expiresAt: at + 86_400_000, current: false },
    ],
    calls: [] as string[],
  };
  await page.route(/\/api\/me\/(sessions(\/[^/]*)?|export)$/, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    state.calls.push(`${req.method()} ${path}`);
    if (path.endsWith('/export')) {
      return route.fulfill({
        body: JSON.stringify({ profile: { id: 'e2e-user' } }),
        headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="game-master-data-2026-12-23.json"' },
      });
    }
    if (req.method() === 'GET') return route.fulfill({ json: { sessions: state.sessions } });
    const id = path.split('/')[4];
    const before = state.sessions.length;
    state.sessions = state.sessions.filter((s) => s.current || (id !== undefined && s.id !== id));
    return id ? route.fulfill({ status: 204 }) : route.fulfill({ json: { signedOut: before - state.sessions.length } });
  });
  return state;
}

test('xem phiên, đăng xuất một phiên rồi mọi phiên khác, có xác nhận', async ({ page }) => {
  const state = await fakeMyData(page);
  await page.goto('/account');
  const list = page.getByRole('list', { name: 'Phiên đăng nhập' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await expect(list.getByRole('listitem').first()).toContainText('Phiên này');
  await expect(list.getByRole('button')).toHaveCount(2);

  page.once('dialog', (d) => void d.dismiss());
  await list.getByRole('button').first().click();
  expect(state.calls.filter((c) => c.startsWith('DELETE'))).toEqual([]);

  page.once('dialog', (d) => void d.accept());
  await list.getByRole('button').first().click();
  await expect(page.getByText('Đã đăng xuất phiên đó.')).toBeVisible();
  await expect(list.getByRole('listitem')).toHaveCount(2);

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Đăng xuất mọi phiên khác' }).click();
  await expect(page.getByText('Đã đăng xuất mọi phiên khác.')).toBeVisible();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Đăng xuất mọi phiên khác' })).toHaveCount(0);
  expect(state.calls).toContain('DELETE /api/me/sessions/old1');
  expect(state.calls).toContain('DELETE /api/me/sessions');
});

test('tải dữ liệu thành tệp JSON; không tràn ngang ở 320px', async ({ page }) => {
  await fakeMyData(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/en/account');
  await expect(page.getByRole('list', { name: 'Sign-in sessions' }).getByRole('listitem')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my data' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('game-master-data-2026-12-23.json');
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual({ profile: { id: 'e2e-user' } });
});

test('phiên đã hết khi thao tác thì về màn hình chưa đăng nhập', async ({ page }) => {
  await page.route('**/api/me/export', (route) => route.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: 'Cần đăng nhập.' } } }));
  await page.goto('/account');
  await page.getByRole('button', { name: 'Tải dữ liệu của tôi' }).click();
  await expect(page.getByText('Bạn chưa đăng nhập.')).toBeVisible();
});

test('xoá tài khoản: phải gõ đúng tên mới bấm được; không tràn ngang ở 320px', async ({ page }) => {
  const bodies: unknown[] = [];
  await page.route(/\/api\/me$/, (r) => {
    if (r.request().method() !== 'DELETE') return r.fallback();
    bodies.push(r.request().postDataJSON());
    return r.fulfill({ json: { ok: true } });
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/account');
  await page.getByRole('button', { name: 'Xoá tài khoản' }).click();
  const button = page.getByRole('button', { name: 'Xoá vĩnh viễn' });
  await expect(button).toBeDisabled();
  await page.getByLabel('Gõ Người thử để xác nhận').fill('Người');
  await expect(button).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByLabel('Gõ Người thử để xác nhận').fill('Người thử');
  await button.click();
  await expect(page).toHaveURL(/\/$/);
  expect(bodies).toEqual([{ confirm: 'Người thử' }]);
});
