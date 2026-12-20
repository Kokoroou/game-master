import { describe, expect, it } from 'vitest';
import { setBotConfig } from '../../engine/bots';
import { DEFAULT_SETTINGS, describeSeats, freshSettings, parseSettings, quickSeats, seatsOf, setupParams, variantLabel, withSeats } from './settings';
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
