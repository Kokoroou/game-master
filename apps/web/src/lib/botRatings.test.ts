import { describe, expect, it } from 'vitest';
import { LEVEL_ITERATIONS, PLAYER_LEVELS } from '../engine/bots';
import { GAME_IDS, SPECS, type GameId } from '../engine/specs';
import { botRows, PUBLISHED_RATINGS, REGISTRY, scaleTables, selectRows, type BotRegistry, type Ratings } from './botRatings';

const registry: BotRegistry = {
  games: [
    {
      id: 'chess',
      name: 'Chess',
      game: 'chess',
      bots: [
        { version: '1.0', bot: 'random', tags: [] },
        { version: '1.1', bot: 'guided:100', tags: ['easy'] },
        { version: '1.2', bot: 'guided:5000', tags: ['hard', 'released'] },
      ],
    },
    { id: 'kalah', name: 'Kalah', game: 'kalah', bots: [{ version: '1.0', bot: 'random', tags: ['released'] }] },
  ],
};
const bot = (version: string, name: string, elo: number) => ({ version, bot: name, bound: 'estimate' as const, elo, ci95: [elo - 50, elo + 50], games: 10 });
const ratings: Ratings = { scales: [{ id: 'chess', bots: [bot('1.0', 'random', 1000), bot('1.1', 'guided:90', 1200), bot('1.2', 'guided:5000', 1900)] }] };

describe('bảng xếp hạng bot', () => {
  it('một bot mang hai tag vẫn là một dòng', () => {
    const rows = botRows(registry, ratings);
    expect(rows.map((r) => r.name)).toEqual(['Chess GM Bot 1.0', 'Chess GM Bot 1.1', 'Chess GM Bot 1.2', 'Kalah GM Bot 1.0']);
    expect(rows[2]).toMatchObject({ tags: ['hard', 'released'], level: 'hard', elo: 1900, iterations: 5000 });
    expect(rows[2]!.msPerMove).toBeCloseTo(10_500);
    expect(rows[0]!.level).toBeNull();
  });

  it('kết quả đo của cấu hình khác, hoặc chưa có, là chưa đo', () => {
    const rows = botRows(registry, ratings);
    for (const r of [rows[1]!, rows[3]!]) expect(r).toMatchObject({ bound: 'unmeasured', elo: null, games: 0 });
  });

  it('mỗi dòng cho biết thuật toán', () => {
    expect(botRows(registry, ratings).map((r) => r.algorithm)).toEqual(['random', 'guided', 'guided', 'random']);
  });

  it('chia bảng theo thang; chỉ đánh dấu bot Elo cao nhất đã đo của mỗi thang', () => {
    const tables = scaleTables(botRows(registry, ratings), 'elo');
    expect(tables.map((t) => [t.id, t.gameId, t.strongest])).toEqual([['chess', 'chess', 'chess/1.2'], ['kalah', 'kalah', null]]);
    expect(tables[0]!.rows.map((r) => r.key)).toEqual(['chess/1.2', 'chess/1.0', 'chess/1.1']);
  });

  it('kết quả đo ghép theo cấu hình, nên bản tải lên đánh số phiên bản cũ vẫn dùng được', () => {
    const old: Ratings = { scales: [{ id: 'chess', bots: [bot('7.7', 'guided:5000', 1800)] }] };
    expect(botRows(registry, old)[2]).toMatchObject({ elo: 1800, version: '1.2' });
  });

  it('lọc theo game và tag, sắp Elo giảm dần, chưa đo ở cuối', () => {
    const rows = botRows(registry, ratings);
    const keys = (f: Parameters<typeof selectRows>[1]) => selectRows(rows, f).map((r) => r.key);
    expect(keys({ scale: 'chess', tag: '', sort: 'game' })).toEqual(['chess/1.2', 'chess/1.0', 'chess/1.1']);
    expect(keys({ scale: '', tag: 'released', sort: 'elo' })).toEqual(['chess/1.2', 'kalah/1.0']);
    expect(keys({ scale: '', tag: '', sort: 'name' })).toEqual(['chess/1.0', 'chess/1.1', 'chess/1.2', 'kalah/1.0']);
  });
});

describe('games/bots.json và ratings.json', () => {
  it('mọi game có bot trên web đều có mặt, preset có thật, mỗi mức đúng số vòng tìm kiếm', () => {
    expect(new Set(REGISTRY.games.map((g) => g.game))).toEqual(new Set(GAME_IDS));
    for (const g of REGISTRY.games) {
      if (g.preset) expect(SPECS[g.game as GameId].presets, g.id).toHaveProperty(g.preset);
    }
    const rows = botRows();
    for (const g of REGISTRY.games) {
      for (const l of PLAYER_LEVELS) {
        const tagged = rows.filter((r) => r.scaleId === g.id && r.level === l);
        expect(tagged.map((r) => r.iterations), `${g.id} ${l}`).toEqual([LEVEL_ITERATIONS[l]]);
      }
    }
  });

  it('kết quả công bố dùng đúng phiên bản và cấu hình đã đăng ký', () => {
    for (const s of PUBLISHED_RATINGS.scales) {
      const g = REGISTRY.games.find((x) => x.id === s.id);
      expect(s.bots.map((b) => [b.version, b.bot]), s.id).toEqual(g?.bots.map((b) => [b.version, b.bot]));
    }
  });
});
