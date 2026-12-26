import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Alquerque, Fanorona, Cáo và ngỗng, Cờ hổ và dê, Tafl: hai người thay lượt trên cùng một máy, bằng chuột và bàn phím. */

async function start(page: Page, game: string) {
  await page.goto('/play');
  await page.getByRole('group', { name: 'Trò chơi' }).getByRole('button', { name: game, exact: true }).click();
  await page.getByRole('group', { name: 'Đối thủ' }).getByRole('radio', { name: 'Người với người' }).check();
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
}

const turnText = (page: Page) => page.locator('.turn-text');
const turns = (page: Page) => page.getByRole('list', { name: /Danh sách lượt/ }).getByRole('listitem');
const seat = (page: Page, n: 1 | 2) => page.locator(`.seat.p${n} .seat-done`);

function boardOf(page: Page, name: RegExp) {
  const board = page.getByRole('group', { name });
  const square = (r: number, c: number) => board.getByRole('button', { name: new RegExp(`^Hàng ${r}, cột ${c},`) });
  const pick = async (r1: number, c1: number, r2: number, c2: number) => {
    if ((await square(r1, c1).getAttribute('aria-pressed')) !== 'true') await square(r1, c1).click();
    await square(r2, c2).click();
  };
  const go = async (r1: number, c1: number, r2: number, c2: number) => {
    await pick(r1, c1, r2, c2);
    await expect(square(r2, c2)).toHaveAccessibleName(/nước vừa đi/);
  };
  return { board, square, pick, go };
}

test('Alquerque: buộc ăn, ăn bằng bàn phím', async ({ page }) => {
  await start(page, 'Alquerque');
  const { square, go } = boardOf(page, /^Bàn Alquerque/);
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: đi một quân');
  await go(2, 2, 3, 3);
  await expect(turnText(page)).toHaveText('Lượt của người chơi trắng: bắt buộc ăn quân');
  await square(4, 4).focus();
  await page.keyboard.press('Enter');
  await expect(square(2, 2)).toHaveAccessibleName(/trống, bấm để đi và ăn quân/);
  for (const key of ['ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowLeft']) await page.keyboard.press(key);
  await expect(square(2, 2)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(seat(page, 1)).toHaveText('11 quân');
  await expect(turns(page).last()).toContainText('nhảy từ hàng 4, cột 4 tới hàng 2, cột 2, ăn 1 quân');
});

test('Fanorona: chọn ăn tiến hay ăn lùi, ăn tiếp rồi dừng', async ({ page }) => {
  await start(page, 'Fanorona');
  const { square, pick } = boardOf(page, /^Bàn Fanorona/);
  await pick(3, 4, 3, 5);
  const ask = page.getByRole('group', { name: 'Ăn dãy quân nào?' });
  await expect(ask.getByRole('button', { name: 'Ăn tiến: 1 quân' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  await expect(square(3, 5)).toBeFocused();
  await page.keyboard.press('Enter');
  await ask.getByRole('button', { name: 'Ăn lùi: 1 quân' }).click();
  await expect(seat(page, 2)).toHaveText('21 quân');
  await expect(turns(page).first()).toContainText('ăn lùi 1 quân');
  const stop = page.getByRole('button', { name: 'Dừng ăn, nhường lượt' });
  if (await stop.isVisible()) await stop.click();
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: bắt buộc ăn quân');
});

test('Cáo và ngỗng: cáo được chọn sẵn, ăn rồi dừng; ngỗng vây được cáo', async ({ page }) => {
  await start(page, 'Cáo và ngỗng');
  const { square, go } = boardOf(page, /^Bàn Cáo và ngỗng/);
  await expect(turnText(page)).toHaveText('Lượt của người chơi ngỗng: đi một quân');
  await go(3, 3, 4, 3);
  await expect(square(4, 4)).toHaveAccessibleName(/quân cáo, đang chọn/);
  await square(4, 2).click();
  await expect(seat(page, 1)).toHaveText('12 quân');
  await go(3, 4, 4, 4);
  await go(4, 2, 4, 1);
  await go(3, 2, 4, 2);
  await go(4, 1, 4, 3);
  await expect(turnText(page)).toHaveText('Người chơi cáo được ăn tiếp hoặc dừng');
  await page.getByRole('button', { name: 'Dừng ăn, nhường lượt' }).click();
  await expect(turnText(page)).toHaveText('Lượt của người chơi ngỗng: đi một quân');

  await start(page, 'Cáo và ngỗng');
  const again = boardOf(page, /^Bàn Cáo và ngỗng/);
  for (const [a, b, c, d] of [[3, 1, 4, 1], [4, 4, 4, 3], [3, 4, 4, 4], [4, 3, 4, 2], [4, 1, 5, 1], [4, 2, 4, 1], [3, 7, 4, 7], [4, 1, 3, 1], [4, 4, 4, 3], [3, 1, 4, 1], [4, 3, 4, 2], [4, 1, 3, 1], [4, 2, 4, 1]] as const) await again.go(a, b, c, d);
  await expect(turnText(page)).toHaveText('Người chơi ngỗng thắng.');
});

test('Cờ hổ và dê: đặt dê bằng một lần bấm, hổ nhảy ăn', async ({ page }) => {
  await start(page, 'Cờ hổ và dê');
  const { square, go } = boardOf(page, /^Bàn Cờ hổ và dê/);
  await expect(turnText(page)).toHaveText('Lượt của người chơi dê: đặt một con (còn 20)');
  await expect(seat(page, 1)).toHaveText('20 chờ đặt');
  await square(2, 2).click();
  await expect(seat(page, 1)).toHaveText('19 chờ đặt');
  await go(1, 1, 3, 3);
  await expect(seat(page, 2)).toHaveText('đã ăn 1');
  await expect(square(2, 2)).toHaveAccessibleName(/trống, bấm để đặt dê/);
});

test('Tafl: ngai và ô góc chỉ dành cho vua; kẹp quân; vua tới góc thì thắng', async ({ page }) => {
  await start(page, 'Tafl');
  const { square, go } = boardOf(page, /^Bàn Tafl/);
  await expect(square(6, 6)).toHaveAccessibleName('Hàng 6, cột 6, ngai, vua phe thủ');
  await square(1, 4).click();
  await expect(square(1, 2)).toHaveAccessibleName(/bấm để đi/);
  await expect(square(1, 1)).toHaveAccessibleName('Hàng 1, cột 1, ô góc, trống');
  await square(1, 4).click();
  const defence = [[5, 7, 3, 7], [5, 6, 5, 10], [6, 6, 5, 6], [5, 6, 5, 8], [5, 8, 3, 8], [3, 8, 3, 11], [3, 11, 1, 11]] as const;
  for (const [k, [a, b, c, d]] of defence.entries()) {
    // Phe công chỉ đi qua đi lại một quân.
    await go(k % 2 ? 10 : 11, 4, k % 2 ? 11 : 10, 4);
    await go(a, b, c, d);
  }
  await expect(turnText(page)).toHaveText('Người chơi phe thủ thắng.');
});

const TITLES = [['alquerque', 'Alquerque'], ['fanorona', 'Fanorona'], ['fox-and-geese', 'Cáo và ngỗng'], ['bagh-chal', 'Cờ hổ và dê'], ['tafl', 'Tafl']] as const;

test('hướng dẫn: nút Chơi mở đúng game', async ({ page }) => {
  for (const [slug, title] of TITLES) {
    await page.goto(`/guide/${slug}`);
    await page.getByRole('link', { name: /^Chơi / }).first().click();
    await expect(page.getByRole('button', { name: `Đổi trò chơi (đang chọn: ${title})` })).toBeVisible();
  }
});

test('điện thoại 390px: bàn không tràn ngang', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [, title] of TITLES) {
    await start(page, title);
    const wrap = page.locator('.board-wrap');
    await expect(wrap).toBeVisible();
    expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
