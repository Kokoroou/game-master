import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Cờ vua, Cờ tướng: hai người thay lượt trên cùng một máy, bằng cả chuột và bàn phím. */

async function start(page: Page, game: string) {
  await page.goto('/play');
  await page.getByRole('group', { name: 'Trò chơi' }).getByRole('radio', { name: game, exact: true }).check();
  await expect(page.getByText('Hai người thay lượt trên thiết bị này.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Đối thủ' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
  await page.getByRole('button', { name: 'Lịch sử' }).click();
}

const turnText = (page: Page) => page.locator('.turn-text');
const turns = (page: Page) => page.getByRole('list', { name: /Danh sách lượt/ }).getByRole('listitem');
const seat = (page: Page, n: 1 | 2) => page.locator(`.seat.p${n} .seat-done`);

function boardOf(page: Page, name: string | RegExp, prefix: (at: string) => string) {
  const board = page.getByRole('group', { name });
  const square = (at: string) => board.getByRole('button', { name: new RegExp(`^${prefix(at)},`) });
  const pick = async (from: string, to: string) => {
    if ((await square(from).getAttribute('aria-pressed')) !== 'true') await square(from).click();
    await square(to).click();
  };
  const go = async (...moves: [string, string][]) => {
    for (const [from, to] of moves) {
      await pick(from, to);
      await expect(square(to)).toHaveAccessibleName(/nước vừa đi/);
    }
  };
  return { board, square, pick, go };
}
const chess = (page: Page) => boardOf(page, 'Bàn Cờ vua 8×8', (at) => at);
const xiangqi = (page: Page) => boardOf(page, /^Bàn Cờ tướng/, (at) => `Hàng ${at.split('.')[0]}, cột ${at.split('.')[1]}`);

test('Cờ vua: chiếu hết', async ({ page }) => {
  await start(page, 'Cờ vua');
  const { square, go } = chess(page);
  await expect(turnText(page)).toHaveText('Lượt của người chơi trắng: đi một quân');
  await expect(square('g1')).toHaveAccessibleName('g1, mã trắng, bấm để chọn');
  await go(['e2', 'e4'], ['e7', 'e5'], ['d1', 'h5'], ['b8', 'c6'], ['f1', 'c4'], ['g8', 'f6']);
  await square('h5').click();
  await expect(square('f7')).toHaveAccessibleName('f7, tốt đen, bấm để ăn quân này');
  await square('f7').click();
  await expect(turnText(page)).toHaveText('Người chơi trắng thắng.');
  await expect(square('e8')).toHaveAccessibleName('e8, vua đen, đang bị chiếu');
  await expect(turns(page).last()).toContainText('đi hậu từ h5 tới f7, ăn tốt, chiếu hết');
  await expect(seat(page, 2)).toHaveText('15 quân');
  await expect(page.getByText('Máy chủ chưa lưu được ván của game này')).toBeVisible();
});

test('Cờ vua: bắt qua đường, bị chiếu, nhập thành', async ({ page }) => {
  await start(page, 'Cờ vua');
  const { square, go } = chess(page);
  await go(['e2', 'e4'], ['a7', 'a6'], ['e4', 'e5'], ['d7', 'd5']);
  await square('e5').click();
  await expect(square('d6')).toHaveAccessibleName('d6, trống, bấm để bắt tốt qua đường');
  await square('d6').click();
  await expect(square('d5')).toHaveAccessibleName(/^d5, trống/);
  await go(['c7', 'd6'], ['f1', 'b5']);
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: đang bị chiếu');
  await expect(page.getByRole('status').filter({ hasText: 'đang bị chiếu' })).toBeAttached();
  await go(['c8', 'd7'], ['g1', 'f3'], ['a6', 'b5']);
  await square('e1').click();
  await expect(square('g1')).toHaveAccessibleName('g1, trống, bấm để nhập thành');
  await square('g1').click();
  await expect(square('f1')).toHaveAccessibleName(/^f1, xe trắng/);
  await expect(turns(page).last()).toContainText('nhập thành gần (vua từ e1 tới g1)');
});

test('Cờ vua: phong cấp bằng bàn phím, Esc để chọn nước khác', async ({ page }) => {
  await start(page, 'Cờ vua');
  const { square, pick, go } = chess(page);
  await go(['a2', 'a4'], ['b7', 'b5'], ['a4', 'b5'], ['a7', 'a6'], ['b5', 'a6'], ['c8', 'b7'], ['a6', 'b7'], ['b8', 'c6']);
  await pick('b7', 'a8');
  const bar = page.getByRole('group', { name: 'Phong tốt thành quân nào?' });
  await expect(bar.getByRole('button')).toHaveText(['Phong hậu', 'Phong xe', 'Phong tượng', 'Phong mã', 'Chọn nước khác']);
  await expect(bar.getByRole('button', { name: 'Phong hậu' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(square('a8')).toBeFocused();
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: 'Phong mã' }).press('Enter');
  await expect(square('a8')).toHaveAccessibleName(/^a8, mã trắng, nước vừa đi/);
  await expect(square('a8')).toBeFocused();
  await expect(turns(page).last()).toContainText('đi tốt từ b7 tới a8, ăn xe, phong mã');
});

test('Cờ vua: hết nước mà không bị chiếu là hoà', async ({ page }) => {
  await start(page, 'Cờ vua');
  await chess(page).go(
    ['e2', 'e3'], ['a7', 'a5'], ['d1', 'h5'], ['a8', 'a6'], ['h5', 'a5'], ['h7', 'h5'], ['h2', 'h4'], ['a6', 'h6'], ['a5', 'c7'], ['f7', 'f6'],
    ['c7', 'd7'], ['e8', 'f7'], ['d7', 'b7'], ['d8', 'd3'], ['b7', 'b8'], ['d3', 'h7'], ['b8', 'c8'], ['f7', 'g6'], ['c8', 'e6'],
  );
  await expect(turnText(page)).toHaveText('Hoà: hết nước đi mà không bị chiếu.');
});

test('Cờ tướng: bàn phím, pháo ăn qua ngòi rồi chiếu hết', async ({ page }) => {
  await start(page, 'Cờ tướng');
  const { square, go } = xiangqi(page);
  await expect(turnText(page)).toHaveText('Lượt của người chơi đỏ: đi một quân');
  await square('8.2').focus();
  await page.keyboard.press('Enter');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(square('8.5')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(turnText(page)).toHaveText('Lượt của người chơi đen: đi một quân');
  await go(['1.1', '2.1']);
  await square('8.5').click();
  await expect(square('4.5')).toHaveAccessibleName('Hàng 4, cột 5, tốt đen, bấm để ăn quân này');
  await square('4.5').click();
  await expect(turns(page).last()).toContainText('đi pháo từ hàng 8, cột 5 tới hàng 4, cột 5, ăn tốt');
  // Pháo sau lấy pháo trước làm ngòi: chặn thêm quân nào thì pháo trước lại chiếu, nên là chiếu hết.
  await go(['2.1', '1.1'], ['8.8', '6.8'], ['1.1', '2.1'], ['6.8', '6.5']);
  await expect(turnText(page)).toHaveText('Người chơi đỏ thắng.');
  await expect(square('1.5')).toHaveAccessibleName(/tướng đen, đang bị chiếu/);
  await expect(turns(page).last()).toContainText('đi pháo từ hàng 6, cột 8 tới hàng 6, cột 5, chiếu hết');
  await expect(seat(page, 2)).toHaveText('15 quân');
});

test('hướng dẫn hai ngôn ngữ: nút Chơi mở đúng game; link vs=bot không bật bot', async ({ page }) => {
  for (const [slug, id, vi, en] of [['co-vua', 'chess', 'Cờ vua', 'Chess'], ['co-tuong', 'xiangqi', 'Cờ tướng', 'Xiangqi (Chinese chess)']] as const) {
    await page.goto(`/en/guide/${slug}`);
    await expect(page.getByRole('heading', { level: 1, name: en })).toBeVisible();
    await page.goto(`/guide/${slug}`);
    await expect(page.getByRole('heading', { level: 1, name: vi })).toBeVisible();
    await page.getByRole('link', { name: `Chơi ${vi}` }).click();
    await expect(page.getByRole('group', { name: 'Trò chơi' }).getByRole('radio', { name: vi, exact: true })).toBeChecked();
    await page.goto(`/play?game=${id}&vs=bot&level=easy&side=second`);
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    await expect(turnText(page)).toHaveText(/^Lượt của người chơi (trắng|đỏ)/);
  }
});

test('điện thoại 390px: bàn không tràn ngang', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const game of ['Cờ vua', 'Cờ tướng']) {
    await page.goto('/play');
    await page.getByRole('radio', { name: game, exact: true }).check();
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    const wrap = page.locator('.board-wrap');
    await expect(wrap).toBeVisible();
    expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
