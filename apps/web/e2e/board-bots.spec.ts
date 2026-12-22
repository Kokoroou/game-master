import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Mười hai game bàn cờ chơi với bot. Fixture `guard` làm hỏng test nếu trang gửi ván lên một API chưa giả lập, nên mọi test
 * ở đây cũng kiểm rằng ván của các game này chỉ nằm trên máy người chơi.
 */

const GAMES = [
  ['kalah', 'Kalah', 'đỏ', 'xanh dương'],
  ['o-an-quan', 'Ô ăn quan', 'đỏ', 'xanh dương'],
  ['dots-and-boxes', 'Nối điểm tạo ô', 'đỏ', 'xanh dương'],
  ['nine-mens-morris', 'Cờ Mill', 'trắng', 'đen'],
  ['reversi', 'Cờ lật', 'đen', 'trắng'],
  ['draughts', 'Cờ đam', 'đen', 'trắng'],
  ['co-ganh', 'Cờ gánh', 'đen', 'trắng'],
  ['oware', 'Oware', 'đỏ', 'xanh dương'],
  ['breakthrough', 'Đột phá', 'đen', 'trắng'],
  ['fox-and-hounds', 'Cáo và chó săn', 'cáo', 'chó săn'],
  ['chess', 'Cờ vua', 'trắng', 'đen'],
  ['xiangqi', 'Cờ tướng', 'đỏ', 'đen'],
] as const;

const turnText = (page: Page) => page.locator('.turn-text');
const turns = (page: Page) => page.getByRole('list', { name: /Danh sách lượt/ }).getByRole('listitem');

/** Mọi seed ván là `seed`: engine và bot tất định nên ván bot đấu bot lặp lại được. */
async function fixSeed(page: Page, seed: number) {
  await page.addInitScript((n) => {
    const real = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = ((a: ArrayBufferView) => (a instanceof Uint32Array && a.length === 1 ? a.fill(n) : real(a as Uint32Array<ArrayBuffer>))) as typeof crypto.getRandomValues;
  }, seed);
}

for (const [id, title, first, second] of GAMES) {
  test(`${title}: link vs=bot, bot đi trước rồi tới lượt bạn`, async ({ page }) => {
    await page.goto(`/play?game=${id}&vs=bot&level=easy&side=second`);
    await expect(page.getByRole('group', { name: 'Trò chơi' }).getByRole('radio', { name: title, exact: true })).toBeChecked();
    await expect(page.getByRole('group', { name: 'Đối thủ' }).getByRole('radio', { name: 'Bot', exact: true })).toBeChecked();
    await expect(page.getByRole('group', { name: 'Mức bot' }).getByRole('radio', { name: 'Dễ' })).toBeChecked();
    await expect(page.getByRole('group', { name: 'Bạn cầm' }).getByRole('radio', { name: new RegExp(`${second}$`, 'i') })).toBeChecked();
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    await page.getByRole('button', { name: 'Lịch sử' }).click();
    await expect(turnText(page)).toHaveText(new RegExp(`bạn \\(${second}\\)`, 'i'));
    await expect(turns(page).first()).toContainText(new RegExp(`^\\s*(\\d+\\.?)?\\s*Bot ${first} `));
    await expect(page.locator('.error')).toHaveCount(0);
  });
}

test('Kalah: người đi, bot trả lời', async ({ page }) => {
  await page.goto('/play?game=kalah&vs=bot&level=easy&side=first');
  await page.getByRole('button', { name: 'Bắt đầu' }).click();
  await page.getByRole('button', { name: 'Lịch sử' }).click();
  await expect(turnText(page)).toHaveText('Lượt của bạn (đỏ): chọn một hố bên mình');
  await page.getByRole('button', { name: /^Hố 1 của bạn \(đỏ\), 4 hạt, bấm để rải/ }).click();
  await expect(turns(page).nth(1)).toContainText('Bot xanh dương rải hố');
  await expect(turnText(page)).toHaveText('Lượt của bạn (đỏ): chọn một hố bên mình');
});

for (const [id, rule, step] of [
  ['kalah', 'chuan', 'đi thêm lượt, rải hố'],
  ['nine-mens-morris', 'chuan', 'xếp được cối, bắt quân'],
  ['draughts', '', 'ăn 1 quân, nhảy từ'],
  ['reversi', '6x6', 'bỏ lượt'],
] as const) {
  test(`${id}: bot đấu bot tới hết ván, có lượt "${step}"; ván không gửi lên máy chủ`, async ({ page }) => {
    await fixSeed(page, 3);
    await page.goto(`/play?game=${id}${rule ? `&rule=${rule}` : ''}&vs=bot&level=easy`);
    await page.getByRole('group', { name: 'Đối thủ' }).getByRole('radio', { name: 'Tuỳ chỉnh' }).check();
    const seats = page.getByRole('group', { name: 'Ghế' }).getByRole('combobox');
    await seats.nth(0).selectOption({ label: 'Bot Dễ' });
    await page.getByRole('button', { name: 'Bắt đầu' }).click();
    await page.getByRole('button', { name: 'Cài đặt' }).click();
    await page.getByRole('group', { name: 'Tốc độ bot' }).getByRole('radio', { name: 'Tức thì' }).check();
    await page.getByRole('button', { name: 'Lịch sử' }).click();
    await expect(page.getByRole('button', { name: 'Chơi lại' })).toBeVisible({ timeout: 60_000 });
    await expect(turnText(page)).toHaveText(/^(Bot .+ thắng\.|Hoà)/);
    await expect(turns(page).filter({ hasText: step }).first()).toBeAttached();
    await expect(page.getByText('Máy chủ chưa lưu được ván của game này')).toBeVisible();
    await expect(page.locator('.error')).toHaveCount(0);
  });
}

for (const [name, query] of [
  ['Cờ lật 10×10', 'game=reversi&rule=10x10'],
  ['Cờ vua', 'game=chess'],
] as const) {
  test(`${name}: mức quá chậm bị tắt`, async ({ page }) => {
    await page.goto(`/play?${query}&vs=bot&level=hard`);
    const levels = page.getByRole('group', { name: 'Mức bot' });
    await expect(levels.getByRole('radio', { name: 'Trung bình' })).toBeChecked();
    await expect(levels.getByRole('radio', { name: 'Khó' })).toBeDisabled();
  });
}
