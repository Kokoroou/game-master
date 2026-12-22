import { describe, expect, it, vi } from 'vitest';
import {
  createMatch,
  getMatch,
  inviteHref,
  isYourTurn,
  joinMatch,
  listMyMatches,
  matchChanged,
  matchErrorText,
  matchParams,
  needsReload,
  parseJoinInput,
  parseMatchQuery,
  pollDelay,
  POLL,
  sendMove,
  variantBody,
  type Match,
} from './matches';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function match(over: Partial<Match> = {}): Match {
  return {
    id: ID,
    gameId: 'ludo',
    preset: 'nhanh-2-ngua',
    params: {},
    specHash: 'h',
    players: 2,
    status: 'active',
    inviteCode: null,
    seats: [
      { seat: 0, userId: 'u1', displayName: 'An', avatarUrl: null },
      { seat: 1, userId: 'u2', displayName: 'Bình', avatarUrl: null },
    ],
    yourSeat: 0,
    moveCount: 3,
    currentSeat: 0,
    state: {},
    legalMoves: [{ action: 'roll', args: {} }],
    moves: [],
    result: null,
    gameRecordId: null,
    seed: null,
    createdAt: 0,
    updatedAt: 0,
    finishedAt: null,
    ...over,
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** fetch giả: ghi lại lời gọi, trả phản hồi định sẵn. */
function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse(status, body));
  return fn as typeof fn & typeof fetch;
}

const callOf = (f: ReturnType<typeof mockFetch>, i = 0) => {
  const [url, init] = f.mock.calls[i]!;
  return { url: String(url), init: init!, body: init?.body ? JSON.parse(String(init.body)) : undefined };
};

describe('client /api/matches', () => {
  it('tạo ván: POST đúng body (preset + params), trả Match', async () => {
    const f = mockFetch(201, { match: match({ status: 'waiting', inviteCode: '7K2M9QXA' }) });
    const r = await createMatch({ gameId: 'mnk', players: 2, params: { m: 10, n: 10, k: 5 } }, f);
    expect(r.ok && r.data.inviteCode).toBe('7K2M9QXA');
    const c = callOf(f);
    expect(c.url).toBe('/api/matches');
    expect(c.init.method).toBe('POST');
    expect(c.init.credentials).toBe('same-origin');
    expect((c.init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(c.body).toEqual({ gameId: 'mnk', players: 2, params: { m: 10, n: 10, k: 5 } });
  });

  it('tạo ván cá ngựa với preset: không gửi params rỗng', async () => {
    const f = mockFetch(201, { match: match() });
    await createMatch({ gameId: 'ludo', players: 3, params: { preset: 'dan-gian' } }, f);
    expect(callOf(f).body).toEqual({ gameId: 'ludo', players: 3, preset: 'dan-gian' });
  });

  it('tham gia: POST /:id/join với mã mời', async () => {
    const f = mockFetch(200, { match: match() });
    const r = await joinMatch(ID, '7K2M9QXA', f);
    expect(r.ok).toBe(true);
    expect(callOf(f).url).toBe(`/api/matches/${ID}/join`);
    expect(callOf(f).body).toEqual({ inviteCode: '7K2M9QXA' });
  });

  it('đọc ván và danh sách ván của mình', async () => {
    const f = mockFetch(200, { match: match() });
    const r = await getMatch(ID, f);
    expect(r.ok && r.data.id).toBe(ID);
    expect(callOf(f).url).toBe(`/api/matches/${ID}`);
    expect(callOf(f).init.method).toBeUndefined();

    const g = mockFetch(200, { matches: [{ id: ID, yourTurn: true }] });
    const l = await listMyMatches(g);
    expect(l.ok && l.data.length).toBe(1);
    expect(callOf(g).url).toBe('/api/matches?mine=1');
  });

  it('đi: gửi move (args chỉ số nguyên) và expectedMoveCount; nhận ranked khi ván xong', async () => {
    const f = mockFetch(200, { match: match({ status: 'finished' }), ranked: true });
    const r = await sendMove(ID, { action: 'move', args: { piece: 1 } }, 7, f);
    expect(r.ok && r.data.ranked).toBe(true);
    expect(callOf(f).url).toBe(`/api/matches/${ID}/moves`);
    expect(callOf(f).body).toEqual({ move: { action: 'move', args: { piece: 1 } }, expectedMoveCount: 7 });
  });

  it('không bao giờ gửi nước may rủi (xúc xắc do máy chủ gieo)', async () => {
    const f = mockFetch(200, {});
    const r = await sendMove(ID, { action: 'chance', args: { outcome: 6 } }, 1, f);
    expect(r.ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it('lỗi 4xx: giữ status, code, message của máy chủ', async () => {
    const f = mockFetch(403, { error: { code: 'not_your_turn', message: 'Chưa tới lượt bạn.' } });
    const r = await sendMove(ID, { action: 'roll', args: {} }, 3, f);
    expect(r).toEqual({ ok: false, status: 403, code: 'not_your_turn', message: 'Chưa tới lượt bạn.' });
  });

  it('lỗi mạng và phản hồi không phải JSON', async () => {
    const boom = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await getMatch(ID, boom)).toEqual({ ok: false, status: 0, code: 'network', message: '' });
    const html = vi.fn(async () => new Response('<html>', { status: 502 })) as unknown as typeof fetch;
    expect(await getMatch(ID, html)).toEqual({ ok: false, status: 502, code: 'http_error', message: '' });
  });

  it('id ván được mã hoá trong đường dẫn', async () => {
    const f = mockFetch(404, { error: { code: 'not_found', message: 'x' } });
    await getMatch('a/b', f);
    expect(callOf(f).url).toBe('/api/matches/a%2Fb');
  });
});

describe('lời lỗi', () => {
  it('mã đã biết có chữ theo ngôn ngữ', () => {
    expect(matchErrorText({ status: 403, code: 'not_your_turn', message: 'Chưa tới lượt bạn.' }, 'vi')).toBe('Chưa tới lượt bạn.');
    expect(matchErrorText({ status: 403, code: 'not_your_turn', message: 'Chưa tới lượt bạn.' }, 'en')).toBe('It is not your turn.');
    expect(matchErrorText({ status: 422, code: 'illegal_move', message: 'Nước đi không hợp lệ: apply: …' }, 'vi')).toBe('Nước đi không hợp lệ.');
    expect(matchErrorText({ status: 0, code: 'network', message: '' }, 'vi')).toMatch(/kết nối/);
  });
  it('hết phiên (401) báo đăng nhập lại', () => {
    expect(matchErrorText({ status: 401, code: 'unauthorized', message: 'Cần đăng nhập.' }, 'vi')).toMatch(/hết hạn/);
    expect(matchErrorText({ status: 401, code: 'http_error', message: '' }, 'en')).toMatch(/expired/);
  });
  it('mã lạ: lời của máy chủ, không có thì HTTP chung', () => {
    expect(matchErrorText({ status: 418, code: 'teapot', message: 'Ấm trà' }, 'vi')).toBe('Ấm trà');
    expect(matchErrorText({ status: 500, code: 'http_error', message: '' }, 'vi')).toBe('Lỗi máy chủ (HTTP 500).');
  });
  it('lỗi cần tải lại ván', () => {
    expect(needsReload({ code: 'version_conflict' })).toBe(true);
    expect(needsReload({ code: 'not_your_turn' })).toBe(true);
    expect(needsReload({ code: 'bad_invite' })).toBe(false);
  });
});

describe('link mời', () => {
  it('tạo và đọc lại link mời (vi, en)', () => {
    expect(inviteHref(ID, '7K2M9QXA')).toBe(`/play?match=${ID}&invite=7K2M9QXA`);
    expect(inviteHref(ID, '7K2M9QXA', 'en')).toBe(`/en/play?match=${ID}&invite=7K2M9QXA`);
    expect(parseMatchQuery(`?match=${ID}&invite=7k2m9qxa`)).toEqual({ matchId: ID, invite: '7K2M9QXA' });
  });
  it('bỏ qua id hoặc mã sai dạng', () => {
    expect(parseMatchQuery('?match=abc&invite=X')).toEqual({ matchId: null, invite: null });
    expect(parseMatchQuery(`?match=${ID}&invite=<script>`)).toEqual({ matchId: ID, invite: null });
    expect(parseMatchQuery('?game=mnk')).toEqual({ matchId: null, invite: null });
  });
  it('ô vào ván nhận link tuyệt đối, tương đối, hoặc "id mã"', () => {
    expect(parseJoinInput(` https://game.example/play?match=${ID}&invite=7K2M9QXA `)).toEqual({ matchId: ID, invite: '7K2M9QXA' });
    expect(parseJoinInput(`/en/play?match=${ID}&invite=abc#x`)).toEqual({ matchId: ID, invite: 'ABC' });
    expect(parseJoinInput(`${ID} 7k2m9qxa`)).toEqual({ matchId: ID, invite: '7K2M9QXA' });
    expect(parseJoinInput(ID.toUpperCase())).toEqual({ matchId: ID, invite: null });
    expect(parseJoinInput('7K2M9QXA')).toBeNull();
    expect(parseJoinInput('')).toBeNull();
  });
});

describe('polling có backoff', () => {
  it('tăng dần khi không có gì mới, chạm trần', () => {
    const d = [0, 1, 2, 3, 10, 50].map((i) => pollDelay(i, 'active', false));
    expect(d[0]).toBe(POLL.base);
    for (let i = 1; i < d.length; i++) expect(d[i]!).toBeGreaterThanOrEqual(d[i - 1]!);
    expect(d[d.length - 1]).toBe(POLL.max);
  });
  it('ván xong thì dừng; tới lượt mình thì hỏi chậm', () => {
    expect(pollDelay(0, 'finished', false)).toBeNull();
    expect(pollDelay(0, 'active', true)).toBe(POLL.max);
    expect(pollDelay(0, 'waiting', false)).toBe(POLL.base);
  });
  it('phát hiện thay đổi: số nước, trạng thái, số người đã ngồi', () => {
    const a = match();
    expect(matchChanged(null, a)).toBe(true);
    expect(matchChanged(a, match())).toBe(false);
    expect(matchChanged(a, match({ moveCount: 4 }))).toBe(true);
    expect(matchChanged(a, match({ status: 'finished' }))).toBe(true);
    const waiting = match({ status: 'waiting', seats: [a.seats[0]!, { seat: 1, userId: null, displayName: null, avatarUrl: null }] });
    expect(matchChanged(waiting, match({ status: 'waiting' }))).toBe(true);
  });
  it('tới lượt người xem', () => {
    expect(isYourTurn(match())).toBe(true);
    expect(isYourTurn(match({ currentSeat: 1 }))).toBe(false);
    expect(isYourTurn(match({ yourSeat: null }))).toBe(false);
    expect(isYourTurn(match({ status: 'waiting' }))).toBe(false);
  });
});

describe('biến thể', () => {
  it('đổi qua lại giữa GameParams của web và preset/params của API', () => {
    expect(variantBody({ preset: 'tictactoe' })).toEqual({ preset: 'tictactoe' });
    expect(variantBody({ m: 10, n: 12, k: 4 })).toEqual({ params: { m: 10, n: 12, k: 4 } });
    expect(matchParams({ preset: 'dan-gian', params: { pieces: 2 } })).toEqual({ preset: 'dan-gian', pieces: 2 });
    expect(matchParams({ preset: null, params: { m: 3 } })).toEqual({ m: 3 });
  });
});
