import { describe, expect, it } from 'vitest';
import { LEVEL_ITERATIONS, PLAYER_LEVELS } from '../engine/bots';
import { GAME_IDS, SPECS, type GameId } from '../engine/specs';
import { botRows, isWebGame, quantileMs, REGISTRY, scaleTables, selectRows, type BotRegistry, type Ratings } from './botRatings';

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

  it('OpenSkill, thời gian đo được và lợi thế đi trước lấy từ kết quả nếu có', () => {
    const openskill = { mu: 30, sigma: 2, ordinal: 24, status: 'ranked' as const, wins: 6, draws: 3, losses: 1 };
    const bins = (i: number, n: number) => Array.from({ length: 48 }, (_, k) => (k === i ? n : 0));
    const balance = { games: 50, first_score: 0.6, draw_rate: 0.2, advantage: 'slight' as const };
    const full: Ratings = {
      scales: [{
        id: 'chess',
        bots: [{ ...bot('1.0', 'random', 1000), games: 0, openskill }, { ...bot('1.2', 'guided:5000', 1900), openskill }],
        balance,
        // Hai lần chạy của cùng một bot được cộng lại.
        timing: [{ bot: 'guided:5000', bins: bins(20, 9) }, { bot: 'guided:5000', bins: bins(30, 1) }],
      }],
    };
    const rows = botRows(registry, full);
    expect(rows[0]!.openskill).toBeNull();
    expect(rows[2]!.openskill).toEqual(openskill);
    expect(rows[2]!.measured).toEqual({ median: quantileMs(bins(20, 1), 0.5), p90: quantileMs(bins(20, 1), 0.5) });
    expect(rows[1]!.measured).toBeNull();
    expect(scaleTables(rows, 'skill', full)[0]).toMatchObject({ balance, rows: [{ key: 'chess/1.2' }, { key: 'chess/1.0' }, { key: 'chess/1.1' }] });
  });

  it('lấy trung vị theo giữa ô của biểu đồ thời gian', () => {
    expect(quantileMs([], 0.5)).toBeNull();
    expect(quantileMs([2], 0.5)).toBeCloseTo(0.05);
    expect(quantileMs([0, 0, 1], 0.5)).toBeCloseTo(0.1 * 2 ** 0.75);
  });

  it('thang của game không chơi trên web không có ước lượng thời gian trình duyệt', () => {
    const only: BotRegistry = { games: [{ id: 'x', name: 'X', game: 'mnk-misere', preset: 'tictactoe', bots: [{ version: '1.1', bot: 'mcts:100', tags: [] }] }] };
    expect(botRows(only, { scales: [] })[0]!.msPerMove).toBeNull();
  });

  it('lọc theo game và tag, sắp Elo giảm dần, chưa đo ở cuối', () => {
    const rows = botRows(registry, ratings);
    const keys = (f: Parameters<typeof selectRows>[1]) => selectRows(rows, f).map((r) => r.key);
    expect(keys({ scale: 'chess', tag: '', sort: 'game' })).toEqual(['chess/1.2', 'chess/1.0', 'chess/1.1']);
    expect(keys({ scale: '', tag: 'released', sort: 'elo' })).toEqual(['chess/1.2', 'kalah/1.0']);
    expect(keys({ scale: '', tag: '', sort: 'name' })).toEqual(['chess/1.0', 'chess/1.1', 'chess/1.2', 'kalah/1.0']);
  });
});

describe('games/bots.json', () => {
  it('mọi game có bot trên web đều có mặt, preset có thật, mỗi mức đúng số vòng tìm kiếm', () => {
    const web = REGISTRY.games.filter((g) => isWebGame(g.game));
    expect(new Set(web.map((g) => g.game))).toEqual(new Set(GAME_IDS));
    // Thang chỉ để đánh giá (game không chơi trên web) không giữ mức nào.
    for (const g of REGISTRY.games.filter((x) => !isWebGame(x.game))) expect(g.bots.flatMap((b) => b.tags), g.id).toEqual([]);
    for (const g of web) {
      if (g.preset) expect(SPECS[g.game as GameId].presets, g.id).toHaveProperty(g.preset);
    }
    const rows = botRows();
    for (const g of web) {
      for (const l of PLAYER_LEVELS) {
        const tagged = rows.filter((r) => r.scaleId === g.id && r.level === l);
        expect(tagged.map((r) => r.iterations), `${g.id} ${l}`).toEqual([LEVEL_ITERATIONS[l]]);
      }
    }
  });

  it('chưa có số liệu trên máy chủ thì mọi bot là chưa đo', () => {
    const rows = botRows();
    expect(rows).toHaveLength(REGISTRY.games.reduce((n, g) => n + g.bots.length, 0));
    for (const r of rows) expect(r, r.key).toMatchObject({ bound: 'unmeasured', elo: null, openskill: null, games: 0, measured: null });
    for (const t of scaleTables(rows, 'skill')) expect(t, t.id).toMatchObject({ strongest: null, balance: null });
  });

  it('số liệu tải lên đúng cấu hình đã đăng ký thì ghép được vào mọi bot', () => {
    const full: Ratings = { scales: REGISTRY.games.map((g) => ({ id: g.id, bots: g.bots.map((b, i) => bot(b.version, b.bot, 1000 + i)) })) };
    for (const r of botRows(REGISTRY, full)) expect(r.bound, r.key).toBe('estimate');
  });
});
