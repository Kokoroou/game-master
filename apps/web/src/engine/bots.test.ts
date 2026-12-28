import type { GameId } from './specs';
import { botsOf, iterationsOf, searchCost, usesIterations } from './botRegistry';
import { afterEach, describe, expect, it } from 'vitest';
import { botSpec, clampLevel, defaultLevel, estimateMs, levelAllowed, levelVersion, loadBotConfig, setBotConfig, formatMs } from './bots';

type Level = 'easy' | 'medium' | 'hard';
function game(overrides: Partial<Record<Level, { enabled?: boolean; version?: string }>> = {}, defaultLevel = 'medium') {
  const base = { easy: '9.1', medium: '9.2', hard: '9.3' } as const;
  const levels = Object.fromEntries(
    Object.entries(base).map(([l, version]) => [l, { enabled: true, version, ...overrides[l as Level] }]),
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
    setBotConfig({ games: { mnk: game({ hard: { enabled: false } }, 'easy') } });
    expect(levelAllowed('hard', 'mnk', { preset: 'tictactoe' }, 2)).toBe(false);
    expect(clampLevel('hard', 'mnk', { preset: 'tictactoe' }, 2)).toBe('medium');
    expect(clampLevel('random', 'mnk', { preset: 'tictactoe' }, 2)).toBe('easy');
    expect(defaultLevel('mnk')).toBe('easy');
    // Game khác không bị ảnh hưởng.
    expect(levelAllowed('hard', 'ludo', { preset: 'dan-gian' }, 2)).toBe(true);
  });

  it('mức dùng đúng bot của phiên bản đã chọn, và ước lượng thời gian theo số vòng của nó', () => {
    const before = estimateMs('medium', 'mnk', { preset: 'tictactoe' }, 2);
    setBotConfig({ games: { mnk: game({ medium: { version: '9.1' }, easy: { version: '0.1' } }) } });
    expect(botSpec('medium', 'mnk')).toBe('mcts:100');
    expect(botSpec('easy', 'mnk')).toBe('random');
    expect(botSpec('hard', 'mnk')).toBe('hard');
    expect(levelVersion('medium', 'mnk')).toBe('9.1');
    expect(levelVersion('random', 'mnk')).toBe('0.1');
    expect(estimateMs('medium', 'mnk', { preset: 'tictactoe' }, 2)).toBeCloseTo(before / 10);
  });

  it('game có hàm đánh giá dùng phiên bản 5.x', () => {
    expect(levelVersion('hard', 'chess')).toBe('11.3');
    expect(botSpec('hard', 'chess')).toBe('hard');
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

describe('formatMs', () => {
  it('ghi số mili giây, không gộp mọi nước nhanh thành "dưới 0,1 giây"', () => {
    expect([0.05, 3.24, 42.6, 1448.2].map((ms) => formatMs(ms))).toEqual(['< 0,1 ms', '3,2 ms', '43 ms', '1.448 ms']);
    expect(formatMs(3.24, 'en')).toBe('3.2 ms');
  });
});

describe('bot lý thuyết', () => {
  it('bản mặc định gửi tên mức để engine tự chọn (Nim Khó là `theory`)', () => {
    expect(levelVersion('hard', 'nim')).toBe('1.1');
    expect(botSpec('hard', 'nim')).toBe('hard');
    expect(botSpec('medium', 'nim')).toBe('medium');
    expect(levelAllowed('hard', 'nim', {}, 2)).toBe(true);
  });

  it('admin chọn lại bản MCTS cho mức Khó thì engine nhận đúng bản đó, dù cùng 5.000 vòng', () => {
    setBotConfig({ games: { nim: game() } });
    expect(botSpec('hard', 'nim')).toBe('mcts:5000');
  });
});

describe('bot tham lam và alpha-beta', () => {
  it('ngân sách alpha-beta là số thế, quy về vòng guided khi ước lượng thời gian', () => {
    expect(iterationsOf('alphabeta:20000')).toBe(20_000);
    expect(searchCost('alphabeta:20000')).toBe(4_000);
    expect(searchCost('guided:1000')).toBe(1_000);
    expect(searchCost('greedy')).toBe(0);
    expect(usesIterations('alphabeta:20000')).toBe(false);
  });

  it('phiên bản đã đăng ký không đứng ở mức nào', () => {
    const added = botsOf('nine-mens-morris').filter((b) => ['3.1', '4.1', '4.2'].includes(b.version));
    expect(added.map((b) => [b.bot, b.tags])).toEqual([['greedy', []], ['alphabeta:5000', []], ['alphabeta:20000', []]]);
  });
});

describe('bot phân tích ngược và expectiminimax', () => {
  it('quy ngân sách về số vòng guided khi ước lượng thời gian', () => {
    expect(searchCost('expectiminimax:20000')).toBe(4_000);
    expect(searchCost('retro:50000')).toBe(10_000);
    expect(usesIterations('retro:50000')).toBe(false);
  });

  it('phiên bản đã đăng ký không đứng ở mức nào', () => {
    const added = (game: GameId) => botsOf(game).filter((b) => /^[56]\./.test(b.version)).map((b) => [b.bot, b.tags]);
    expect(added('royal-game-of-ur')).toEqual([['expectiminimax:2000', []], ['expectiminimax:20000', []]]);
    expect(added('nim')).toEqual([['retro:50000', []]]);
  });
});
