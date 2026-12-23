import { expect, test } from './fixtures';

const game = (id: string, winner: number | null) => ({
  id,
  gameId: 'mnk',
  variant: { preset: 'tictactoe', params: {} },
  players: 2,
  seats: [{ userId: 'e2e-user', botLevel: null }, { userId: null, botLevel: 2 }],
  finished: true,
  winner,
  moveCount: 5,
  favorite: false,
  source: 'play',
  createdAt: Date.UTC(2026, 11, 20, 8, 30),
  expiresAt: Date.UTC(2026, 11, 27, 8, 30),
});

test('thống kê từ ván tự lưu: thắng thua với bot, ván gần đây, không tràn ngang ở 320px', async ({ page }) => {
  await page.route('**/api/archive', (r) => r.fulfill({ json: { ttlDays: 7, games: [game('a', 0), game('b', 1), game('c', 0)] } }));
  const totals = { games: 3, verifiedGames: 0, vsBot: { wins: 2, losses: 1, draws: 0 }, byGame: [{ gameId: 'mnk', games: 3, wins: 2, losses: 1, draws: 0 }] };
  await page.route('**/api/me/stats', (r) => r.fulfill({ json: totals }));
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/account');
  const stats = page.getByRole('region', { name: 'Thống kê' });
  await expect(stats.locator('dd')).toHaveText(['3', '2', '1', '0', '67%']);
  await expect(stats.getByRole('list', { name: 'Ván gần đây (7 ngày)' }).getByRole('listitem')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.goto('/en/account');
  await expect(page.getByRole('region', { name: 'Statistics' }).getByRole('row')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
