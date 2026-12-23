import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';

const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
const openBlocks = (page: Page) => page.locator('.lt-block:visible');

test('Hướng dẫn: link phả hệ thấy ngay không phải cuộn, trước danh sách game', async ({ page }) => {
  for (const [path, name, height] of [['/guide', /Xem phả hệ game/, 844], ['/en/guide', /See the game family tree/, 720]] as const) {
    await page.setViewportSize({ width: 390, height });
    await page.goto(path);
    const link = page.getByRole('main').getByRole('link', { name });
    await expect(link).toBeInViewport();
    const first = page.getByRole('main').getByRole('heading', { level: 2 }).first();
    expect((await link.boundingBox())!.y).toBeLessThan((await first.boundingBox())!.y);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`${path}/tree`));
  }
});

test('lưới họ game: chơi được trước, tên theo A–Z, thẻ cùng một cỡ', async ({ page }) => {
  await page.goto('/guide/tree');
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['Chơi được trên web', 'Chưa chơi được']);
  for (const list of await page.locator('.lt-cards').all()) {
    const names = await list.locator('.lt-card-name').allTextContents();
    expect(names).toEqual([...names].sort(new Intl.Collator('vi').compare));
  }
  const sizes = await page.locator('.lt-card').evaluateAll((els) => els.map((e) => `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
  expect(sizes.length).toBeGreaterThan(10);
  expect(new Set(sizes).size).toBe(1);
  await expect(openBlocks(page)).toHaveCount(0);
});

test('mở một họ bằng bàn phím, cuộn xuống đáy vẫn quay lại và chuyển họ được', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/guide/tree');
  await page.getByRole('link', { name: /^Cờ caro/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#mnk$/);
  await expect(openBlocks(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Họ Cờ caro' })).toBeFocused();
  await expect(page.locator('.lt-card').first()).toBeHidden();

  await page.mouse.wheel(0, 5000);
  const back = page.getByRole('button', { name: 'Tất cả họ game' });
  const select = page.getByRole('combobox', { name: 'Chuyển họ game' });
  await expect(back).toBeInViewport();
  await expect(select).toBeInViewport();

  await select.selectOption({ label: 'Cờ cá ngựa' });
  await expect(page).toHaveURL(/#ludo$/);
  await expect(page.getByRole('region', { name: 'Họ Cờ cá ngựa' })).toBeVisible();
  await expect(openBlocks(page)).toHaveCount(1);

  await back.click();
  await expect(page).toHaveURL(/\/guide\/tree\/?$/);
  await expect(page.getByRole('link', { name: /^Cờ cá ngựa/ })).toBeFocused();

  // Nút Back/Forward của trình duyệt đi qua các màn.
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Họ Cờ cá ngựa' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('region', { name: 'Họ Cờ caro' })).toBeVisible();
});

test('link sâu mở đúng họ; chi tiết có link luật; Esc đóng chi tiết rồi về danh sách', async ({ page }) => {
  await page.goto('/guide/tree#ludo%2Fra-quan-1-6');
  await expect(page.getByRole('region', { name: 'Họ Cờ cá ngựa' })).toBeVisible();
  await page.goto('/guide/tree#mnk');
  const node = page.locator('button.lt-node:visible', { hasText: 'Cờ caro' }).first();
  await node.click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('link', { name: 'Đọc luật đầy đủ' })).toHaveAttribute('href', '/guide/caro');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(node).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(openBlocks(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Cờ caro/ })).toBeFocused();
});

test('họ chỉ có một mục mở luôn chi tiết', async ({ page }) => {
  await page.goto('/guide/tree');
  await page.getByRole('link', { name: /^Backgammon/ }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Backgammon' })).toBeVisible();
});

test('tìm họ game không cần gõ dấu, kể cả theo tên game trong họ', async ({ page }) => {
  await page.goto('/guide/tree');
  const box = page.getByRole('searchbox', { name: 'Tìm họ game hoặc game' });
  await box.fill('co tuong');
  await expect(page.locator('.lt-card-name')).toHaveText(['Cờ vua']);
  await box.fill('zzzz');
  await expect(page.getByRole('status').filter({ hasText: 'Không có họ game nào khớp.' })).toBeVisible();
});

test('320px: không cuộn ngang ở danh sách họ và ở mỗi họ (vi, en)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  for (const path of ['/guide/tree', '/en/guide/tree']) {
    await page.goto(path);
    await noOverflow(page);
    const keys = await page.locator('.lt-card').evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
    for (const key of keys) {
      await page.goto(`${path}${key}`);
      await expect(openBlocks(page)).toHaveCount(1);
      await noOverflow(page);
    }
  }
});

test.describe('không có JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('hiện đủ sơ đồ mọi họ', async ({ page }) => {
    await page.goto('/guide/tree');
    const blocks = page.locator('.lt-block');
    expect(await blocks.count()).toBeGreaterThan(10);
    await expect(openBlocks(page)).toHaveCount(await blocks.count());
    await expect(page.locator('.lt-finder')).toBeHidden();
    await expect(page.getByRole('list', { name: 'Chú giải' })).toBeVisible();
  });
});
