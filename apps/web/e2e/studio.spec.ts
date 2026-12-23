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
