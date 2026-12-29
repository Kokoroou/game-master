import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Kalah, Ô ăn quan, Nối điểm tạo ô: hai người thay lượt trên cùng một máy (chơi với bot: xem `board-bots.spec.ts`). Mỗi test bày
 * ván rồi đi vài nước cho cả hai bên, kiểm lượt đổi đúng người và lịch sử ghi lại các lượt.
 */

async function start(page: Page, game: string, speed = 'instant') {
  await page.addInitScript((sp) => localStorage.setItem('gm.play.v2', JSON.stringify({ speed: sp })), speed);
  await page.goto('/play');
  await page.getByRole('group', { name: 'Trò chơi' }).getByRole('button', { name: game, exact: true }).click();
  await page.getByRole('group', { name: 'Đối thủ' }).getByRole('radio', { name: 'Người với người' }).check();
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
}

const turnText = (page: Page) => page.locator('.turn-text');
const turns = (page: Page) => page.getByRole('list', { name: /Danh sách lượt/ }).getByRole('listitem');

test('Kalah: hai người trên một máy, rải hạt và đi thêm lượt', async ({ page }) => {
  await start(page, 'Kalah');
  const board = page.getByRole('group', { name: 'Bàn Kalah, mỗi bên 6 hố' });
  await expect(turnText(page)).toHaveText('Lượt của người chơi đỏ: chọn một hố bên mình');

  // Hố 3 của người chơi đỏ có 4 hạt: hạt cuối vào kho nên đỏ đi thêm lượt.
  await board.getByRole('button', { name: /^Hố 3 của người chơi đỏ, 4 hạt, bấm để rải/ }).click();
  await expect(board.getByRole('img', { name: 'Kho của người chơi đỏ, 1 hạt' })).toBeVisible();
  await expect(turnText(page)).toHaveText('Lượt của người chơi đỏ: chọn một hố bên mình');
  // Hố của người chơi xanh chưa bấm được.
  await expect(board.getByRole('button', { name: /của người chơi xanh dương.*bấm để rải/ })).toHaveCount(0);

  // Bàn phím: focus hố 1 (vẫn 4 hạt) rồi Enter; hạt cuối rơi vào hố 5 nên tới lượt người chơi xanh.
  const pit1 = board.getByRole('button', { name: /^Hố 1 của người chơi đỏ, 4 hạt/ });
  await pit1.focus();
  await page.keyboard.press('Enter');
  await expect(turnText(page)).toHaveText('Lượt của người chơi xanh dương: chọn một hố bên mình');

  // Người chơi xanh đi một hố bất kỳ còn bấm được.
  await board.getByRole('button', { name: /của người chơi xanh dương.*bấm để rải/ }).first().click();
  await expect(turnText(page)).not.toHaveText('Lượt của người chơi xanh dương: chọn một hố bên mình');
  await expect.poll(() => turns(page).count()).toBeGreaterThanOrEqual(2);
  await expect(turns(page).first()).toContainText('rải hố 3 (4 hạt), hạt cuối vào kho nên đi thêm lượt, rải hố 1 (4 hạt)');
});

test('Ô ăn quan: chọn ô rồi chọn hướng, hai bên thay lượt', async ({ page }) => {
  await start(page, 'Ô ăn quan');
  const board = page.getByRole('group', { name: 'Bàn Ô ăn quan: 10 ô dân và 2 ô quan' });
  await expect(board.getByRole('img', { name: 'Ô quan bên trái, còn quan, 0 dân' })).toBeVisible();
  await expect(turnText(page)).toHaveText('Lượt của người chơi đỏ: chọn ô dân rồi chọn hướng rải');

  // Đỏ: chọn ô 5, rải sang phải (bằng chuột).
  await board.getByRole('button', { name: 'Ô dân 5 của người chơi đỏ, 5 dân' }).click();
  const dirs = page.getByRole('group', { name: 'Rải ô 5 theo hướng nào?' });
  await expect(dirs).toBeVisible();
  await dirs.getByRole('button', { name: 'Rải sang phải' }).click();
  await expect(turnText(page)).toHaveText('Lượt của người chơi xanh dương: chọn ô dân rồi chọn hướng rải');

  // Xanh: dùng bàn phím — focus một ô bấm được, Enter để chọn, Esc để chọn lại, rồi chọn hướng trái.
  const blue = board.locator('[data-cell][role="button"]:not([aria-disabled])').first();
  await blue.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: /theo hướng nào\?$/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: /theo hướng nào\?$/ })).toHaveCount(0);
  await blue.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Rải sang trái' }).click();
  await expect(turnText(page)).toHaveText(/^Lượt của người chơi đỏ|kết thúc|thắng|Hoà/);

  await expect.poll(() => turns(page).count()).toBeGreaterThanOrEqual(2);
  await expect(turns(page).first()).toContainText('Người chơi đỏ bốc ô 5 rải sang phải');
  await expect(page.locator('.oaq-player').first()).toContainText(/dân/);
});

test('Ô ăn quan: rải từng bước, bỏ qua hoạt ảnh và xem lại nước vừa đi', async ({ page }) => {
  await start(page, 'Ô ăn quan', 'slow');
  const board = page.getByRole('group', { name: 'Bàn Ô ăn quan: 10 ô dân và 2 ô quan' });
  await board.getByRole('button', { name: 'Ô dân 5 của người chơi đỏ, 5 dân' }).click();
  await page.getByRole('button', { name: 'Rải sang phải' }).click();
  await expect(turnText(page)).toHaveText(/^Người chơi đỏ đang rải, còn cầm \d+$/);
  await page.getByRole('button', { name: 'Bỏ qua hoạt ảnh' }).click();
  await expect(turnText(page)).toHaveText('Lượt của người chơi xanh dương: chọn ô dân rồi chọn hướng rải');
  await page.getByRole('button', { name: 'Xem lại nước vừa đi' }).click();
  await expect(turnText(page)).toHaveText(/^Người chơi đỏ đang rải/);
});

test('Nối điểm tạo ô: nối cạnh, khép ô thì đi tiếp', async ({ page }) => {
  await start(page, 'Nối điểm tạo ô');
  const board = page.getByRole('group', { name: 'Lưới 3×3 ô' });
  const edge = (name: string) => board.getByRole('button', { name: `${name}, chưa nối`, exact: true });
  await expect(turnText(page)).toHaveText('Lượt của người chơi đỏ: nối một cạnh');

  // Ô trên trái có các cạnh: ngang hàng điểm 1, ngang hàng điểm 2, dọc cột điểm 1, dọc cột điểm 2.
  await edge('cạnh ngang ở hàng điểm 1, giữa cột 1 và 2').click(); // đỏ
  await edge('cạnh ngang ở hàng điểm 2, giữa cột 1 và 2').click(); // xanh
  await edge('cạnh dọc ở cột điểm 1, giữa hàng 1 và 2').click(); // đỏ
  await expect(turnText(page)).toHaveText('Lượt của người chơi xanh dương: nối một cạnh');
  // Xanh khép ô bằng bàn phím: focus cạnh dọc cột 2 rồi Enter.
  await edge('cạnh dọc ở cột điểm 2, giữa hàng 1 và 2').focus();
  await page.keyboard.press('Enter');
  await expect(board.getByRole('button', { name: /cạnh dọc ở cột điểm 2, giữa hàng 1 và 2, người chơi xanh dương đã nối/ })).toBeVisible();
  // Khép được ô nên xanh đi tiếp; thanh tên ghi 1 ô cho xanh.
  await expect(turnText(page)).toHaveText('Lượt của người chơi xanh dương: nối một cạnh');
  await expect(page.locator('.seat.p2 .seat-done')).toHaveText('1 ô');
  await expect.poll(() => turns(page).count()).toBe(4);
  await expect(turns(page).nth(3)).toContainText('khép 1 ô');
});

test('trang hướng dẫn có nút Chơi mở đúng game và luật', async ({ page }) => {
  await page.goto('/guide/o-an-quan');
  await expect(page.getByRole('heading', { level: 1, name: 'Ô ăn quan' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Quan non' })).toBeVisible();
  await page.getByRole('link', { name: 'Chơi Ô ăn quan' }).click();
  await expect(page.getByRole('button', { name: 'Đổi trò chơi (đang chọn: Ô ăn quan)' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Luật' })).toHaveValue('chuan');
});

test('phả hệ: ba game đã có nút Chơi nên hiện màu, họ mancala vẫn xám', async ({ page }) => {
  await page.goto('/guide/tree');
  for (const name of ['Kalah', 'Ô ăn quan', 'Nối điểm tạo ô']) {
    const node = page.locator('button.lt-node', { hasText: name }).first();
    await expect(node).toBeAttached();
    await expect(node).not.toHaveClass(/is-off/);
  }
  await expect(page.locator('button.lt-node', { hasText: 'Mancala' }).first()).toHaveClass(/is-off/);
});

test('Kalah: focus một hố thì đánh dấu ô hạt cuối sẽ rơi vào', async ({ page }) => {
  await start(page, 'Kalah');
  const board = page.getByRole('group', { name: 'Bàn Kalah, mỗi bên 6 hố' });
  // Hố 3 có 4 hạt: hạt cuối rơi vào kho của người đi.
  await board.getByRole('button', { name: /^Hố 3 của người chơi đỏ/ }).focus();
  await expect(board.getByRole('img', { name: /Kho của người chơi đỏ/ })).toHaveClass(/is-preview/);
});

test('nút tốc độ cạnh bàn đổi lần lượt các mức', async ({ page }) => {
  await start(page, 'Kalah', 'fast');
  const speed = page.getByRole('button', { name: /^Tốc độ ván đấu:/ });
  await expect(speed).toHaveText('Tốc độ ván đấu: Nhanh');
  await speed.click();
  await expect(speed).toHaveText('Tốc độ ván đấu: Tức thì');
  await speed.click();
  await expect(speed).toHaveText('Tốc độ ván đấu: Chậm');
});
