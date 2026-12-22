import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const level = (iterations: number) => ({ enabled: true, iterations });
const game = () => ({ defaultLevel: 'medium', levels: { random: level(0), easy: level(100), medium: level(1000), hard: level(5000) } });
const config = () => ({ games: { mnk: game(), chess: game() } });

async function fakeAdmin(page: Page, ratings: unknown = null) {
  const saved: unknown[] = [];
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 20, total: 0 } }));
  await page.route('**/api/admin/bots', (r) => {
    if (r.request().method() === 'PUT') {
      saved.push(r.request().postDataJSON());
      return r.fulfill({ json: { config: r.request().postDataJSON(), updatedAt: 1 } });
    }
    return r.fulfill({ json: { config: config(), updatedAt: null, defaults: config(), stats: {}, sampledGames: 0, ratings } });
  });
  await page.goto('/admin');
  await page.getByRole('tab', { name: 'Bot' }).click();
  return saved;
}

test('bảng xếp hạng bot: tag cạnh tên, lọc theo game, tắt một mức rồi lưu', async ({ page }) => {
  const saved = await fakeAdmin(page);
  const board = page.getByRole('region', { name: 'Bảng xếp hạng bot' });
  await expect(board.getByRole('rowheader', { name: 'TicTacToe GM Bot 1.1 Easy' })).toBeVisible();
  await expect(board.getByRole('rowheader', { name: 'Chess GM Bot 1.0 Released' })).toBeVisible();

  await page.getByLabel('Game', { exact: true }).selectOption('chess');
  await expect(board.getByRole('rowheader')).toHaveCount(4);
  await expect(page.getByRole('group', { name: 'Cờ caro' })).toHaveCount(0);

  await board.getByRole('checkbox', { name: 'Bật Chess GM Bot 1.3' }).uncheck();
  await expect(page.getByRole('checkbox', { name: 'Bật mức Khó cho Cờ vua' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
  await expect(page.getByText('Đã lưu cấu hình bot.')).toBeVisible();
  const want = config();
  want.games.chess.levels.hard.enabled = false;
  expect(saved).toEqual([want]);
});

test('số liệu admin tải lên thay cho bản trong mã nguồn; phần thiếu là chưa đo', async ({ page }) => {
  const bots = [{ version: '1.3', bot: 'guided:5000', bound: 'at_least', elo: 2222, ci95: [2222, null], games: 60 }];
  await fakeAdmin(page, { uploadedAt: Date.UTC(2026, 11, 22), data: { scales: [{ id: 'chess', bots }] } });
  await expect(page.getByText(/bản tải lên lúc/)).toBeVisible();
  await page.getByLabel('Game', { exact: true }).selectOption('chess');
  const board = page.getByRole('region', { name: 'Bảng xếp hạng bot' });
  await expect(board.getByRole('row', { name: /1\.3 Hard/ })).toContainText('≥ 2222');
  await expect(board.getByRole('row', { name: /1\.1 Easy/ })).toContainText('chưa đo');
});
