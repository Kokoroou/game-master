import { expect, test } from './fixtures';

const user = (id: string, name: string, activeSessions?: number) => ({
  id, displayName: name, avatarUrl: null, emails: [`${id}@example.com`], createdAt: 1_700_000_000_000,
  lastActiveAt: 1_700_000_100_000, gamesCount: 0, verifiedGamesCount: 0, ratings: [], ban: null,
  ...(activeSessions === undefined ? {} : { isAdmin: false, activeSessions, accounts: [] }),
});

test.beforeEach(async ({ page }) => {
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
});

test('sắp xếp, lọc người chơi và đăng xuất mọi phiên', async ({ page }) => {
  const queries: URLSearchParams[] = [];
  let sessions = 2;
  const posted: string[] = [];
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => {
    queries.push(new URL(r.request().url()).searchParams);
    return r.fulfill({ json: { items: [user('u1', 'An')], page: 1, pageSize: 20, total: 1 } });
  });
  await page.route('**/api/admin/users/u1', (r) =>
    r.fulfill({ json: { user: user('u1', 'An', sessions), recentGames: [], recentMatches: [], audit: [] } }),
  );
  await page.route('**/api/admin/users/u1/sign-out', (r) => {
    posted.push(r.request().method());
    const revokedSessions = sessions;
    sessions = 0;
    return r.fulfill({ json: { ok: true, revokedSessions } });
  });

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/admin');
  await page.getByLabel('Sắp xếp').selectOption('active-asc');
  await page.getByLabel('Tạo từ ngày').fill('2026-01-02');
  await page.getByLabel('Hoạt động đến ngày').fill('2026-02-03');
  await page.getByRole('button', { name: 'Tìm', exact: true }).click();
  await expect.poll(() => queries.at(-1)?.get('sort')).toBe('active');
  const last = queries.at(-1)!;
  expect(last.get('order')).toBe('asc');
  // Mốc theo giờ máy người xem (trình duyệt và Node của test dùng chung múi giờ).
  expect(last.get('createdFrom')).toBe(String(new Date(2026, 0, 2).getTime()));
  expect(last.get('activeTo')).toBe(String(new Date(2026, 1, 4).getTime() - 1));
  expect(last.has('createdTo')).toBe(false);
  expect(last.has('activeFrom')).toBe(false);
  const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await expect(page.getByRole('rowheader', { name: 'An' })).toBeVisible();
  expect(await noScroll()).toBe(true);

  await page.getByRole('button', { name: 'Chi tiết An' }).click();
  const signOut = page.getByRole('button', { name: 'Đăng xuất mọi phiên' });
  page.once('dialog', (d) => void d.dismiss());
  await signOut.click();
  expect(posted).toEqual([]);
  page.once('dialog', (d) => void d.accept());
  await signOut.click();
  await expect(page.getByText('Đã đăng xuất 2 phiên.')).toBeVisible();
  await expect(signOut).toHaveCount(0);
  expect(posted).toEqual(['POST']);
  expect(await noScroll()).toBe(true);
});

test('lọc nhật ký theo người thực hiện, loại thao tác, thời gian', async ({ page }) => {
  const queries: URLSearchParams[] = [];
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 20, total: 0 } }));
  await page.route(/\/api\/admin\/audit(\?|$)/, (r) => {
    const q = new URL(r.request().url()).searchParams;
    queries.push(q);
    const items = q.has('actor')
      ? []
      : [{ id: 1, adminEmail: 'boss@example.com', action: 'user.sign-out', targetType: 'user', targetId: 'u1', targetName: 'An', details: null, createdAt: 1 }];
    return r.fulfill({
      json: { items, page: 1, pageSize: 30, total: items.length, actors: ['boss@example.com'], actions: ['user.sign-out'] },
    });
  });

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/en/admin');
  await page.getByRole('tab', { name: 'Audit log' }).click();
  await expect(page.getByRole('cell', { name: 'Signed out of all sessions' })).toBeVisible();
  await page.getByLabel('Admin', { exact: true }).selectOption('boss@example.com');
  await page.getByLabel('Action').selectOption('user.sign-out');
  await page.getByLabel('From date').fill('2026-03-05');
  await page.getByLabel('To date').fill('2026-03-05');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page.getByText('No actions match the filter.')).toBeVisible();
  expect(Object.fromEntries(queries.at(-1)!)).toEqual({
    actor: 'boss@example.com',
    action: 'user.sign-out',
    from: String(new Date(2026, 2, 5).getTime()),
    to: String(new Date(2026, 2, 6).getTime() - 1),
    page: '1',
    pageSize: '30',
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('xoá tài khoản đã khoá: gõ đúng tên; chưa khoá thì không có ô xoá', async ({ page }) => {
  let banned = false;
  const deletes: unknown[] = [];
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [user('u1', 'An')], page: 1, pageSize: 20, total: 1 } }));
  await page.route('**/api/admin/users/u1', (r) => {
    if (r.request().method() === 'DELETE') {
      deletes.push(r.request().postDataJSON());
      return r.fulfill({ json: { ok: true } });
    }
    const u = { ...user('u1', 'An', 0), ban: banned ? { reason: 'spam', at: 1 } : null };
    return r.fulfill({ json: { user: u, recentGames: [], recentMatches: [], audit: [] } });
  });
  await page.route('**/api/admin/users/u1/ban', (r) => {
    banned = true;
    return r.fulfill({ json: { ok: true, revokedSessions: 0 } });
  });

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Chi tiết An' }).click();
  await expect(page.getByRole('button', { name: 'Khoá tài khoản' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Xoá vĩnh viễn' })).toHaveCount(0);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Khoá tài khoản' }).click();

  const button = page.getByRole('button', { name: 'Xoá vĩnh viễn' });
  await expect(button).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByLabel('Gõ An để xác nhận').fill('An');
  await button.click();
  await expect(page.getByText('Đã xoá tài khoản.')).toBeVisible();
  expect(deletes).toEqual([{ confirm: 'An' }]);
});
