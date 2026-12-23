import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Cờ gánh, Oware, Đột phá, Cáo và chó săn: hai người thay lượt trên cùng một máy, bằng cả chuột và bàn phím. */

async function start(page: Page, game: string, rule?: string) {
  await page.goto('/play');
  await page.getByRole('group', { name: 'Trò chơi' }).getByRole('button', { name: game, exact: true }).click();
  await page.getByRole('group', { name: 'Đối thủ' }).getByRole('radio', { name: 'Người với người' }).check();
  if (rule) await page.getByRole('combobox', { name: 'Luật' }).selectOption({ label: rule });
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
  await page.getByRole('button', { name: 'Lịch sử' }).click();
}

const turnText = (page: Page) => page.locator('.turn-text');
const turns = (page: Page) => page.getByRole('list', { name: /Danh sách lượt/ }).getByRole('listitem');
const seat = (page: Page, n: 1 | 2) => page.locator(`.seat.p${n} .seat-done`);

/** Bàn theo tên, ô theo hàng và cột, và cách đi một quân bằng chuột. */
function boardOf(page: Page, name: string | RegExp) {
  const board = page.getByRole('group', { name });
  const square = (r: number, c: number) => board.getByRole('button', { name: new RegExp(`^Hàng ${r}, cột ${c},`) });
  const go = async (r1: number, c1: number, r2: number, c2: number) => {
    if ((await square(r1, c1).getAttribute('aria-pressed')) !== 'true') await square(r1, c1).click();
    await square(r2, c2).click();
    await expect(square(r2, c2)).toHaveAccessibleName(/nước vừa đi/);
  };
  return { board, square, go };
}

test('Cờ gánh: mở, buộc gánh và đổi màu quân', async ({ page }) => {
  await start(page, 'Cờ gánh', 'Có luật mở');
  const { board, square, go } = boardOf(page, /^Bàn Cờ gánh/);
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: đi một quân');
  await expect(seat(page, 1)).toHaveText('8 quân');

  // Đen rời điểm giữa hàng 1, để hở chỗ gánh ở hàng 2, cột 2.
  await go(1, 3, 2, 3);
  await expect(turnText(page)).toHaveText('Lượt của người chơi trắng: phải gánh vào chỗ vừa mở');
  await expect(page.getByRole('status').filter({ hasText: 'phải gánh vào chỗ vừa mở' })).toBeAttached();
  await expect(square(2, 2)).toHaveAccessibleName(/trống, chỗ vừa mở, phải đi vào/);
  await expect(board.getByRole('button', { name: /bấm để chọn|đang chọn/ })).toHaveCount(1);
  await go(3, 1, 2, 2);
  await expect(seat(page, 1)).toHaveText('6 quân');
  await expect(seat(page, 2)).toHaveText('10 quân');
  await expect(square(2, 1)).toHaveAccessibleName(/quân trắng, vừa đổi màu/);
  await expect(turns(page).last()).toContainText('đi từ hàng 3, cột 1 tới hàng 2, cột 2, gánh 2 quân');

  await go(1, 2, 1, 3);
  await go(2, 3, 2, 4);
  await go(1, 1, 1, 2);
  await go(2, 1, 1, 1);
  await expect(turnText(page)).toHaveText('Người chơi trắng thắng.');
  await expect(seat(page, 1)).toHaveText('0 quân');
});

test('Oware: rải bằng chuột và bàn phím, ăn hố có 2 hoặc 3 hạt', async ({ page }) => {
  await start(page, 'Oware', 'Luật chuẩn');
  const board = page.getByRole('group', { name: 'Bàn Oware, mỗi bên 6 hố' });
  const pit = (n: number, who: string) => board.getByRole('button', { name: new RegExp(`^Hố ${n} của người chơi ${who},`) });
  await expect(turnText(page)).toHaveText('Lượt của người chơi đỏ: chọn một hố bên mình');
  await pit(5, 'đỏ').focus();
  await page.keyboard.press('Enter');
  await expect(turnText(page)).toHaveText('Lượt của người chơi xanh dương: chọn một hố bên mình');
  await expect(pit(3, 'xanh dương')).toHaveAccessibleName(/5 hạt, bấm để rải, hạt cuối rơi vào đây/);
  for (const [n, who] of [[4, 'xanh dương'], [6, 'đỏ'], [4, 'xanh dương'], [1, 'đỏ'], [5, 'xanh dương']] as const) {
    await expect(pit(n, who)).toHaveAccessibleName(/bấm để rải/);
    await pit(n, who).click();
  }
  await expect(turns(page).last()).toContainText('ăn 4 hạt');
  await expect(seat(page, 2)).toHaveText('4 hạt');
  await expect(board.getByRole('img', { name: 'Hạt ăn được của người chơi xanh dương: 4 hạt' })).toBeVisible();
});

test('Đột phá: bàn phím, bị chắn thì không đi thẳng, ăn chéo', async ({ page }) => {
  await start(page, 'Đột phá');
  const { square, go } = boardOf(page, 'Bàn Đột phá 8×8');
  await square(2, 2).focus();
  await page.keyboard.press('Enter');
  await expect(square(2, 2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(square(2, 2)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(square(3, 2)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(turnText(page)).toHaveText('Lượt của người chơi trắng: đi một quân');

  await go(7, 8, 6, 8);
  await go(3, 2, 4, 2);
  await go(6, 8, 5, 8);
  await go(4, 2, 5, 2);
  await go(5, 8, 4, 8);
  await go(5, 2, 6, 2);
  await go(4, 8, 3, 8);
  await square(6, 2).click();
  await expect(square(7, 2)).not.toHaveAccessibleName(/bấm để/);
  await expect(square(7, 3)).toHaveAccessibleName(/quân trắng, bấm để ăn quân này/);
  await square(7, 3).click();
  await expect(seat(page, 2)).toHaveText('15 quân');
  await expect(turns(page).last()).toContainText('đi từ hàng 6, cột 2 tới hàng 7, cột 3, ăn 1 quân');
});

test('Cáo và chó săn: cáo được chọn sẵn, lọt tới hàng trên cùng thì thắng', async ({ page }) => {
  await start(page, 'Cáo và chó săn');
  const { square, go } = boardOf(page, 'Bàn Cáo và chó săn 8×8');
  await expect(turnText(page)).toHaveText('Lượt của người chơi cáo: đi một quân');
  await expect(square(8, 5)).toHaveAccessibleName(/quân cáo, đang chọn/);
  await expect(square(1, 2)).toHaveAccessibleName(/quân chó săn/);
  // Cáo dùng bàn phím: mũi tên chỉ đi qua ô tối.
  await square(8, 5).focus();
  await page.keyboard.press('ArrowUp');
  await expect(square(7, 6)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(turnText(page)).toHaveText('Lượt của người chơi chó săn: đi một quân');

  // Chó bỏ trống ô hàng 1, cột 6; cáo đi vòng bên phải rồi lọt vào đó.
  await go(1, 6, 2, 5);
  await go(7, 6, 6, 7);
  await go(2, 5, 3, 4);
  await go(6, 7, 5, 8);
  await go(1, 2, 2, 1);
  await go(5, 8, 4, 7);
  await go(2, 1, 3, 2);
  await go(4, 7, 3, 8);
  await go(3, 2, 4, 1);
  await go(3, 8, 2, 7);
  await go(4, 1, 5, 2);
  await go(2, 7, 1, 6);
  await expect(turnText(page)).toHaveText('Người chơi cáo thắng.');
});

test('hướng dẫn: nút Chơi mở đúng game; phả hệ hiện màu', async ({ page }) => {
  for (const [slug, title, rules] of [['co-ganh', 'Cờ gánh', 1], ['oware', 'Oware', 1], ['dot-pha', 'Đột phá', 0], ['cao-va-cho-san', 'Cáo và chó săn', 0]] as const) {
    await page.goto(`/guide/${slug}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await page.getByRole('link', { name: `Chơi ${title}` }).click();
    await expect(page.getByRole('button', { name: `Đổi trò chơi (đang chọn: ${title})` })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Luật' })).toHaveCount(rules);
  }
  await page.goto('/guide/tree');
  for (const name of ['Cờ gánh', 'Đột phá (Breakthrough)', 'Cáo và chó săn']) {
    const node = page.locator('button.lt-node', { hasText: name }).first();
    await expect(node).toBeAttached();
    await expect(node).not.toHaveClass(/is-off/);
  }
});

test('điện thoại 390px: bàn không tràn ngang', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const game of ['Cờ gánh', 'Oware', 'Đột phá', 'Cáo và chó săn']) {
    await page.goto('/play');
    await page.getByRole('group', { name: 'Trò chơi' }).getByRole('button', { name: game, exact: true }).click();
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    const wrap = page.locator('.board-wrap');
    await expect(wrap).toBeVisible();
    expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
