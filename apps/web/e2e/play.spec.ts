import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Chọn một ô radio trong nhóm (ô trong suốt phủ lên chữ nên bấm thẳng vào ô). */
async function choose(page: Page, group: string, option: string) {
  await page.getByRole('group', { name: group }).getByRole('radio', { name: option, exact: true }).check();
}

async function chooseRandomBot(page: Page) {
  await choose(page, 'Đối thủ', 'Bot');
  await choose(page, 'Mức bot', 'Ngẫu nhiên');
}

test('cờ caro 3×3 với bot Ngẫu nhiên: chơi tới hết ván', async ({ page }) => {
  await page.goto('/play');
  await choose(page, 'Trò chơi', 'Cờ caro');
  await choose(page, 'Cỡ bàn', '3×3');
  await chooseRandomBot(page);
  await choose(page, 'Bạn đi', 'Trước (X)');
  await page.getByRole('button', { name: 'Bắt đầu' }).click();

  const board = page.getByRole('group', { name: 'Bàn cờ 3 hàng, 3 cột' });
  const free = board.locator('[role="button"]:not([aria-disabled])');
  const over = page.getByRole('button', { name: 'Chơi lại' });
  // X đi nhiều nhất 5 nước; sau mỗi nước chờ tới lượt mình hoặc ván kết thúc.
  for (let i = 0; i < 5; i++) {
    await expect(free.first().or(over)).toBeVisible();
    if (await over.isVisible()) break;
    await free.first().click();
    // Ô vừa bấm không còn đi được (bàn khoá trong lúc chờ bot).
    await expect(board.getByRole('button', { name: /quân X/ })).toHaveCount(i + 1);
  }

  await expect(over).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: /^Ván kết thúc\. (Bạn thắng!|Bot \(O\) thắng\.|Hoà: bàn đã đầy\.)$/ })).toHaveCount(1);
});

test('cờ cá ngựa với bot Ngẫu nhiên: chơi vài lượt', async ({ page }) => {
  await page.goto('/play');
  await choose(page, 'Trò chơi', 'Cờ cá ngựa');
  await choose(page, 'Số người', '2 người');
  await chooseRandomBot(page);
  await page.getByRole('button', { name: 'Bắt đầu' }).click();

  // Bot đi tức thì và hiện lịch sử để đếm lượt.
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await choose(page, 'Tốc độ bot', 'Tức thì');
  await page.getByRole('button', { name: 'Lịch sử' }).click();

  const board = page.getByRole('group', { name: 'Bàn cờ cá ngựa 2 người' });
  const roll = page.getByRole('button', { name: 'Gieo xúc xắc' });
  const movable = board.locator('[data-piece][role="button"]:not([aria-disabled])');
  for (let i = 0; i < 6; i++) {
    // Tới lượt mình: gieo, hoặc còn phải chọn ngựa cho lần gieo trước.
    await expect(roll.and(page.locator(':enabled')).or(movable.first())).toBeVisible();
    if (await movable.count()) await movable.first().click();
    else await roll.click();
  }

  await expect(page.getByText(/^Gieo được [1-6]/)).toBeVisible();
  const turns = page.getByRole('list', { name: /Danh sách lượt/ }).getByRole('listitem');
  await expect.poll(() => turns.count()).toBeGreaterThanOrEqual(2);
});

test('chơi trực tuyến đang ẩn: không có lối vào, link mời cũ mở màn chọn ván thường', async ({ page }) => {
  await page.goto('/play?match=123e4567-e89b-42d3-a456-426614174000&invite=ABCDEFGH');
  await expect(page.getByRole('group', { name: 'Trò chơi' })).toBeVisible();
  await expect(page.getByText(/trực tuyến/i)).toHaveCount(0);
  await page.goto('/play?mode=online');
  await expect(page.getByRole('group', { name: 'Trò chơi' })).toBeVisible();
  await expect(page.getByText(/trực tuyến/i)).toHaveCount(0);
});
