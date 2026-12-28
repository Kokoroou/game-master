import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const level = (version: string) => ({ enabled: true, version });
const game = (major: number) => ({ defaultLevel: 'medium', levels: { easy: level(`${major}.1`), medium: level(`${major}.2`), hard: level(`${major}.3`) } });
const config = () => ({ games: { mnk: game(9), chess: game(11) } });

async function fakeAdmin(page: Page, ratings: unknown = null, path = '/admin#bots/chess/stats') {
  const saved: unknown[] = [];
  await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
  await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 20, total: 0 } }));
  await page.route('**/api/admin/lots', (r) => r.fulfill({ json: { now: 0, campaigns: [], scales: [], open: [], recent: [] } }));
  await page.route('**/api/admin/bots', (r) => {
    if (r.request().method() === 'PUT') {
      saved.push(r.request().postDataJSON());
      return r.fulfill({ json: { config: r.request().postDataJSON(), updatedAt: 1 } });
    }
    return r.fulfill({ json: { config: config(), updatedAt: null, defaults: config(), stats: {}, sampledGames: 0, unverifiedGames: 0, ratings } });
  });
  await page.goto(path);
  return saved;
}

test('hành trình: chọn game, xem biểu đồ, chỉnh web, rồi tới API', async ({ page }) => {
  const saved = await fakeAdmin(page, null, '/admin');
  await page.getByRole('tab', { name: 'Bot' }).click();
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.getByLabel('Tìm game').fill('co vua');
  await page.getByRole('link', { name: /Cờ vua/ }).click();

  await expect(page).toHaveURL(/#bots\/chess\/stats$/);
  await expect(page.getByRole('heading', { name: 'Cờ vua' })).toBeFocused();
  const chess = page.getByRole('region', { name: 'Bảng kết quả Cờ vua' });
  await expect(chess.getByRole('row', { name: /Chess GM Bot 0\.1 Released/ })).toContainText('Ngẫu nhiên');
  await expect(page.getByText('Máy chủ chưa có số liệu.')).toBeVisible();
  // Lệnh của một job đấu đúng game này.
  const jobs = page.getByRole('region', { name: 'Job theo game' });
  await expect(jobs.getByRole('row', { name: /Cờ vua/ })).toContainText('--only chess --dispatch --upload');

  await page.getByRole('link', { name: 'Tiếp: Cấu hình web →' }).click();
  await expect(page).toHaveURL(/#bots\/chess\/web$/);
  await page.getByLabel('Phiên bản bot mức Khó cho Cờ vua').selectOption('11.2');
  await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
  await expect(page.getByText('Đã lưu cấu hình bot.')).toBeVisible();
  const want = config();
  want.games.chess.levels.hard.version = '11.2';
  expect(saved).toEqual([want]);

  await page.getByRole('link', { name: 'Tiếp: Cấu hình API →' }).click();
  await expect(page.getByText('API chưa nhận game này (game có may rủi).')).toBeVisible();
  await page.getByRole('link', { name: 'Xong, chọn game khác' }).click();
  await expect(page).toHaveURL(/#bots$/);
  await expect(page.getByRole('link', { name: /Cờ vua/ })).toBeFocused();
});

test('địa chỉ cũ vẫn mở đúng game; game nhiều thang chọn bằng nút', async ({ page }) => {
  await fakeAdmin(page, null, '/admin#bots/web/mnk');
  await expect(page.getByLabel('Phiên bản bot mức Dễ cho Cờ caro')).toBeVisible();
  await page.goto('/admin#bots/ratings/gomoku');
  await page.reload();
  const tables = page.getByRole('region', { name: /^Bảng kết quả ./ });
  await expect(tables).toHaveCount(1);
  await page.getByRole('button', { name: 'Cờ caro 15×15', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Bảng kết quả Cờ caro 15×15', exact: true })).toBeVisible();
});

test('lưu ở trang một game vẫn gửi mọi thay đổi và nói rõ; điền gốc chỉ game đang mở', async ({ page }) => {
  const saved = await fakeAdmin(page, null, '/admin#bots/chess/web');
  await page.getByLabel('Phiên bản bot mức Khó cho Cờ vua').selectOption('11.2');
  await page.getByRole('link', { name: '← Tất cả game' }).click();
  await expect(page.getByRole('link', { name: /Cờ vua/ })).toContainText('chưa lưu');
  await page.getByRole('link', { name: /Cờ caro(?! đúng)/ }).click();
  await page.getByRole('link', { name: /Cấu hình web$/ }).click();
  await expect(page.getByText('Lưu cấu hình sẽ lưu cả thay đổi chưa lưu của: Cờ vua.')).toBeVisible();
  await page.getByLabel('Phiên bản bot mức Dễ cho Cờ caro').selectOption('9.2');
  await page.getByRole('button', { name: 'Điền giá trị gốc cho game này' }).click();
  await expect(page.getByLabel('Phiên bản bot mức Dễ cho Cờ caro')).toHaveValue('9.1');
  await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
  await expect(page.getByText('Đã lưu cấu hình bot.')).toBeVisible();
  const want = config();
  want.games.chess.levels.hard.version = '11.2';
  expect(saved).toEqual([want]);
});

test('ba bước của một game vừa màn 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await fakeAdmin(page);
  for (const step of ['stats', 'web', 'api']) {
    await page.goto(`/admin#bots/chess/${step}`);
    await expect(page.getByRole('heading', { name: 'Cờ vua' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test('số liệu lấy từ bản admin tải lên; phần thiếu là chưa đo', async ({ page }) => {
  const openskill = { mu: 31.5, sigma: 1.8, ordinal: 26.1, status: 'ranked', wins: 40, draws: 10, losses: 10, opponents: 10, first_games: 30 };
  // Bản tải lên vẫn mang trường Elo như máy chủ lưu; trang không hiện chúng.
  const bots = [{ version: '11.3', bot: 'guided:5000', bound: 'at_least', elo: 2222, ci95: [2222, null], games: 60, openskill }];
  await fakeAdmin(page, { uploadedAt: Date.UTC(2026, 11, 22), data: { scales: [{ id: 'chess', bots }] } });
  await expect(page.getByText(/bản tải lên lúc/)).toBeVisible();
  const chess = page.getByRole('region', { name: 'Bảng kết quả Cờ vua' });
  await expect(chess.getByRole('row', { name: /11\.3 Hard/ })).toContainText('26.1 (31.5 ± 1.8)');
  await expect(chess.getByRole('row', { name: /11\.1 Easy/ })).toContainText('—');
  await expect(page.getByRole('columnheader', { name: 'Elo' })).toHaveCount(0);
  await expect(page.getByText(/Elo|2222/)).toHaveCount(0);
});

test('bảng xếp hạng hiện OpenSkill, trạng thái, thắng hoà thua, thời gian đo được và lợi thế đi trước', async ({ page }) => {
  const openskill = { mu: 31.5, sigma: 1.8, ordinal: 26.1, status: 'ranked', wins: 7, draws: 2, losses: 1, opponents: 10, first_games: 5 };
  const bots = [{ version: '11.3', bot: 'guided:5000', bound: 'estimate', elo: 2222, ci95: [2100, 2300], games: 10, openskill }];
  const scale = {
    id: 'chess',
    bots,
    balance: { games: 80, first_score: 0.625, draw_rate: 0.3, advantage: 'slight' },
    timing: [{ bot: 'guided:5000', bins: Array.from({ length: 48 }, (_, i) => (i === 30 ? 9 : 0)) }],
  };
  await fakeAdmin(page, { uploadedAt: 1, data: { scales: [scale] } });
  const chess = page.getByRole('region', { name: 'Bảng kết quả Cờ vua' });
  const row = chess.getByRole('row', { name: /11\.3 Hard/ });
  await expect(row).toContainText('26.1 (31.5 ± 1.8)');
  await expect(row).toContainText('đã xếp hạng');
  // Số vòng nằm trong ngoặc cùng thuật toán, không có cột riêng.
  await expect(row).toContainText('(5000 vòng)');
  await expect(chess.getByRole('columnheader', { name: 'Số vòng' })).toHaveCount(0);
  await expect(row).toContainText('7 / 2 / 1');
  // Một cột thời gian, lấy từ số đo.
  await expect(chess.getByRole('columnheader', { name: /Thời gian mỗi nước/ })).toHaveCount(1);
  await expect(row).toContainText(/ms \/ .*ms/);
  await expect(chess.getByRole('rowheader').first()).toContainText('11.3');
  await expect(page.getByText('Ghế đi trước ghi 62.5% điểm, hoà 30.0%, trên 80 ván giữa các bot biết tìm kiếm: đi trước lợi nhẹ.')).toBeVisible();
});

/** Bản tải lên đủ trường: ván chẵn do bot `a` đi trước. */
function fullRatings() {
  const timing = (bot: string, bin: number) => ({ bot, bins: Array.from({ length: 48 }, (_, i) => (i === bin ? 9 : 0)) });
  const bot = (version: string, name: string, mu: number, wins: number, draws: number, losses: number) => ({
    version, bot: name, bound: 'estimate', elo: 2222, ci95: [2100, 2300], games: wins + draws + losses,
    openskill: { mu, sigma: 2, ordinal: mu - 6, status: 'ranked', wins, draws, losses, opponents: 3, first_games: 6 },
  });
  const pair = (a_bot: string, b_bot: string, results: string) => ({ a_bot, b_bot, results });
  return {
    id: 'chess',
    bots: [bot('0.1', 'random', 10, 0, 1, 11), bot('11.1', 'guided:100', 20, 4, 2, 6), bot('11.2', 'guided:1000', 26, 7, 2, 3), bot('11.3', 'guided:5000', 31, 10, 1, 1)],
    pairs: [
      pair('random', 'guided:100', 'bbbt'), pair('random', 'guided:1000', 'bbbb'), pair('random', 'guided:5000', 'bbbb'),
      pair('guided:100', 'guided:1000', 'abdb'), pair('guided:100', 'guided:5000', 'bbbb'), pair('guided:1000', 'guided:5000', 'abdb'),
    ],
    balance: { games: 12, first_score: 0.625, draw_rate: 0.25, advantage: null },
    timing: [timing('random', 0), timing('guided:100', 16), timing('guided:1000', 22), timing('guided:5000', 27)],
  };
}

test('đấu sức: mỗi game một trang biểu đồ vẽ từ ván đã tải lên; chọn game bằng hình', async ({ page }) => {
  await fakeAdmin(page, { uploadedAt: 1, data: { scales: [fullRatings()] } });
  await expect(page.getByRole('heading', { name: 'Cờ vua' })).toBeVisible();
  const chess = page.getByRole('link', { name: 'Cờ vua', exact: true });
  await expect(chess).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('figure', { name: 'Năng lực', exact: true }).getByRole('img', { name: /Chess GM Bot 11\.3: Sức mạnh 1\.00, Tốc độ/ })).toBeVisible();
  // guided:5000 là bot b của cả ba cặp nên đi trước ở ván lẻ.
  await expect(page.getByRole('img', { name: 'Chess GM Bot 11.3, Đi trước: Thắng 6, Hoà 0, Thua 0' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Chess GM Bot 11.3, Đi sau: Thắng 4, Hoà 1, Thua 1' })).toBeVisible();
  // Bảng xếp hạng: bot điểm cao đứng trên.
  const top = page.getByRole('figure', { name: 'Bảng xếp hạng' }).locator('.bot-board li');
  await expect(top).toHaveCount(4);
  await expect(top.first()).toContainText('Chess GM Bot 11.3');
  await expect(page.getByRole('img', { name: /Chess GM Bot 11\.1: Trung vị/ })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Đi trước thắng 50%, Hoà 25%, Đi sau thắng 25%' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Đối đầu' }).getByRole('row', { name: /Chess GM Bot 11\.3 100% 100% 63%/ })).toBeVisible();
  await expect(page.getByText(/Elo|2222/)).toHaveCount(0);

  // Thang chưa có số: không vẽ hình nào, bảng vẫn còn.
  await page.getByRole('link', { name: 'Cờ caro', exact: true }).click();
  await expect(page).toHaveURL(/#bots\/mnk\/stats$/);
  await page.getByRole('button', { name: 'Cờ caro 15×15', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Bảng kết quả Cờ caro 15×15', exact: true })).toBeVisible();
  await expect(page.getByRole('figure')).toHaveCount(0);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`biểu đồ đấu sức vừa màn 360px (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 360, height: 740 });
    await fakeAdmin(page, { uploadedAt: 1, data: { scales: [fullRatings()] } });
    await expect(page.getByRole('figure')).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

for (const [path, tab, card, vs] of [
  ['/admin', 'Bot', /Cờ caro/, 'Đối đầu'],
  ['/en/admin', 'Bots', /Caro|Gomoku|Tic/, 'Head to head'],
] as const) {
  const back = path === '/admin' ? 'Quay lại' : 'Back';
  test(`chi tiết một bot trên ${path}: phiên bản, đối đầu, lịch sử điểm ở màn 320px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const asked: string[] = [];
    await page.route('**/api/admin/me', (r) => r.fulfill({ json: { admin: { email: 'admin@example.com' } } }));
    await page.route(/\/api\/admin\/users(\?|$)/, (r) => r.fulfill({ json: { items: [], page: 1, pageSize: 20, total: 0 } }));
    await page.route('**/api/admin/bots', (r) => r.fulfill({ json: { config: config(), updatedAt: null, defaults: config(), stats: {}, sampledGames: 0, unverifiedGames: 0, ratings: null } }));
    await page.route('**/api/admin/lots', (r) => r.fulfill({ json: { now: 0, campaigns: [], scales: [], open: [], recent: [] } }));
    await page.route('**/api/admin/bot-detail?*', (r) => {
      asked.push(new URL(r.request().url()).search);
      return r.fulfill({
        json: {
          opponents: [{ bot: 'random', wins: 30, draws: 10, losses: 0, lastAt: 1 }],
          otherRulesGames: 4,
          history: [{ uploadedAt: 1_700_000_000_000, elo: 1500, bound: 'estimate', games: 40, ordinal: 12.34 }],
        },
      });
    });
    await page.goto(path);
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await page.getByRole('link', { name: card }).first().click();
    await page.getByRole('link', { name: 'TicTacToe GM Bot 9.1' }).click();

    await expect(page.getByRole('heading', { name: 'TicTacToe GM Bot 9.1' })).toBeFocused();
    await expect(page.getByRole('img', { name: /GM Bot 0\.1: \S+ 30, \S+ 10, \S+ 0/ })).toBeVisible();
    await page.getByText(path === '/admin' ? 'Bảng số liệu' : 'Data table').first().click();
    await expect(page.getByRole('region', { name: vs }).getByRole('row', { name: /GM Bot 0\.1/ })).toContainText('30 / 10 / 0');
    await expect(page.getByRole('region', { name: vs })).toContainText('88%');
    await expect(page.getByText('12.3', { exact: true })).toBeVisible();
    // Các bảng của trang chi tiết vừa khung, không phải cuộn ngang trong khung.
    expect(await page.locator('.table-scroll').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).length)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await page.getByRole('button', { name: '9.2', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'TicTacToe GM Bot 9.2' })).toBeVisible();
    await expect.poll(() => asked.length).toBe(2);
    expect(new URLSearchParams(asked[1]).get('scale')).toBe('tictactoe');
    expect(new URLSearchParams(asked[0]).get('bot')).not.toBe(new URLSearchParams(asked[1]).get('bot'));

    await page.getByRole('button', { name: back }).click();
    await expect(page.getByRole('link', { name: 'TicTacToe GM Bot 9.1' })).toBeVisible();
  });
}

test('cấu hình web: bản xếp theo OpenSkill giảm dần, tỉ lệ đi theo bản đang chọn', async ({ page }) => {
  const skill = (ordinal: number) => ({ mu: ordinal + 5, sigma: 1.6, ordinal, status: 'ranked', wins: 1, draws: 0, losses: 0, opponents: 1, first_games: 1 });
  const bot = (version: string, name: string, ordinal: number) => ({ version, bot: name, games: 1, openskill: skill(ordinal) });
  const bots = [bot('11.1', 'guided:100', 20), bot('11.2', 'guided:1000', 26), bot('11.3', 'guided:5000', 31)];
  const record = (humanWins: number, botWins: number) => ({ games: humanWins + botWins, humanWins, botWins, draws: 0 });
  await fakeAdmin(page, null, '/admin#bots/chess/web');
  await page.route('**/api/admin/bots', (r) =>
    r.fulfill({
      json: {
        config: config(), updatedAt: null, defaults: config(), sampledGames: 4, unverifiedGames: 0,
        stats: { chess: { '11.1': record(3, 1), '11.3': record(0, 4) } },
        ratings: { uploadedAt: 0, data: { scales: [{ id: 'chess', bots }] } },
      },
    }),
  );
  await page.reload();
  const easy = page.getByLabel('Phiên bản bot mức Dễ cho Cờ vua');
  await expect(easy.locator('option').first()).toHaveText(/^11\.3 · .* · OpenSkill 31\.0 · ≈ /);
  const values = await easy.locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  expect(values.slice(0, 3)).toEqual(['11.3', '11.2', '11.1']);
  const row = page.getByRole('row', { name: /^Dễ/ });
  await expect(row).toContainText('75% / 25% / 0%');
  await easy.selectOption('11.3');
  await expect(row).toContainText('0% / 100% / 0%');
  await easy.selectOption('11.2');
  await expect(row).not.toContainText('%');
});

test('cấu hình API: thời gian cam kết, chỉ bản đủ nhẹ mới chọn được, lưu riêng', async ({ page }) => {
  const skill = (ordinal: number) => ({ mu: ordinal + 5, sigma: 1.6, ordinal, status: 'ranked', wins: 1, draws: 0, losses: 0, opponents: 1, first_games: 1 });
  const bots = [{ version: '11.1', bot: 'guided:100', games: 1, openskill: skill(20) }, { version: '3.1', bot: 'greedy', games: 1, openskill: skill(24) }];
  const off = { games: { chess: { realtime: null } } };
  const entry = (version: string, bot: string, cpuMs: number) => ({ version, bot, cpuMs, runs: cpuMs <= 5 });
  const saved: unknown[] = [];
  await fakeAdmin(page, null, '/admin#bots/chess/api');
  await page.route('**/api/admin/bots', (r) =>
    r.fulfill({
      json: {
        config: config(), updatedAt: null, defaults: config(), stats: {}, sampledGames: 0, unverifiedGames: 0,
        ratings: { uploadedAt: 0, data: { scales: [{ id: 'chess', bots }] } },
        api: { config: off, updatedAt: null, defaults: off, maxCpuMs: 5, bots: { chess: [entry('11.1', 'guided:100', 88), entry('3.1', 'greedy', 3.7)] } },
      },
    }),
  );
  await page.route('**/api/admin/bots/api', (r) => {
    saved.push(r.request().postDataJSON());
    return r.fulfill({ json: { config: r.request().postDataJSON(), updatedAt: 1 } });
  });
  await page.reload();
  const tiers = page.getByRole('region', { name: 'Bot theo tier của API' });
  await expect(tiers.getByRole('row', { name: /^deep/ })).toContainText('trên 10 giây, dưới 1 phút');
  const pick = page.getByLabel('Phiên bản bot mức realtime cho Cờ vua');
  await expect(pick.locator('option')).toHaveCount(2);
  await pick.selectOption('3.1');
  await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
  await expect(page.getByText('Đã lưu cấu hình bot.')).toBeVisible();
  expect(saved).toEqual([{ games: { chess: { realtime: '3.1' } } }]);
  await expect(page.getByRole('region', { name: 'So sánh các bản' }).getByRole('row', { name: /11\.1/ })).toContainText('Quá nặng');
});
