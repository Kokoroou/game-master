import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Chọn một ô radio trong nhóm (ô trong suốt phủ lên chữ nên bấm thẳng vào ô). */
async function choose(page: Page, group: string, option: string) {
  await page.getByRole('group', { name: group }).getByRole('radio', { name: option, exact: true }).check();
}

/** Bước 1: bấm thẻ game là sang bước thiết lập. */
async function pickGame(page: Page, title: string) {
  await page.getByRole('group', { name: 'Trò chơi' }).getByRole('button', { name: title, exact: true }).click();
}

async function chooseEasyBot(page: Page) {
  await choose(page, 'Đối thủ', 'Bot');
  await choose(page, 'Mức bot', 'Dễ');
}

test('cờ caro 3×3 với bot Dễ: chơi tới hết ván', async ({ page }) => {
  await page.goto('/play');
  await pickGame(page, 'Cờ caro');
  await choose(page, 'Cỡ bàn', '3×3');
  await chooseEasyBot(page);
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

test('cờ cá ngựa với bot Dễ: chơi vài lượt', async ({ page }) => {
  await page.goto('/play');
  await pickGame(page, 'Cờ cá ngựa');
  await choose(page, 'Số người', '2 người');
  await chooseEasyBot(page);
  await page.getByRole('button', { name: 'Bắt đầu' }).click();

  // Bot đi tức thì; biên bản hiện sẵn để đếm lượt.
  await page.getByRole('button', { name: 'Cài đặt' }).click();
  await choose(page, 'Tốc độ ván đấu', 'Tức thì');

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

test('màn hẹp, hai bước: chọn game, nút Bắt đầu thấy ngay; Back và nút đổi game quay lại danh sách; nhớ lựa chọn', async ({ page }) => {
  const list = page.getByRole('group', { name: 'Trò chơi' });
  const start = page.getByRole('button', { name: 'Bắt đầu' });
  const change = (title: string) => page.getByRole('button', { name: `Đổi trò chơi (đang chọn: ${title})` });

  for (const [width, height] of [[390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/play');
    await expect(start).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    // Game ở cuối danh sách: phải cuộn mới bấm được, sang bước 2 vẫn thấy ngay hình game và nút Bắt đầu.
    await list.getByRole('button', { name: 'Nối điểm tạo ô', exact: true }).click();
    await expect(start).toBeFocused();
    await expect(start).toBeInViewport({ ratio: 1 });
    await expect(change('Nối điểm tạo ô')).toBeInViewport({ ratio: 1 });
    await expect(list).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.evaluate(() => localStorage.clear());
  }

  await page.goto('/play');
  await pickGame(page, 'Cờ vua');
  await page.goBack();
  const chess = list.getByRole('button', { name: 'Cờ vua', exact: true });
  await expect(chess).toBeFocused();
  await expect(chess).toHaveAttribute('aria-current', 'true');
  await page.goForward();
  await expect(change('Cờ vua')).toBeVisible();
  // Tải lại ở bước 2 thì vẫn ở bước 2.
  await page.reload();
  await expect(change('Cờ vua')).toBeVisible();
  // Mở lại /play (vd bấm "Chơi" trên thanh điều hướng) thì về danh sách.
  await page.getByRole('navigation').first().getByRole('link', { name: 'Chơi' }).click();
  await list.getByRole('button', { name: 'Cờ vua', exact: true }).click();
  await change('Cờ vua').press('Enter');
  await expect(list.getByRole('button', { name: 'Cờ vua', exact: true })).toBeFocused();

  // Tìm không dấu; còn một kết quả thì Enter chọn luôn.
  const search = page.getByRole('combobox', { name: 'Tìm trò chơi' });
  await search.fill('zzz');
  await expect(page.getByText('Không tìm thấy trò chơi nào.')).toBeVisible();
  // Gõ không dấu vẫn gợi ý đúng tên; Esc đóng gợi ý mà giữ chữ đã gõ.
  await search.fill('co ganh');
  await expect(page.getByRole('option', { name: 'Cờ gánh' })).toBeVisible();
  await search.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(search).toHaveValue('co ganh');
  await search.press('ArrowDown');
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(change('Cờ gánh')).toBeVisible();

  // Link sâu vào thẳng bước 2; đổi game thì bỏ tham số khỏi địa chỉ.
  await page.goto('/play?game=reversi');
  await change('Cờ lật').click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(list).toBeVisible();
});

test('màn rộng: danh sách game, thế mở đầu và thiết lập cùng lúc; đổi game không thêm mục lịch sử', async ({ page }) => {
  await page.goto('/guide');
  await page.goto('/play?game=reversi');
  const list = page.getByRole('group', { name: 'Trò chơi' });
  const start = page.getByRole('button', { name: 'Bắt đầu' });
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.board-preview .pc-board')).toBeVisible();
  // Thế mở đầu chỉ để nhìn: không có trong cây trợ năng.
  await expect(page.getByRole('group', { name: /^Bàn Cờ lật/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await pickGame(page, 'Cờ caro');
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Cờ caro' })).toBeVisible();
  await choose(page, 'Cỡ bàn', '15×15');
  await expect(page.locator('.board-preview [data-cell]')).toHaveCount(225);
  await expect(page.getByRole('main').getByRole('link', { name: 'Luật Cờ caro' })).toHaveAttribute('href', '/guide/caro');
  await page.getByRole('button', { name: 'Đổi trò chơi (đang chọn: Cờ caro)' }).click();
  await expect(list.getByRole('button', { name: 'Cờ caro', exact: true })).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/\/guide$/);
});

test('trong ván: biên bản hiện sẵn, ẩn được và nhớ lựa chọn', async ({ page }) => {
  await page.goto('/play?game=kalah&vs=pvp');
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
  const moves = page.getByRole('region', { name: 'Lịch sử nước đi' });
  await expect(moves).toBeVisible();
  await page.getByRole('button', { name: 'Lịch sử' }).click();
  await expect(moves).toHaveCount(0);
  await page.goto('/play?game=kalah&vs=pvp');
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
  await expect(page.locator('.turn-text')).toBeVisible();
  await expect(moves).toHaveCount(0);
});
