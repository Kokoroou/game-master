import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Ván với bot tự ghi vào lịch sử, không cần bấm gì và không cần mở bảng lịch sử. */

interface Saved {
  id: string;
  gameId: string;
  moves: unknown[];
  result: { winner: number | null } | null;
  seats: { userId: string | null; botLevel: number | null; botVersion?: string; thinkMs: number }[];
}

/** Giả lập `POST /api/archive`, ghi lại body; `status` khác 201 thì trả lỗi. */
async function mockSave(page: Page, status: () => number = () => 201) {
  const saved: Saved[] = [];
  await page.route('**/api/archive', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON() as Saved;
    saved.push(body);
    const code = status();
    if (code === 0) return route.abort('internetdisconnected');
    return route.fulfill({ status: code, json: code === 201 ? { id: body.id, notation: '', createdAt: 0, expiresAt: Date.now() + 7 * 86_400_000 } : { error: { message: 'bận' } } });
  });
  return saved;
}

const over = (page: Page) => page.getByRole('button', { name: 'Chơi lại' });

async function startTicTacToe(page: Page) {
  await page.goto('/play?game=mnk&rule=tictactoe&vs=bot&level=easy&side=first');
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
}

const free = (page: Page) => page.getByRole('group', { name: 'Bàn cờ 3 hàng, 3 cột' }).locator('[role="button"]:not([aria-disabled])');

async function playOut(page: Page) {
  for (let i = 0; i < 5; i++) {
    await expect(free(page).first().or(over(page))).toBeVisible();
    if (await over(page).isVisible()) break;
    await free(page).first().click();
    await expect(page.getByRole('button', { name: /quân X/ })).toHaveCount(i + 1);
  }
  await expect(over(page)).toBeVisible();
}

test('ván xong tự lưu một lần, kèm mức và phiên bản bot', async ({ page }) => {
  const saved = await mockSave(page);
  await startTicTacToe(page);
  await playOut(page);
  await expect(page.getByText('Đã tự lưu ván vào lịch sử, giữ 7 ngày.')).toBeVisible();
  // Rời trang sau khi đã lưu không gửi thêm bản nữa.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(saved).toHaveLength(1);
  expect(saved[0]!.result).not.toBeNull();
  expect(saved[0]!.seats).toMatchObject([
    { userId: 'e2e-user', botLevel: null },
    { userId: null, botLevel: 1, botVersion: '9.1' },
  ]);
  expect(saved[0]!.seats[0]!.thinkMs).toBeGreaterThan(0);
});

test('ván dở: rời trang rồi chơi tiếp thì cùng mã; mở ván mới thì lưu ván cũ; ván chưa đi nước nào thì không', async ({ page }) => {
  const saved = await mockSave(page);
  await startTicTacToe(page);
  await expect(free(page).first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(saved).toHaveLength(0);

  const move = async (n: number) => {
    await free(page).first().click();
    await expect(page.getByRole('button', { name: /quân O/ })).toHaveCount(n);
    await expect(free(page).first()).toBeVisible();
  };
  await move(1);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect.poll(() => saved.length).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await move(2);
  await page.getByRole('button', { name: 'Ván mới' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Bắt đầu' }).click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved.map((s) => [s.result, s.moves.length])).toEqual([[null, 2], [null, 4]]);
  expect(saved[1]!.id).toBe(saved[0]!.id);
});

test('mất mạng khi lưu: ván không hỏng, có mạng lại thì tự gửi', async ({ page }) => {
  let online = false;
  const saved = await mockSave(page, () => (online ? 201 : 0));
  await startTicTacToe(page);
  await playOut(page);
  await expect(page.getByText(/^Chưa lưu được ván/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thử lại' })).toBeVisible();
  online = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Đã tự lưu ván vào lịch sử')).toBeVisible();
  expect(new Set(saved.map((s) => s.id)).size).toBe(1);
  await over(page).click();
  await expect(free(page).first()).toBeVisible();
});

test('danh sách ván: tên bot, ván chưa xong', async ({ page }) => {
  const game = { id: 'g1', gameId: 'chess', variant: { preset: null, params: {} }, players: 2, winner: null, moveCount: 12, favorite: false, source: 'play', createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 };
  await page.route('**/api/archive', (route) =>
    route.fulfill({ json: { ttlDays: 7, maxItems: 200, games: [{ ...game, finished: false, seats: [{ userId: 'e2e-user', botLevel: null }, { userId: null, botLevel: 1, botVersion: '11.1' }] }] } }),
  );
  await page.goto('/play');
  await page.getByRole('button', { name: 'Ván đã lưu' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'GM Bot' })).toContainText('Cờ vua · 2 người · Chess GM Bot 11.1 (Dễ) · Chưa xong · 12 nước');
});
