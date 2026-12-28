import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

interface Saved {
  specHash: string;
  moves: unknown[];
  result: { winner: number | null; returns: number[] };
}

/** Chơi một ván caro 3x3 ở /play và giữ lại đúng bản ghi mà trang gửi đi lưu. */
async function recordGame(page: Page): Promise<Saved> {
  let saved: Saved | undefined;
  await page.route('**/api/archive', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    saved = route.request().postDataJSON() as Saved;
    return route.fulfill({ status: 201, json: { id: 'g1', notation: '', createdAt: 0, expiresAt: Date.now() + 86_400_000 } });
  });
  await page.goto('/play?game=mnk&rule=tictactoe&vs=bot&level=easy&side=first');
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
  const over = page.getByRole('button', { name: 'Chơi lại' });
  const free = page.getByRole('group', { name: 'Bàn cờ 3 hàng, 3 cột' }).locator('[role="button"]:not([aria-disabled])');
  for (let i = 0; i < 5; i++) {
    await expect(free.first().or(over)).toBeVisible();
    if (await over.isVisible()) break;
    await free.first().click();
  }
  await expect.poll(() => saved?.result).toBeTruthy();
  return saved!;
}

const summary = (rec: Saved) => ({
  id: 'g1',
  gameId: 'mnk',
  variant: { preset: 'tictactoe', params: {} },
  players: 2,
  seats: [
    { player: true, botLevel: null },
    { player: false, botLevel: 1, botVersion: '4.1' },
  ],
  finished: true,
  winner: rec.result.winner,
  moveCount: rec.moves.length,
  source: 'play',
  createdAt: 1_700_000_000_000,
  expiresAt: 1_700_600_000_000,
});

test('xem lại từng nước ván của người khác và xoá sau khi xác nhận', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const rec = await recordGame(page);
  const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  let deleted = false;
  const calls: string[] = [];
  const user = {
    id: 'u1', displayName: 'An', avatarUrl: null, emails: [], createdAt: 1, lastActiveAt: 1, gamesCount: 1, verifiedGamesCount: 0, ratings: [], ban: null,
  };
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [user], page: 1, pageSize: 20, total: 1 } }));
  await page.route('**/api/admin/users/u1', (r) =>
    r.fulfill({ json: { user: { ...user, isAdmin: false, activeSessions: 0, accounts: [] }, recentGames: [], recentMatches: [], audit: [] } }),
  );
  await page.route(/\/api\/admin\/users\/u1\/games(\?|$)/, (r) =>
    r.fulfill({ json: { items: deleted ? [] : [summary(rec)], page: 1, pageSize: 20, total: deleted ? 0 : 1 } }),
  );
  await page.route('**/api/admin/users/u1/games/g1', (r) => {
    calls.push(r.request().method());
    if (r.request().method() === 'DELETE') {
      deleted = true;
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: { ...summary(rec), record: { specHash: rec.specHash, moves: rec.moves, result: rec.result } } });
  });

  await page.goto('/admin');
  await page.getByRole('button', { name: 'Chi tiết An' }).click();
  await page.getByRole('button', { name: 'Lịch sử 7 ngày' }).click();
  await expect(page.getByRole('button', { name: /^Xem ván/ })).toBeVisible();
  expect(await noScroll()).toBe(true);

  await page.getByRole('button', { name: /^Xem ván/ }).click();
  const total = rec.moves.length;
  await expect(page.getByText(`Nước 0/${total}`)).toBeVisible();
  const board = page.getByRole('group', { name: 'Bàn cờ 3 hàng, 3 cột' });
  await expect(board).toBeVisible();
  // Chỉ xem: không ô nào bấm được.
  await expect(board.locator('[role="button"]:not([aria-disabled])')).toHaveCount(0);
  await page.getByRole('button', { name: 'Tiến một lượt' }).click();
  await expect(page.getByText(`Nước 1/${total}`)).toBeVisible();
  // Người xem không ngồi trong ván nên không gọi ghế nào là "bạn".
  await expect(page.getByRole('list', { name: /^Danh sách lượt/ }).getByText(/^\d+\. Người chơi X/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Về hiện tại' }).click();
  await expect(page.getByText(`Nước ${total}/${total}`)).toBeVisible();
  expect(await noScroll()).toBe(true);

  const remove = page.getByRole('button', { name: /^Xoá ván/ });
  page.once('dialog', (d) => void d.dismiss());
  await remove.click();
  expect(calls).toEqual(['GET']);
  page.once('dialog', (d) => void d.accept());
  await remove.click();
  await expect(page.getByText('Đã xoá ván.')).toBeVisible();
  await expect(page.getByText('Không có ván nào còn hạn.')).toBeVisible();
  expect(calls).toEqual(['GET', 'DELETE']);
});

test('admin bots cho biết cấu hình đang hiệu lực và thay đổi chưa lưu', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const level = (version: string, enabled = true) => ({ version, enabled });
  const config = { games: { mnk: { defaultLevel: 'medium', levels: { easy: level('4.1'), medium: level('4.2'), hard: level('4.3', false) } } } };
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 20, total: 0 } }));
  await page.route('**/api/admin/lots', (r) => r.fulfill({ json: { now: 0, campaigns: [], scales: [], open: [], recent: [] } }));
  await page.route('**/api/admin/bots', (r) =>
    r.fulfill({ json: { config, updatedAt: null, defaults: config, stats: {}, sampledGames: 0, unverifiedGames: 0, ratings: null } }),
  );
  await page.goto('/en/admin');
  await page.getByRole('tab', { name: 'Bots' }).click();
  await page.getByRole('link', { name: /^Caro \(Gomoku\)/ }).click();
  await page.getByRole('link', { name: /Web settings$/ }).click();
  await expect(page.getByText('In effect (players get it when they reload /play): Easy 4.1, Medium 4.2, Hard off. Default: Medium.')).toBeVisible();
  await expect(page.getByText('Unsaved changes, not applied to players yet.')).toHaveCount(0);
  await page.getByLabel(/Easy.*/).first().uncheck();
  await expect(page.getByText('Unsaved changes, not applied to players yet.')).toBeVisible();
  // Dòng hiệu lực vẫn là bản server đang trả.
  await expect(page.getByText(/In effect .*: Easy 4\.1,/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
