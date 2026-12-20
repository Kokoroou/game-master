import { afterEach, describe, expect, it } from 'vitest';
import { botSpec, clampLevel, defaultLevel, estimateMs, levelAllowed, loadBotConfig, setBotConfig } from './bots';

function game(overrides: Partial<Record<'random' | 'easy' | 'medium' | 'hard', { enabled?: boolean; iterations?: number }>> = {}, defaultLevel = 'medium') {
  const base = { random: 0, easy: 100, medium: 1000, hard: 5000 } as const;
  const levels = Object.fromEntries(
    Object.entries(base).map(([l, n]) => [l, { enabled: true, iterations: n, ...overrides[l as keyof typeof base] }]),
  );
  return { defaultLevel, levels };
}

afterEach(() => setBotConfig(null));

describe('cấu hình bot từ server', () => {
  it('mặc định khi chưa có cấu hình', () => {
    expect(defaultLevel('mnk')).toBe('medium');
    expect(botSpec('hard', 'mnk')).toBe('hard');
    expect(levelAllowed('easy', 'mnk', { preset: 'tictactoe' }, 2)).toBe(true);
  });

  it('mức bị tắt không chọn được; clamp xuống mức thấp hơn hoặc lên mức thấp nhất còn bật', () => {
    setBotConfig({ games: { mnk: game({ hard: { enabled: false }, random: { enabled: false } }, 'easy') } });
    expect(levelAllowed('hard', 'mnk', { preset: 'tictactoe' }, 2)).toBe(false);
    expect(clampLevel('hard', 'mnk', { preset: 'tictactoe' }, 2)).toBe('medium');
    expect(clampLevel('random', 'mnk', { preset: 'tictactoe' }, 2)).toBe('easy');
    expect(defaultLevel('mnk')).toBe('easy');
    // Game khác không bị ảnh hưởng.
    expect(levelAllowed('hard', 'ludo', { preset: 'dan-gian' }, 2)).toBe(true);
  });

  it('số mô phỏng tuỳ chỉnh → chuỗi mcts:N và ước lượng thời gian theo N', () => {
    const before = estimateMs('medium', 'mnk', { preset: 'tictactoe' }, 2);
    setBotConfig({ games: { mnk: game({ medium: { iterations: 500 } }) } });
    expect(botSpec('medium', 'mnk')).toBe('mcts:500');
    expect(botSpec('easy', 'mnk')).toBe('easy');
    expect(botSpec('random', 'mnk')).toBe('random');
    expect(estimateMs('medium', 'mnk', { preset: 'tictactoe' }, 2)).toBeCloseTo(before / 2);
  });

  it('bỏ qua game sai hình dạng', () => {
    setBotConfig({ games: { mnk: { defaultLevel: 'medium', levels: {} }, ludo: game({}, 'hard') } });
    expect(defaultLevel('mnk')).toBe('medium');
    expect(defaultLevel('ludo')).toBe('hard');
  });

  it('API lỗi thì giữ mặc định', async () => {
    const failing = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await loadBotConfig(failing)).toBeNull();
    expect(botSpec('hard', 'ludo')).toBe('hard');
  });
});
