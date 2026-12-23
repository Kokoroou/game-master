import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Cờ Mill, Cờ lật, Cờ đam: hai người thay lượt trên cùng một máy, chơi bằng cả chuột và bàn phím. */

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

test('Cờ Mill: đặt quân, xếp cối, bắt quân', async ({ page }) => {
  await start(page, 'Cờ Mill');
  const board = page.getByRole('group', { name: /^Bàn Cờ Mill/ });
  const point = (name: string) => board.getByRole('button', { name: new RegExp(`^${name},`) });
  await expect(turnText(page)).toHaveText('Lượt của người chơi trắng: đặt một quân');
  await expect(seat(page, 1)).toHaveText('9 chờ đặt');

  await point('góc trên trái vòng ngoài').click(); // trắng
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: đặt một quân');
  await point('giữa cạnh trái vòng ngoài').click(); // đen
  await point('giữa cạnh trên vòng ngoài').click(); // trắng
  await point('giữa cạnh trái vòng giữa').click(); // đen
  // Trắng xếp cối bằng bàn phím: từ điểm giữa cạnh trên, mũi tên phải tới góc trên phải.
  await expect(turnText(page)).toHaveText('Lượt của người chơi trắng: đặt một quân');
  await point('giữa cạnh trên vòng ngoài').focus();
  await page.keyboard.press('ArrowRight');
  await expect(point('góc trên phải vòng ngoài')).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(turnText(page)).toHaveText('Người chơi trắng xếp được cối: bắt một quân đối thủ');
  await expect(page.getByRole('status').filter({ hasText: 'Người chơi trắng xếp được cối' })).toBeAttached();
  await expect(board.getByRole('button', { name: /bấm để bắt/ })).toHaveCount(2);
  await point('giữa cạnh trái vòng ngoài').click();
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: đặt một quân');
  await expect(point('giữa cạnh trái vòng ngoài')).toHaveAccessibleName(/trống/);
  await expect(seat(page, 2)).toHaveText('7 chờ đặt');
  await expect(turns(page).nth(4)).toContainText('xếp được cối, bắt quân ở giữa cạnh trái vòng ngoài');
});

test('Cờ lật: lật quân, đếm quân và bỏ lượt khi bí', async ({ page }) => {
  await start(page, 'Cờ lật', 'Bàn 6×6');
  const board = page.getByRole('group', { name: 'Bàn Cờ lật 6×6' });
  const square = (cell: number) => board.getByRole('button', { name: new RegExp(`^Hàng ${Math.floor(cell / 6) + 1}, cột ${(cell % 6) + 1},`) });
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: đặt một quân');
  await expect(board.getByRole('button', { name: /bấm để đặt quân/ })).toHaveCount(4);

  // Chuỗi nước dẫn tới thế bí của Đen (nước hợp lệ do engine kiểm).
  const moves = [9, 22, 29, 23, 28, 34, 19, 8, 1, 35];
  for (const [i, c] of moves.entries()) {
    if (i === 1) {
      await expect(seat(page, 1)).toHaveText('4 quân');
      await expect(seat(page, 2)).toHaveText('1 quân');
    }
    await expect(square(c)).toHaveAccessibleName(/bấm để đặt quân/);
    if (i % 2) {
      await square(c).focus();
      await page.keyboard.press('Enter');
    } else await square(c).click();
    await expect(square(c)).toHaveAccessibleName(/nước vừa đi/);
  }
  await expect(turnText(page)).toHaveText('Người chơi đen không có ô nào đặt được, phải bỏ lượt');
  // Đang dùng bàn phím trên bàn nên focus chuyển tới nút bỏ lượt.
  const pass = page.getByRole('button', { name: 'Bỏ lượt', exact: true });
  await expect(pass).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(turnText(page)).toHaveText('Lượt của người chơi trắng: đặt một quân');
  await expect(pass).toHaveCount(0);
  await expect(turns(page).last()).toContainText('Người chơi đen không có ô nào đặt được nên bỏ lượt');
});

test('Cờ đam: chọn quân rồi chọn đích, bắt buộc ăn và ăn tiếp', async ({ page }) => {
  await start(page, 'Cờ đam');
  const board = page.getByRole('group', { name: 'Bàn Cờ đam 8×8' });
  const square = (r: number, c: number) => board.getByRole('button', { name: new RegExp(`^Hàng ${r}, cột ${c},`) });
  const go = async (r1: number, c1: number, r2: number, c2: number) => {
    await square(r1, c1).click();
    await square(r2, c2).click();
    await expect(square(r2, c2)).toHaveAccessibleName(/nước vừa đi/);
  };
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: đi một quân');

  // Bàn phím: chọn quân, Esc bỏ chọn, chọn lại rồi sang ô đích.
  await square(3, 2).focus();
  await page.keyboard.press('Enter');
  await expect(square(3, 2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(square(3, 2)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(square(4, 1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(turnText(page)).toHaveText('Lượt của người chơi trắng: đi một quân');

  await go(6, 3, 5, 4); // trắng
  await go(2, 1, 3, 2); // đen
  await go(5, 4, 4, 3); // trắng: đưa quân ra trước mặt đen
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: bắt buộc ăn quân');
  await go(3, 4, 5, 2); // đen ăn quân ở hàng 4, cột 3
  await expect(seat(page, 2)).toHaveText('11 quân');
  await go(6, 1, 4, 3); // trắng ăn lại, còn ăn tiếp được
  await expect(turnText(page)).toHaveText('Người chơi trắng phải ăn tiếp bằng quân ở hàng 4, cột 3');
  await expect(square(4, 3)).toHaveAttribute('aria-pressed', 'true');
  // Quân phải ăn tiếp đã được chọn sẵn: chỉ cần bấm ô đích.
  await board.getByRole('button', { name: /bấm để nhảy ăn tới đây/ }).first().click();
  await expect(seat(page, 1)).toHaveText('10 quân');
  await expect(turns(page).nth(5)).toContainText(/ăn 1 quân, nhảy từ hàng 4, cột 3/);
});

test('hướng dẫn: nút Chơi mở đúng game, Cờ đam không có ô chọn luật', async ({ page }) => {
  for (const [slug, title] of [['co-mill', 'Cờ Mill'], ['co-lat', 'Cờ lật'], ['co-dam', 'Cờ đam']] as const) {
    await page.goto(`/guide/${slug}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await page.getByRole('link', { name: `Chơi ${title}` }).click();
    await expect(page.getByRole('button', { name: `Đổi trò chơi (đang chọn: ${title})` })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Luật' })).toHaveCount(slug === 'co-dam' ? 0 : 1);
  }
});

test('phả hệ: ba game hiện màu', async ({ page }) => {
  await page.goto('/guide/tree');
  // 'Cờ đam 8×8': danh mục còn có 'Cờ đam quốc tế' chưa chơi được.
  for (const name of ['Cờ Mill', 'Cờ lật', 'Cờ đam 8×8']) {
    const node = page.locator('button.lt-node', { hasText: name }).first();
    await expect(node).toBeAttached();
    await expect(node).not.toHaveClass(/is-off/);
  }
});

test('điện thoại 390px: bàn không tràn ngang', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const game of ['Cờ Mill', 'Cờ lật', 'Cờ đam']) {
    await page.goto('/play');
    await page.getByRole('group', { name: 'Trò chơi' }).getByRole('button', { name: game, exact: true }).click();
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    const wrap = page.locator('.board-wrap');
    await expect(wrap).toBeVisible();
    expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
