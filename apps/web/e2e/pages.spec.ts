import { expect, test } from './fixtures';

const PAGES = [
  { path: '/', lang: 'vi', heading: /Đổi luật/ },
  { path: '/guide', lang: 'vi' },
  { path: '/en', lang: 'en', heading: /Change the rules/ },
  { path: '/en/guide', lang: 'en' },
  { path: '/developers', lang: 'vi' },
  { path: '/en/developers', lang: 'en' },
  { path: '/developers/playground', lang: 'vi' },
  { path: '/en/developers/playground', lang: 'en' },
];

for (const { path, lang, heading } of PAGES) {
  test(`trang ${path} hiển thị`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.ok()).toBe(true);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    const h1 = page.getByRole('main').getByRole('heading', { level: 1 });
    await expect(h1).toBeVisible();
    if (heading) await expect(h1).toHaveText(heading);
  });
}

for (const { path, prefix, links } of [
  { path: '/', prefix: '', links: ['Mở trang chơi', 'Mở Studio', 'Đọc hướng dẫn API'] },
  { path: '/en', prefix: '/en', links: ['Open the play page', 'Open the Studio', 'Read the API guide'] },
]) {
  test(`trang chủ ${path} có ba lối vào`, async ({ page }) => {
    await page.goto(path);
    const main = page.getByRole('main');
    for (const [i, root] of ['/play', '/studio', '/developers'].entries()) {
      await expect(main.getByRole('link', { name: links[i] })).toHaveAttribute('href', `${prefix}${root}`);
    }
  });
}

test('tìm game trong Hướng dẫn không cần gõ dấu', async ({ page }) => {
  await page.goto('/guide');
  const box = page.getByRole('searchbox', { name: 'Tìm game' });
  await box.fill('co vay');
  await expect(page.getByRole('main').getByRole('heading', { level: 3 })).toHaveText(['Cờ vây']);
  await box.fill('zzzz');
  await expect(page.getByRole('status')).toHaveText('Không có game nào khớp.');
});

test('trang chủ, Hướng dẫn và API không cuộn ngang trên màn hẹp', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  for (const path of ['/', '/en', '/developers', '/guide']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test('trang game: hình, ba ý nhìn nhanh, phần dài gập và mở được từ mục lục', async ({ page }) => {
  await page.goto('/guide/co-ganh');
  const main = page.getByRole('main');
  await expect(main.locator('.guide-hero [data-art="co-ganh"]')).toBeVisible();
  await expect(main.getByRole('region', { name: 'Nhìn nhanh' }).getByRole('term')).toHaveText(['Bàn và quân', 'Mỗi lượt', 'Để thắng']);
  await expect(main.getByRole('img', { name: /Thế khai cuộc/ })).toBeVisible();
  // Luật chơi luôn hiện; mục mẹo gập sẵn rồi mở khi bấm ở mục lục.
  await expect(main.getByRole('heading', { level: 3, name: 'Gánh', exact: true })).toBeVisible();
  const tip = main.getByRole('heading', { level: 3, name: '1. Mở để dụ' });
  await expect(tip).toBeHidden();
  await page.getByRole('navigation', { name: 'Mục lục trang' }).getByRole('link', { name: '1. Mở để dụ' }).click();
  await expect(tip).toBeVisible();
});

test('Hướng dẫn: mỗi game trong danh sách có hình; trang game không cuộn ngang ở 320px', async ({ page }) => {
  await page.goto('/guide');
  const items = page.locator('.guide-grid li');
  await expect(page.locator('.guide-grid li [data-art]')).toHaveCount(await items.count());
  await page.setViewportSize({ width: 320, height: 720 });
  for (const path of ['/guide', '/guide/co-vua', '/guide/co-tuong', '/guide/texas-holdem', '/guide/ludo', '/en/guide/luzhanqi']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test('Hướng dẫn: lọc theo dòng game, bấm lại thì bỏ lọc', async ({ page }) => {
  await page.goto('/guide');
  const main = page.getByRole('main');
  const chip = main.getByRole('button', { name: 'Rải hạt' });
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(main.getByRole('heading', { level: 3 })).toHaveText(['Kalah', 'Ô ăn quan', 'Oware', 'Congkak']);
  await chip.click();
  await expect(main.getByRole('heading', { level: 3, name: 'Cờ caro' })).toBeVisible();
});
