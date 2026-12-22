import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const level = (version: string) => ({ enabled: true, version });
const game = (major: number) => ({ defaultLevel: 'medium', levels: { easy: level(`${major}.1`), medium: level(`${major}.2`), hard: level(`${major}.3`) } });
const config = () => ({ games: { mnk: game(1), chess: game(2) } });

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

test('mỗi game một bảng, có thuật toán; chọn phiên bản cho mức rồi lưu', async ({ page }) => {
  const saved = await fakeAdmin(page);
  const tictactoe = page.getByRole('region', { name: 'Bảng xếp hạng TicTacToe' });
  const chess = page.getByRole('region', { name: 'Bảng xếp hạng Chess' });
  await expect(tictactoe.getByRole('row', { name: /TicTacToe GM Bot 1\.1 Easy/ })).toContainText('MCTS/UCT');
  await expect(chess.getByRole('row', { name: /Chess GM Bot 0\.1 Released/ })).toContainText('Ngẫu nhiên');
  await expect(chess.getByRole('rowheader')).toHaveCount(4);

  await page.getByLabel('Game', { exact: true }).selectOption('chess');
  await expect(tictactoe).toHaveCount(0);

  await page.getByLabel('Phiên bản bot mức Khó cho Cờ vua').selectOption('2.2');
  await expect(chess.getByRole('row', { name: /GM Bot 2\.2 Medium Hard/ })).toBeVisible();
  await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
  await expect(page.getByText('Đã lưu cấu hình bot.')).toBeVisible();
  const want = config();
  want.games.chess.levels.hard.version = '2.2';
  expect(saved).toEqual([want]);
});

test('số liệu admin tải lên thay cho bản trong mã nguồn; phần thiếu là chưa đo', async ({ page }) => {
  const bots = [{ version: '2.3', bot: 'guided:5000', bound: 'at_least', elo: 2222, ci95: [2222, null], games: 60 }];
  await fakeAdmin(page, { uploadedAt: Date.UTC(2026, 11, 22), data: { scales: [{ id: 'chess', bots }] } });
  await expect(page.getByText(/bản tải lên lúc/)).toBeVisible();
  const chess = page.getByRole('region', { name: 'Bảng xếp hạng Chess' });
  await expect(chess.getByRole('row', { name: /2\.3 Hard/ })).toContainText('≥ 2222');
  await expect(chess.getByRole('row', { name: /2\.1 Easy/ })).toContainText('chưa đo');
});

test('bảng xếp hạng hiện OpenSkill, trạng thái, thắng hoà thua, thời gian đo được và lợi thế đi trước', async ({ page }) => {
  const openskill = { mu: 31.5, sigma: 1.8, ordinal: 26.1, status: 'ranked', wins: 7, draws: 2, losses: 1, opponents: 10, first_games: 5 };
  const bots = [{ version: '2.3', bot: 'guided:5000', bound: 'estimate', elo: 2222, ci95: [2100, 2300], games: 10, openskill }];
  const scale = {
    id: 'chess',
    bots,
    balance: { games: 80, first_score: 0.625, draw_rate: 0.3, advantage: 'slight' },
    timing: [{ bot: 'guided:5000', bins: Array.from({ length: 48 }, (_, i) => (i === 30 ? 9 : 0)) }],
  };
  await fakeAdmin(page, { uploadedAt: 1, data: { scales: [scale] } });
  const chess = page.getByRole('region', { name: 'Bảng xếp hạng Chess' });
  const row = chess.getByRole('row', { name: /2\.3 Hard/ });
  await expect(row).toContainText('26.1 (31.5 ± 1.8)');
  await expect(row).toContainText('đã xếp hạng');
  await expect(row).toContainText('7 / 2 / 1');
  await expect(chess.getByRole('rowheader').first()).toContainText('2.3');
  await expect(page.getByText('Ghế đi trước ghi 62.5% điểm, hoà 30.0%, trên 80 ván giữa các bot biết tìm kiếm: đi trước lợi nhẹ.')).toBeVisible();
});
