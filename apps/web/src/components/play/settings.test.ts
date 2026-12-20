import { describe, expect, it } from 'vitest';
import { setBotConfig } from '../../engine/bots';
import { applyPlayQuery, DEFAULT_SETTINGS, paramErrorOf, describeSeats, freshSettings, gameTitle, parseSettings, quickSeats, seatsOf, setupParams, variantLabel, withSeats } from './settings';
import { playHref } from '../../lib/playLink';
import { play } from '../../i18n/play';
import { SPECS } from '../../engine/specs';
import { pieceName, placeText } from '../../engine/ludo';
import { cellText, mnkParamError } from '../../engine/mnk';
import { whoName } from '../../engine/turns';
import { formatSeconds, seatKindLabel } from '../../engine/bots';
import { cellLabel } from '../Board';
import { stepView } from './MoveHistory';
import { safeNext, loginHref, providerLoginHref } from '../../lib/auth';

describe('thiết lập ván', () => {
  it('đọc thiết lập hỏng thì về mặc định, nhận khoá cũ', () => {
    expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = parseSettings(null, JSON.stringify({ mnkPreset: '15x15', speed: 'fast', mnkSeats: ['hard', 'human'], ludoPlayers: 9 }));
    expect(s).toMatchObject({ mnkPreset: '15x15', speed: 'fast', mnkSeats: ['hard', 'human'], ludoPlayers: 4, gameId: 'mnk' });
    expect(parseSettings(JSON.stringify({ gameId: 'chess', showHistory: true })).gameId).toBe('mnk');
    expect(parseSettings(JSON.stringify({ showHistory: true })).showHistory).toBe(true);
  });

  it('nhận dạng chế độ đối thủ gọn', () => {
    expect(describeSeats(['human', 'easy'])).toEqual({ opponent: 'bot', level: 'easy', humanSeat: 0 });
    expect(describeSeats(['hard', 'human'])).toMatchObject({ opponent: 'bot', humanSeat: 1 });
    expect(describeSeats(['human', 'human'])).toMatchObject({ opponent: 'local' });
    expect(describeSeats(['human', 'easy', 'hard'])).toMatchObject({ opponent: 'custom' });
    expect(describeSeats(['easy', 'easy'])).toMatchObject({ opponent: 'custom' });
    expect(quickSeats(3, 'bot', 'medium', 2)).toEqual(['medium', 'medium', 'human']);
    expect(quickSeats(2, 'local', 'medium', 1)).toEqual(['human', 'human']);
  });

  it('ghế theo số người và giữ đủ 4 ghế cá ngựa', () => {
    const s = { ...DEFAULT_SETTINGS, gameId: 'ludo' as const, ludoPlayers: 2 };
    expect(seatsOf(s)).toHaveLength(2);
    const t = withSeats(s, ['easy', 'human']);
    expect(t.ludoSeats).toHaveLength(4);
    expect(t.ludoSeats.slice(0, 2)).toEqual(['easy', 'human']);
    expect(setupParams(s)).toEqual({ preset: 'dan-gian' });
    expect(setupParams({ ...DEFAULT_SETTINGS, mnkPreset: 'custom' })).toEqual({ m: 10, n: 10, k: 5 });
  });

  it('nhãn biến thể', () => {
    expect(variantLabel('mnk', { preset: 'tictactoe' }, 2)).toBe('3×3');
    expect(variantLabel('mnk', { m: 9, n: 8, k: 4 }, 2)).toBe('9×8, nối 4');
    expect(variantLabel('ludo', { preset: 'nhanh-2-ngua' }, 3)).toBe('Ván nhanh: 2 ngựa · 3 người');
  });

  it('nhãn biến thể tiếng Anh và tên game', () => {
    expect(variantLabel('mnk', { m: 9, n: 8, k: 4 }, 2, 'en')).toBe('9×8, 4 in a row');
    expect(variantLabel('ludo', { preset: 'dan-gian' }, 4, 'en')).toBe('Classic (folk rules) · 4 players');
    expect(variantLabel('mnk', { preset: 'caro-19' }, 2)).toBe('19×19, nối 5');
    expect(gameTitle('mnk')).toBe('Cờ caro');
    expect(gameTitle('ludo', 'en')).toBe('Ludo');
  });

  it('bước xem lại theo lượt', () => {
    const turns = [
      { seat: 0, start: 0, end: 2, text: '' },
      { seat: 1, start: 2, end: 5, text: '' },
    ];
    expect(stepView(turns, 0, 5, 1)).toBe(2);
    expect(stepView(turns, 2, 5, 1)).toBe(5);
    expect(stepView(turns, 5, 5, -1)).toBe(2);
    expect(stepView(turns, 3, 5, 'first')).toBe(0);
  });
});

describe('link sâu vào /play', () => {
  const saved = { ...DEFAULT_SETTINGS, gameId: 'ludo' as const, mnkPreset: '15x15' as const, ludoPreset: 'nhanh-2-ngua', ludoPlayers: 3 };
  const q = (href: string) => href.slice(href.indexOf('?'));

  it('không có truy vấn hoặc game lạ thì giữ thiết lập đã lưu', () => {
    expect(applyPlayQuery(saved, '')).toBe(saved);
    expect(applyPlayQuery(saved, '?game=chess&preset=x')).toBe(saved);
    expect(applyPlayQuery(saved, '?foo=1')).toBe(saved);
  });

  it('caro: preset ứng với cỡ bàn có sẵn, preset khác thành tuỳ chọn m,n,k', () => {
    expect(applyPlayQuery(saved, q(playHref('vi', { game: 'mnk', preset: 'tictactoe' })))).toMatchObject({ gameId: 'mnk', mnkPreset: '3x3' });
    expect(applyPlayQuery(saved, '?game=mnk&preset=gomoku-freestyle')).toMatchObject({ gameId: 'mnk', mnkPreset: '15x15' });
    expect(applyPlayQuery(saved, '?game=mnk&preset=caro-19')).toMatchObject({ gameId: 'mnk', mnkPreset: 'custom', custom: { m: 19, n: 19, k: 5 } });
    // Không có preset: mặc định của game (15×15, nối 5 trong spec).
    expect(applyPlayQuery({ ...saved, mnkPreset: '3x3' }, '?game=mnk')).toMatchObject({ gameId: 'mnk', mnkPreset: '15x15' });
    // Preset lạ: chỉ đổi game, giữ cỡ bàn đã lưu.
    expect(applyPlayQuery({ ...saved, mnkPreset: '3x3' }, '?game=mnk&preset=mnk-gravity')).toMatchObject({ gameId: 'mnk', mnkPreset: '3x3' });
  });

  it('cá ngựa: preset và số người; giá trị lạ bị bỏ qua', () => {
    const base = { ...DEFAULT_SETTINGS, ludoPreset: 'nhanh-2-ngua', ludoPlayers: 3 };
    expect(applyPlayQuery(base, q(playHref('en', { game: 'ludo', preset: 've-dich-tu-do', players: 2 })))).toMatchObject({
      gameId: 'ludo',
      ludoPreset: 've-dich-tu-do',
      ludoPlayers: 2,
    });
    expect(applyPlayQuery(base, '?game=ludo&preset=nope&players=9')).toMatchObject({ gameId: 'ludo', ludoPreset: 'nhanh-2-ngua', ludoPlayers: 3 });
    expect(applyPlayQuery(base, '?game=ludo&players=abc')).toMatchObject({ ludoPreset: 'dan-gian', ludoPlayers: 3 });
    expect(applyPlayQuery(base, '?game=ludo&players=4')).toMatchObject({ ludoPlayers: 4 });
  });

  it('không có game thì suy ra từ preset', () => {
    expect(applyPlayQuery(saved, '?preset=tictactoe')).toMatchObject({ gameId: 'mnk', mnkPreset: '3x3' });
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?preset=ra-quan-1-6')).toMatchObject({ gameId: 'ludo', ludoPreset: 'ra-quan-1-6' });
    expect(applyPlayQuery(saved, '?preset=unknown')).toBe(saved);
  });

  it('kết quả vẫn qua được parseSettings (lưu lại an toàn)', () => {
    const s = applyPlayQuery(saved, '?game=mnk&preset=caro-19');
    expect(parseSettings(JSON.stringify(s))).toEqual(s);
  });
});

describe('cấu hình bot của server', () => {
  it('mức mặc định theo game dùng cho thiết lập mới và chế độ người cùng máy', () => {
    const lv = (enabled = true) => ({ enabled, iterations: 100 });
    const game = (d: string) => ({ defaultLevel: d, levels: { random: lv(), easy: lv(), medium: lv(), hard: lv() } });
    setBotConfig({ games: { mnk: game('easy'), ludo: game('hard') } });
    try {
      expect(freshSettings().mnkSeats).toEqual(['human', 'easy']);
      expect(freshSettings().ludoSeats).toEqual(['human', 'hard', 'hard', 'hard']);
      expect(describeSeats(['human', 'human'], 'ludo').level).toBe('hard');
    } finally {
      setBotConfig(null);
    }
    expect(freshSettings().mnkSeats).toEqual(DEFAULT_SETTINGS.mnkSeats);
  });
});

describe('đường dẫn đăng nhập', () => {
  it('chỉ giữ next cùng origin', () => {
    expect(safeNext('/play?game=ludo')).toBe('/play?game=ludo');
    for (const bad of ['//evil.com', 'https://x', '/api/me', '/login', '/\\x', null]) expect(safeNext(bad)).toBe('/play');
    expect(loginHref('/play')).toBe('/login?next=%2Fplay');
    expect(loginHref('//evil')).toBe('/login');
    expect(providerLoginHref('google', '/account')).toBe('/api/auth/google/login?next=%2Faccount');
  });
});

describe('song ngữ của trang chơi', () => {
  it('từ điển có đủ nhãn cho mọi preset cá ngựa trong spec', () => {
    for (const name of Object.keys(SPECS.ludo.presets)) {
      expect(play.vi.ludoPresetLabel[name]).toBeTruthy();
      expect(play.en.ludoPresetLabel[name]).toBeTruthy();
      expect(play.en.ludoPresetDesc[name]).toBeTruthy();
    }
    expect(Object.keys(play.en).sort()).toEqual(Object.keys(play.vi).sort());
  });

  it('câu mô tả và nhãn tiếng Anh', () => {
    expect(placeText(-1, 'en')).toBe('in the yard');
    expect(placeText(13, 'en')).toBe('square 14');
    expect(pieceName(2, 1, 'en')).toBe('Green piece 2');
    expect(pieceName(2, 1)).toBe('Ngựa xanh lá số 2');
    expect(cellText(4, 3, 'en')).toBe('row 2, column 2');
    expect(whoName('mnk', 0, ['human', 'easy'], 'en')).toBe('you (X)');
    expect(whoName('ludo', 1, ['human', 'easy'], 'en')).toBe('blue bot');
    expect(whoName('ludo', 1, ['human', 'human'], 'en')).toBe('blue player');
    expect(formatSeconds(50, 'en')).toBe('under 0.1 seconds');
    expect(formatSeconds(1500, 'en')).toBe('about 1.5 seconds');
    expect(formatSeconds(1500)).toBe('khoảng 1,5 giây');
    expect(seatKindLabel('hard', 'en')).toBe('Hard bot');
    expect(cellLabel(2, 3, 1, { last: true }, 'en')).toBe('Row 1, column 3, O, last move');
    expect(mnkParamError({ m: 2, n: 3, k: 3 }, 'en')).toMatch(/^Board size/);
    expect(paramErrorOf({ ...DEFAULT_SETTINGS, mnkPreset: 'custom', custom: { m: 5, n: 5, k: 9 } }, 'mnk', 'en')).toMatch(/^k must/);
  });
});
