import { expect, test } from './fixtures';

const user = (id: string, name: string, activeSessions?: number) => ({
  id, displayName: name, avatarUrl: null, emails: [`${id}@example.com`], createdAt: 1_700_000_000_000,
  lastActiveAt: 1_700_000_100_000, gamesCount: 0, verifiedGamesCount: 0, ratings: [], ban: null,
  ...(activeSessions === undefined ? {} : { isAdmin: false, activeSessions, accounts: [] }),
});

const DAY = 86_400_000;
/** Khoá từ `days` ngày trước (thêm một giờ cho khỏi rơi đúng mốc). */
const banDaysAgo = (days: number) => {
  const at = Date.now() - days * DAY - 3_600_000;
  return { reason: 'spam', at, deletableAt: at + 30 * DAY };
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
});

test('sắp xếp, lọc người chơi; không có nút đăng xuất người chơi', async ({ page }) => {
  const queries: URLSearchParams[] = [];
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => {
    queries.push(new URL(r.request().url()).searchParams);
    return r.fulfill({ json: { items: [user('u1', 'An')], page: 1, pageSize: 20, total: 1 } });
  });
  await page.route('**/api/admin/users/u1', (r) =>
    r.fulfill({ json: { user: user('u1', 'An', 2), recentGames: [], recentMatches: [], audit: [] } }),
  );

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/admin');
  await page.getByLabel('Sắp xếp').selectOption('active-asc');
  await page.getByText('Lọc theo ngày').click();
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
  // Admin chỉ khoá hoặc xoá được, không đăng xuất hộ, kể cả khi người chơi còn phiên.
  await expect(page.getByRole('button', { name: 'Khoá tài khoản' })).toBeVisible();
  await expect(page.getByText('Phiên còn hạn')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: /Đăng xuất/ })).toHaveCount(0);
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
    const u = { ...user('u1', 'An', 0), ban: banned ? banDaysAgo(31) : null };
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

test('xoá đơn: chưa đủ 30 ngày thì chỉ báo ngày; máy chủ trả ban_too_recent thì báo lỗi và vẽ lại', async ({ page }) => {
  let ban = banDaysAgo(31);
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [{ ...user('u1', 'An'), ban }], page: 1, pageSize: 20, total: 1 } }));
  await page.route('**/api/admin/users/u1', (r) => {
    if (r.request().method() === 'DELETE') {
      // Người khác vừa mở khoá rồi khoá lại: thời gian chờ tính lại từ đầu.
      ban = banDaysAgo(0);
      return r.fulfill({ status: 409, json: { error: { code: 'ban_too_recent', message: 'server' } } });
    }
    return r.fulfill({ json: { user: { ...user('u1', 'An', 0), ban }, recentGames: [], recentMatches: [], audit: [] } });
  });
  await page.goto('/en/admin');
  await page.getByRole('button', { name: 'Details for An' }).click();
  await expect(page.getByRole('img', { name: 'Banned for 30 days, can be deleted' })).toBeVisible();
  await page.getByLabel('Type An to confirm').fill('An');
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByRole('alert')).toHaveText('Banned for less than 30 days, so it cannot be deleted yet.');
  await expect(page.getByRole('img', { name: 'Banned for 0 of 30 days' })).toBeVisible();
  await expect(page.getByText(/^Can be deleted from /)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete permanently' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unban account' })).toBeVisible();
});

test.describe('chọn nhiều', () => {
  const names = Array.from({ length: 12 }, (_, i) => `P${i + 1}`);
  type Body = { ids: string[]; reason?: string; confirm?: number };

  test('khoá: chia lô 10, chỉ gửi tài khoản chưa khoá, đủ cả thì báo một câu', async ({ page }) => {
    const banned = new Set(['P12']);
    const posted: Body[] = [];
    await page.route(/\/api\/admin\/users(\?|$)/, (r) =>
      r.fulfill({ json: { items: names.map((n) => ({ ...user(n, n), ban: banned.has(n) ? banDaysAgo(12) : null })), page: 1, pageSize: 20, total: 12 } }),
    );
    await page.route('**/api/admin/users/bulk-ban', (r) => {
      const body = r.request().postDataJSON() as Body;
      posted.push(body);
      body.ids.forEach((id) => banned.add(id));
      return r.fulfill({ json: { results: body.ids.map((id) => ({ id, ok: true })) } });
    });
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/admin');
    await expect(page.getByRole('img', { name: 'Đã khoá 12 trên 30 ngày' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Chọn mọi tài khoản trên trang này' }).check();
    await expect(page.getByText('12 đã chọn')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xoá 0 tài khoản' })).toBeDisabled();
    await page.getByRole('button', { name: 'Khoá 11 tài khoản' }).click();
    const dialog = page.getByRole('dialog', { name: 'Khoá 11 tài khoản' });
    await expect(dialog).toContainText('Bỏ qua 1 tài khoản');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await dialog.getByLabel('Lý do khoá (tuỳ chọn)').fill(' spam ');
    await dialog.getByRole('button', { name: 'Khoá 11 tài khoản' }).click();
    await expect(page.getByText('Đã khoá 11 tài khoản.')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Kết quả từng tài khoản' })).toHaveCount(0);
    expect(posted).toEqual([
      { ids: names.slice(0, 10), reason: 'spam' },
      { ids: ['P11'], reason: 'spam' },
    ]);
    // Bảng tải lại theo máy chủ và bỏ chọn.
    await expect(page.getByRole('img', { name: 'Đã khoá 0 trên 30 ngày' })).toHaveCount(0);
    await expect(page.getByRole('img', { name: 'Bị khoá' })).toHaveCount(12);
    await expect(page.getByText(/đã chọn/)).toHaveCount(0);
  });

  test('xoá hẳn: chỉ tài khoản đủ 30 ngày, gõ đúng số lượng, hiện kết quả từng tài khoản', async ({ page }) => {
    const items = [
      { ...user('a', 'An'), ban: banDaysAgo(31) },
      { ...user('b', 'Bình'), ban: banDaysAgo(40) },
      { ...user('c', 'Chi'), ban: banDaysAgo(5) },
      user('d', 'Dũng'),
    ];
    const posted: Body[] = [];
    await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items, page: 1, pageSize: 20, total: items.length } }));
    await page.route('**/api/admin/users/bulk-delete', (r) => {
      posted.push(r.request().postDataJSON() as Body);
      items.splice(0, 1);
      return r.fulfill({ json: { results: [{ id: 'a', ok: true }, { id: 'b', ok: false, error: 'ban_too_recent' }] } });
    });
    await page.goto('/admin');
    await page.getByRole('checkbox', { name: 'Chọn mọi tài khoản trên trang này' }).check();
    const open = page.getByRole('button', { name: 'Xoá 2 tài khoản' });
    await open.click();
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', { name: 'Xoá 2 tài khoản' });
    await expect(dialog.getByRole('listitem')).toHaveText([/An/, /Bình/]);
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/^Gõ 2 /).fill('4');
    await expect(confirm).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(posted).toEqual([]);

    await open.click();
    await dialog.getByLabel(/^Gõ 2 /).fill('2');
    await confirm.click();
    await expect(page.getByText('Đã xoá 1 tài khoản. Không xử lý được 1 tài khoản.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Kết quả từng tài khoản' }).getByRole('listitem')).toHaveText([
      /Bình.*Chưa khoá đủ 30 ngày nên chưa xoá được\./,
      /An.*Đã xoá/,
    ]);
    await expect(page.getByRole('rowheader', { name: /^An/ })).toHaveCount(0);
    expect(posted).toEqual([{ ids: ['a', 'b'], confirm: 2 }]);
  });

  test('một lô hỏng thì dừng và nói rõ tài khoản nào chưa xử lý', async ({ page }) => {
    let calls = 0;
    await page.route(/\/api\/admin\/users(\?|$)/, (r) =>
      r.fulfill({ json: { items: names.map((n) => ({ ...user(n, n), ban: banDaysAgo(31) })), page: 1, pageSize: 20, total: 12 } }),
    );
    await page.route('**/api/admin/users/bulk-delete', (r) => {
      calls++;
      return r.fulfill({ status: 422, json: { error: { code: 'confirm_mismatch', message: 'x' } } });
    });
    await page.goto('/en/admin');
    await page.getByRole('checkbox', { name: 'Select every account on this page' }).check();
    await page.getByRole('button', { name: 'Delete 12 selected' }).click();
    await page.getByLabel(/^Type 12 /).fill('12');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete 12 selected' }).click();
    const rows = page.getByRole('list', { name: 'Result for each account' }).getByRole('listitem');
    await expect(rows.filter({ hasText: 'The confirmation does not match.' })).toHaveCount(10);
    await expect(rows.filter({ hasText: 'Not processed because the previous batch failed.' })).toHaveCount(2);
    expect(calls).toBe(1);
  });
});
