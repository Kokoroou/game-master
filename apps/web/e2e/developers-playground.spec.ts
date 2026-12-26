import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const SECRET = `gmk_${'z9Y8'.repeat(10)}q2W`;

interface Seen {
  method: string;
  url: string;
  authorization: string | undefined;
  body: string | null;
}

const position = (ply: number, codes: string[], terminal = false) => ({
  session_id: 's1',
  revision: 0,
  ply,
  terminal,
  game: 'mnk',
  to_move: ply % 2,
  winner: null,
  board: { board: { rows: 3, cols: 3, cells: [ply ? { piece: 'stone', owner: 0 } : null, ...Array(8).fill(null)] }, vars: {} },
  legal_moves: codes.map((code) => ({ code, move: {} })),
  note: '<img src=x onerror="window.injected=1">',
});

/** `/api/v1` giả; ghi lại mọi request của trang để kiểm khoá đi đâu. */
async function fakeV1(page: Page) {
  const seen: Seen[] = [];
  page.on('request', (r) =>
    seen.push({ method: r.method(), url: r.url(), authorization: r.headers()['authorization'], body: r.postData() }),
  );
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const key = `${req.method()} ${new URL(req.url()).pathname}`;
    if (key === 'GET /api/v1/games') {
      const games = [
        { id: 'mnk', supported: true, presets: [{ name: 'tictactoe' }] },
        { id: 'reversi', supported: true, presets: [] },
        { id: 'ludo', supported: false, presets: [] },
      ];
      return route.fulfill({ json: { games }, headers: { 'RateLimit-Remaining': '4999' } });
    }
    if (key === 'GET /api/v1/sessions') {
      return route.fulfill({ status: 401, json: { error: { code: 'invalid_api_key', message: 'Sai khoá.' } } });
    }
    if (key === 'POST /api/v1/sessions') return route.fulfill({ status: 201, json: position(0, ['a1', 'b2']) });
    if (key === 'POST /api/v1/sessions/s1/legal-moves') return route.fulfill({ json: position(1, ['a1']) });
    if (key === 'DELETE /api/v1/sessions/s1') return route.fulfill({ status: 204 });
    return route.fulfill({ status: 404, json: { error: { code: 'not_found' } } });
  });
  return seen;
}

/** Phục vụ trang kèm đúng CSP của bản build (`astro preview` không áp `_headers`). */
async function withCsp(page: Page, path: string) {
  const headers = readFileSync(new URL('../dist/_headers', import.meta.url), 'utf8');
  const csp = /Content-Security-Policy: (.*)/.exec(headers)![1]!;
  expect(csp).toContain("connect-src 'self';");
  await page.addInitScript(() => {
    const w = window as unknown as { violations: string[] };
    w.violations = [];
    document.addEventListener('securitypolicyviolation', (e) => w.violations.push(e.violatedDirective));
  });
  await page.route(`**${path}`, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } });
  });
}

/** Mọi chỗ trang có thể lưu hay để lộ khoá. */
const leaks = (page: Page) =>
  page.evaluate(async () =>
    JSON.stringify([
      { ...localStorage },
      { ...sessionStorage },
      document.cookie,
      location.href,
      history.state,
      document.documentElement.outerHTML,
      (await indexedDB.databases()).map((d) => d.name),
      await caches.keys(),
    ]),
  );

test('gọi thử: xem danh mục, tạo ván, gửi nước, xoá; khoá không bị lưu và chỉ gửi tới /api/v1', async ({ page }) => {
  const seen = await fakeV1(page);
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  await withCsp(page, '/developers/playground');
  await page.goto('/developers/playground');

  const panel = page.locator('.playground');
  const input = panel.getByLabel('Khoá API');
  await expect(input).toHaveAttribute('type', 'password');
  await expect(panel.getByRole('button', { name: 'Xem danh mục game' })).toBeDisabled();
  await input.fill(SECRET);

  await panel.getByRole('button', { name: 'Xem danh mục game' }).click();
  await expect(panel.getByRole('status')).toHaveText('GET /api/v1/games → 200');
  await expect(panel.getByText('Còn lại hôm nay: 4999 lần gọi.')).toBeVisible();
  await expect(panel.getByLabel('Game').locator('option')).toHaveText(['mnk', 'reversi']);
  await panel.getByRole('button', { name: 'Liệt kê phiên' }).click();
  await expect(panel.getByRole('status')).toHaveText('GET /api/v1/sessions → 401');
  await expect(panel.getByTestId('try-response')).toContainText('invalid_api_key');

  await panel.getByRole('button', { name: 'Tạo phiên' }).click();
  // Phản hồi hiện dạng chữ, không thành phần tử HTML.
  await expect(panel.getByTestId('try-response')).toContainText('<img src=x');
  await expect(panel.locator('img')).toHaveCount(0);
  await panel.getByRole('button', { name: 'b2' }).click();
  await expect(panel.getByRole('status')).toHaveText('POST /api/v1/sessions/s1/legal-moves → 200');
  // Request hiện đúng thứ đã gửi, khoá thay bằng chữ giữ chỗ.
  await expect(panel.getByTestId('try-request')).toContainText('Authorization: Bearer <API_KEY>');
  await expect(panel.getByTestId('try-request')).toContainText('"move": "b2"');
  await expect(panel.getByTestId('try-curl')).toContainText('Authorization: Bearer $GM_API_KEY');
  await expect(panel.getByRole('cell', { name: 'st·0' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'b2' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Xoá phiên' }).click();
  await expect(panel.getByRole('status')).toHaveText('DELETE /api/v1/sessions/s1 → 204');
  await expect(panel.getByRole('button', { name: 'Xoá phiên' })).toHaveCount(0);

  const origin = new URL(page.url()).origin;
  const withKey = seen.filter((r) => JSON.stringify(r).includes(SECRET));
  expect(withKey).toHaveLength(5);
  for (const r of withKey) {
    expect(r.url.startsWith(`${origin}/api/v1/`)).toBe(true);
    expect(r.authorization).toBe(`Bearer ${SECRET}`);
    expect(`${r.url} ${r.body}`).not.toContain(SECRET);
  }
  expect(JSON.parse(seen.find((r) => r.url.endsWith('/legal-moves'))!.body!)).toEqual({ revision: 0, ply: 0, moves: [{ move: 'b2' }] });

  expect(await leaks(page)).not.toContain(SECRET);
  expect(await page.context().storageState().then(JSON.stringify)).not.toContain(SECRET);
  expect(logs.join('\n')).not.toContain(SECRET);
  expect(await page.evaluate(() => (window as unknown as { violations: string[]; injected?: number }).violations)).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { injected?: number }).injected)).toBeUndefined();

  await page.reload();
  await expect(panel.getByLabel('Khoá API')).toHaveValue('');
});

test('gọi thử: rời trang hoặc bấm xoá thì khoá và phản hồi biến mất', async ({ page }) => {
  await fakeV1(page);
  await page.goto('/en/developers/playground');
  const panel = page.locator('.playground');
  const input = panel.getByLabel('API key');
  for (const clear of [
    () => panel.getByRole('button', { name: 'Clear the key from this page' }).click(),
    () => page.evaluate(() => void window.dispatchEvent(new Event('pagehide'))),
  ]) {
    await input.fill(SECRET);
    await panel.getByRole('button', { name: 'List games' }).click();
    await expect(panel.getByTestId('try-response')).toBeVisible();
    await clear();
    await expect(input).toHaveValue('');
    await expect(panel.locator('pre')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Delete session' })).toHaveCount(0);
  }
});

test('phiên còn hạn: mở lại rồi xoá ngay trong danh sách', async ({ page }) => {
  await fakeV1(page);
  await page.route('**/api/v1/sessions', (route) =>
    route.fulfill({ json: { sessions: [{ session_id: 's1', game: 'mnk', ply: 1, terminal: false }] } }),
  );
  await page.route('**/api/v1/sessions/s1', (route) =>
    route.request().method() === 'DELETE' ? route.fulfill({ status: 204 }) : route.fulfill({ json: position(1, ['a1']) }),
  );
  await page.goto('/developers/playground');
  const panel = page.locator('.playground');
  await panel.getByLabel('Khoá API').fill(SECRET);
  await panel.getByRole('button', { name: 'Liệt kê phiên' }).click();
  await panel.getByRole('button', { name: 'Mở phiên s1' }).click();
  await expect(panel.getByRole('button', { name: 'a1' })).toBeVisible();
  await panel.getByRole('button', { name: 'Xoá phiên s1' }).click();
  await expect(panel.getByText('Không có phiên nào còn hạn.')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'a1' })).toHaveCount(0);
});

test('/developers dẫn sang playground', async ({ page }) => {
  await page.goto('/developers');
  await page.getByRole('main').getByRole('link', { name: 'Mở playground' }).click();
  await expect(page).toHaveURL(/\/developers\/playground\/?$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Developers' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Mục Developers' }).getByRole('link', { name: 'Gọi thử' })).toHaveAttribute('aria-current', 'page');
});

test('gọi thử: không cuộn ngang ở 320px khi đã có phản hồi và nước đi', async ({ page }) => {
  await fakeV1(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/developers/playground');
  const panel = page.locator('.playground');
  await panel.getByLabel('Khoá API').fill(SECRET);
  await panel.getByRole('button', { name: 'Tạo phiên' }).click();
  await expect(panel.getByRole('button', { name: 'a1' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
