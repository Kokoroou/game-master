import { expect, test } from './fixtures';

const lot = (id: number, state: string, worker: string) => ({
  id, scale: 'tictactoe', botA: 'mcts:100', botB: 'random', from: 0, count: 4, worker, state,
  claimedAt: 1, renewedAt: 1, expiresAt: 2, doneAt: state === 'done' ? 3 : null,
});

test('theo dõi lô đấu và huỷ khoá', async ({ page }) => {
  let open = [lot(5, 'claimed', 'kaggle-1'), lot(6, 'expired', 'may-nha')];
  const posted: unknown[] = [];
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 20, total: 0 } }));
  await page.route('**/api/admin/bots', (r) => r.fulfill({ json: { ratings: null } }));
  await page.route('**/api/admin/lots', (r) =>
    r.fulfill({
      json: {
        now: 2,
        campaigns: [{ seed: 7, scale: null, build: 'abcdef0123456789', createdAt: 1 }],
        scales: [{ seed: 7, scale: 'tictactoe', done: 4, total: 40 }],
        open,
        recent: [lot(4, 'done', 'kaggle-1')],
      },
    }),
  );
  await page.route('**/api/admin/lots/cancel', (r) => {
    const body = r.request().postDataJSON() as { id?: number };
    posted.push(body);
    open = open.filter((l) => body.id !== undefined && l.id !== body.id);
    return r.fulfill({ json: { cancelled: 1 } });
  });
  page.on('dialog', (d) => void d.accept());

  await page.goto('/admin');
  await page.getByRole('tab', { name: 'Lô đấu' }).click();
  // Mọi game của kế hoạch đều có hàng, kể cả game chưa máy nào đấu.
  const jobs = page.getByRole('region', { name: 'Job theo game' });
  await expect(jobs.getByRole('meter', { name: 'Tic-tac-toe 3×3', exact: true })).toHaveAttribute('aria-valuetext', /^4\/[\d.]+ ván$/);
  await expect(jobs.getByRole('row', { name: /Cờ vua/ })).toContainText('--only chess --dispatch --upload');
  await expect(page.getByRole('img', { name: /^Tổng: 4\/[\d.]+ ván/ })).toBeVisible();
  const held = page.getByRole('region', { name: 'Lô đang giữ' });
  await expect(held.getByRole('row', { name: /#6/ })).toContainText('quá hạn');
  await held.getByRole('button', { name: 'Huỷ khoá lô 5' }).click();
  await expect(page.getByText('Đã huỷ khoá 1 lô.')).toBeVisible();
  await expect(held.getByRole('row', { name: /#5/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Huỷ mọi khoá' }).click();
  await expect(page.getByText('Không có lô nào đang giữ.')).toBeVisible();
  expect(posted).toEqual([{ id: 5 }, {}]);
});
