/// <reference types="node" />
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const rate = (r: number) => ({ rate: r, ci95: [r - 0.02, r + 0.02] });
const play = { bot: 'mcts:200', games: 80, seats: [rate(0.55), rate(0.35)], draws: rate(0.1), truncated: rate(0.02), length: { median: 30, p95: 50 } };
const report = {
  players: 2,
  cells: 225,
  random: { ...play, bot: 'random', games: 500 },
  strong: play,
  skill: { bot: 'mcts:200', games: 100, wins: rate(0.9), draws: rate(0.02), fairShare: 0.5 },
};

/** `/api/studio` giả có trạng thái: chuyển luật ra bản nháp hợp lệ, xếp hàng, rồi có báo cáo khi tải lại. */
async function fakeStudio(page: Page) {
  const state = { used: 0, drafts: [] as Record<string, unknown>[], jobs: [] as Record<string, unknown>[], calls: [] as string[] };
  const studio = () => ({
    credits: { limit: 20, used: state.used, resetsAt: Date.UTC(2026, 11, 24), convertCost: 1, evaluateCost: 5 },
    limits: { rulesChars: 8000, drafts: 20, openJobs: 3 },
    aiAvailable: true,
    bases: [{ id: 'mnk', name: 'm,n,k-game' }],
    drafts: state.drafts,
    jobs: state.jobs,
  });
  await page.route(/\/api\/studio(\/.*)?$/, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const key = `${req.method()} ${path}`;
    state.calls.push(key);
    if (key === 'GET /api/studio') return route.fulfill({ json: studio() });
    if (key === 'POST /api/studio/drafts') {
      const body = req.postDataJSON() as { title: string; rules: string };
      state.used += 1;
      const draft = {
        id: 'd1',
        title: body.title,
        rules: body.rules,
        mode: 'variant',
        base: 'mnk',
        status: 'valid',
        updatedAt: 0,
        expiresAt: 0,
        spec: '{"id":"u-d1"}',
        check: {
          ok: true,
          errors: [],
          warnings: [],
          notes: ['<img src=x onerror=alert(1)>'],
          info: { cells: 225, players: { min: 2, max: 2 }, playouts: { games: 8, finished: 8, moves: 300 } },
        },
      };
      state.drafts = [draft];
      return route.fulfill({ status: 201, json: { draft } });
    }
    if (key === 'POST /api/studio/jobs') {
      state.used += 5;
      const job = { id: 'j1', title: 'Caro thử', status: 'done', error: null, createdAt: 0 };
      state.jobs = [job];
      return route.fulfill({ status: 201, json: { job } });
    }
    if (key === 'GET /api/studio/jobs/j1') return route.fulfill({ json: { job: { ...state.jobs[0], report } } });
    return route.fulfill({ status: 404, json: { error: { code: 'not_found' } } });
  });
  return state;
}

test('từ menu: tải tệp luật, chuyển đổi, đánh giá và xem báo cáo', async ({ page }) => {
  const state = await fakeStudio(page);
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Chính' }).getByRole('link', { name: 'Studio' }).click();
  await expect(page.getByText('Chỉ tải lên luật do bạn viết')).toBeVisible();
  await expect(page.getByText('còn 20/20')).toBeVisible();

  await page.getByLabel('Tải tệp luật').setInputFiles({ name: 'Caro thử.md', mimeType: 'text/markdown', buffer: Buffer.from('Ai tạo năm quân liền nhau thì thua.') });
  await expect(page.getByLabel('Tên game')).toHaveValue('Caro thử');
  await expect(page.getByLabel('Luật chơi')).toHaveValue('Ai tạo năm quân liền nhau thì thua.');
  await page.getByRole('button', { name: 'Chuyển thành Rule Spec (1 credit)' }).click();
  await expect(page.getByText('Engine chấp nhận spec này.')).toBeVisible();
  // Lời của AI chỉ là chữ, không thành thẻ HTML.
  await expect(page.getByText('<img src=x onerror=alert(1)>')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải spec' }).click();
  expect((await download).suggestedFilename()).toBe('caro-thu.spec.json');

  await page.getByRole('button', { name: 'Đánh giá cân bằng (5 credit)' }).click();
  await expect(page.getByText('còn 14/20')).toBeVisible();
  await page.getByRole('button', { name: 'Xem báo cáo: Caro thử' }).click();
  await expect(page.getByRole('heading', { name: 'Báo cáo: Caro thử' })).toBeVisible();
  await expect(page.getByText('Ghế đi trước ghi 60% điểm').first()).toBeVisible();
  expect(state.calls).toContain('POST /api/studio/jobs');
});

test('chưa đăng nhập thì mời đăng nhập; trang tiếng Anh', async ({ page }) => {
  await page.route(/\/api\/studio$/, (route) => route.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: 'x' } } }));
  await page.goto('/en/studio');
  await expect(page.getByText('Sign in to use the Studio.')).toBeVisible();
});

const repoSpec = (game: string) => JSON.parse(readFileSync(new URL(`../../../games/${game}/spec.json`, import.meta.url), 'utf8')) as Record<string, any>;

/** `/api/studio` giả có sẵn một bản nháp hợp lệ để mở và chơi thử; ghi lại mọi lời gọi ghi. */
async function oneDraft(page: Page, spec: object, base: string | null) {
  const writes: string[] = [];
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith('/api/') && r.method() !== 'GET') writes.push(`${r.method()} ${path}`);
  });
  const summary = { id: 'd1', title: '<b>Thử</b>', mode: base ? 'variant' : 'new', base, status: 'valid', updatedAt: 0, expiresAt: 0 };
  const draft = { ...summary, rules: 'x', spec: JSON.stringify(spec), check: { ok: true, errors: [], warnings: [], notes: [], info: null } };
  await page.route(/\/api\/studio(\/.*)?$/, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/studio/drafts/d1') return route.fulfill({ json: { draft } });
    return route.fulfill({
      json: {
        credits: { limit: 20, used: 0, resetsAt: 0, convertCost: 1, evaluateCost: 5 },
        limits: { rulesChars: 8000 },
        aiAvailable: true,
        bases: [],
        drafts: [summary],
        jobs: [],
      },
    });
  });
  return writes;
}

const tictactoe = () => {
  const spec = repoSpec('mnk');
  for (const p of spec['parameters']) p.default = 3;
  return spec;
};

test('chơi thử bản nháp hai người trên một máy tới khi thắng, không gửi gì lên máy chủ', async ({ page }) => {
  const writes = await oneDraft(page, tictactoe(), 'mnk');
  await page.goto('/studio');
  await page.getByRole('button', { name: 'Mở: <b>Thử</b>' }).click();
  await page.getByRole('button', { name: 'Bắt đầu ván thử' }).click();
  const board = page.getByRole('group', { name: 'Bàn cờ 3 hàng, 3 cột' });
  for (const [r, c] of [[1, 1], [2, 1], [1, 2], [2, 2], [1, 3]]) {
    await board.getByRole('button', { name: `Hàng ${r}, cột ${c}, trống` }).click();
  }
  await expect(page.getByText('người chơi X thắng.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Ván thử mới' }).click();
  await expect(board.getByRole('button', { name: /trống/ })).toHaveCount(9);
  // Mở ván mới giữa lúc bot đang đi không được báo lỗi.
  await page.getByLabel('Đối thủ').selectOption('random');
  await page.getByRole('button', { name: 'Ván thử mới' }).click();
  await board.getByRole('button', { name: 'Hàng 1, cột 1, trống' }).click();
  await page.getByRole('button', { name: 'Ván thử mới' }).click();
  await expect(board.getByRole('button', { name: /trống/ })).toHaveCount(9);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('đấu bot với bản nháp; hai phần Viết luật và Cân bằng tách nhau; không cuộn ngang ở 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const writes = await oneDraft(page, repoSpec('breakthrough'), 'breakthrough');
  await page.goto('/en/studio');
  await page.getByRole('button', { name: 'Open: <b>Thử</b>' }).click();
  await page.getByLabel('Opponent').selectOption('simple');
  await page.getByRole('button', { name: 'Start a test game' }).click();
  await page.getByRole('button', { name: /^Row 2, column 1, .*press to select/ }).click();
  await page.getByRole('button', { name: /^Row 3, column 1, .*press to move here/ }).click();
  await expect(page.getByText('Turn: you (black).')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Row 6, .*last move/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await page.getByRole('tab', { name: 'Balance' }).click();
  await expect(page.getByRole('heading', { name: 'Balance evaluations' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'New draft' })).toBeHidden();
  await page.getByRole('tab', { name: 'Balance' }).press('ArrowLeft');
  await expect(page.getByRole('heading', { name: 'New draft' })).toBeVisible();
  expect(writes).toEqual([]);
});

test('spec không bàn nào vẽ được thì báo rõ thay vì vẽ bàn hỏng', async ({ page }) => {
  await oneDraft(page, repoSpec('ludo'), null);
  await page.goto('/studio');
  await page.getByRole('button', { name: 'Mở: <b>Thử</b>' }).click();
  await expect(page.getByText('Chưa chơi thử được spec này trên web')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bắt đầu ván thử' })).toHaveCount(0);
});
