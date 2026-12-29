import type { Page } from '@playwright/test';
import { expect, instantPlay, test } from './fixtures';

/** Nim, Congkak, Rắn và thang, Trò chơi hoàng gia Ur, Trò con ngỗng: chuột, bàn phím, xúc xắc và số người. */

const turnText = (page: Page) => page.locator('.turn-text');
const turns = (page: Page) => page.getByRole('list', { name: /Danh sách lượt/ }).getByRole('listitem');
const roll = (page: Page) => page.getByRole('button', { name: 'Gieo xúc xắc' });

async function fixSeed(page: Page, seed: number) {
  await page.addInitScript((n) => {
    const real = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = ((a: ArrayBufferView) => (a instanceof Uint32Array && a.length === 1 ? a.fill(n) : real(a as Uint32Array<ArrayBuffer>))) as typeof crypto.getRandomValues;
  }, seed);
}

async function start(page: Page, query: string) {
  await page.goto(`/play?${query}`);
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
}

test('Nim: lấy bằng chuột và bàn phím tới viên cuối', async ({ page }) => {
  await start(page, 'game=nim&vs=pvp');
  const board = page.getByRole('group', { name: 'Bàn Nim, 3 đống' });
  await expect(turnText(page)).toHaveText('Lượt của người chơi đỏ: lấy sỏi ở một đống');
  await board.getByRole('button', { name: 'Lấy 7 viên ở đống 3, còn lại 0' }).click();
  await expect(turns(page).last()).toContainText('lấy 7 viên ở đống 3, hết đống');
  await board.getByRole('button', { name: 'Lấy 3 viên ở đống 1, còn lại 0' }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(board.getByRole('button', { name: 'Lấy 4 viên ở đống 2, còn lại 1' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(turns(page).last()).toContainText('lấy 4 viên ở đống 2, còn 1 viên');
  await board.getByRole('button', { name: 'Lấy 3 viên ở đống 1, còn lại 0' }).click();
  await board.getByRole('button', { name: 'Lấy 1 viên ở đống 2, còn lại 0' }).click();
  await expect(turnText(page)).toHaveText('Người chơi xanh dương thắng.');
});

test('Congkak: kho của mỗi người ở bên trái họ, rải tiếp nhiều chặng', async ({ page }) => {
  await instantPlay(page);
  await start(page, 'game=congkak&vs=pvp');
  const board = page.getByRole('group', { name: 'Bàn Congkak, mỗi bên 7 hố' });
  const pit = (n: number, who: string) => board.getByRole('button', { name: new RegExp(`^Hố ${n} của người chơi ${who},`) });
  // Hàng dưới của đỏ rải theo chiều kim đồng hồ: hố 7 sát kho, nằm bên trái hố 1.
  const [first, last] = [await pit(1, 'đỏ').boundingBox(), await pit(7, 'đỏ').boundingBox()];
  expect(last!.x).toBeLessThan(first!.x);
  await pit(1, 'đỏ').click();
  await expect(turns(page).first()).toContainText('rải hố 1 (7 hạt), hạt cuối vào kho nên đi thêm lượt (kho +1)');
  await expect(turnText(page)).toHaveText('Lượt của người chơi đỏ: chọn một hố bên mình');
  await pit(3, 'đỏ').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(pit(4, 'đỏ')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(turns(page).first()).toContainText('bốc rải tiếp');
});

for (const [id, title, board] of [
  ['snakes-and-ladders', 'Rắn và thang', 'Bàn Rắn và thang 100 ô'],
  ['game-of-the-goose', 'Trò con ngỗng', 'Bàn Trò con ngỗng, đường xoắn ốc 63 ô'],
] as const) {
  test(`${title}: chọn 4 người, gieo rồi bot gieo`, async ({ page }) => {
    await fixSeed(page, 5);
    await instantPlay(page);
    await page.goto(`/play?game=${id}&vs=bot&level=easy&side=first`);
    await page.getByRole('group', { name: 'Số người' }).getByRole('radio', { name: '4 người' }).check();
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    const stage = page.getByRole('group', { name: board });
    await expect(stage.getByRole('img', { name: /^Quân .+chưa vào bàn/ })).toHaveCount(4);
    await expect(turnText(page)).toHaveText('Lượt của bạn (đỏ): gieo xúc xắc');
    await roll(page).click();
    await expect(turns(page).first()).toContainText(/gieo được .+ ô \d+/);
    await expect(turns(page).nth(3)).toContainText(/gieo được/);
    await expect(turnText(page)).toHaveText('Lượt của bạn (đỏ): gieo xúc xắc');
    await expect(page.locator('.error')).toHaveCount(0);
  });

  test(`${title}: bot đấu bot tới hết ván`, async ({ page }) => {
    await fixSeed(page, 3);
    await page.goto(`/play?game=${id}&vs=bot&level=easy`);
    await page.getByRole('group', { name: 'Đối thủ' }).getByRole('radio', { name: 'Tuỳ chỉnh' }).check();
    await page.getByRole('group', { name: 'Ghế' }).getByRole('combobox').nth(0).selectOption({ label: 'Bot Dễ' });
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    await page.getByRole('button', { name: 'Cài đặt' }).click();
    await page.getByRole('group', { name: 'Tốc độ ván đấu' }).getByRole('radio', { name: 'Tức thì' }).check();
    await expect(page.getByRole('button', { name: 'Chơi lại' })).toBeVisible({ timeout: 60_000 });
    await expect(turnText(page)).toHaveText(/^Bot .+ thắng\./);
    await expect(page.locator('.error')).toHaveCount(0);
  });
}

test('Trò chơi hoàng gia Ur: gieo, chọn quân bằng bàn phím, tự bỏ lượt khi không đi được', async ({ page }) => {
  test.slow();
  await fixSeed(page, 7);
  await start(page, 'game=royal-game-of-ur&vs=pvp');
  const board = page.getByRole('group', { name: 'Bàn Trò chơi hoàng gia Ur, 20 ô' });
  let moved = 0;
  let passed = 0;
  for (let i = 0; i < 40 && (moved < 4 || passed < 1); i++) {
    await roll(page).click();
    await expect(turnText(page)).toHaveText(/chọn quân|không có nước đi|gieo xúc xắc/);
    // Hoặc có quân để chọn, hoặc lượt tự chuyển và nút gieo hiện lại.
    const piece = board.getByRole('button').first();
    await expect(piece.or(page.locator('button:enabled', { hasText: 'Gieo xúc xắc' })).first()).toBeVisible();
    if (await piece.isVisible()) {
      await piece.focus();
      await page.keyboard.press('Enter');
      moved++;
    } else passed++;
    await expect(roll(page)).toBeEnabled();
  }
  expect(moved).toBeGreaterThanOrEqual(4);
  expect(passed).toBeGreaterThanOrEqual(1);
  await expect(turns(page).filter({ hasText: /đưa quân số \d+ vào ô/ }).first()).toBeAttached();
  await expect(page.locator('.error')).toHaveCount(0);
});

test('360px: năm bàn mới không cuộn ngang, cả tiếng Anh', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const lang of ['', '/en']) {
    for (const id of ['nim', 'congkak', 'snakes-and-ladders', 'royal-game-of-ur', 'game-of-the-goose']) {
      await page.goto(`${lang}/play?game=${id}&vs=pvp`);
      await page.getByRole('button', { name: lang ? 'Start' : 'Bắt đầu' }).click();
      await expect(page.locator('.stage .board')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${lang} ${id}`).toBeLessThanOrEqual(0);
    }
  }
});
