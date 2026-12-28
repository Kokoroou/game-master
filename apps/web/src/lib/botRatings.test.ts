import { describe, expect, it } from 'vitest';
import { LEVEL_ITERATIONS, PLAYER_LEVELS } from '../engine/bots';
import { usesIterations } from '../engine/botRegistry';
import { GAME_IDS, SPECS, type GameId } from '../engine/specs';
import { abilities, botRows, firstSeatShares, isWebGame, quantileMs, REGISTRY, scaleTables, seatRecord, selectRows, timeShare, type BotRegistry, type Ratings, leaderboard, type BotRow } from './botRatings';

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
const skill = (ordinal: number) => ({ mu: ordinal + 6, sigma: 2, ordinal, status: 'ranked' as const, wins: 6, draws: 3, losses: 1 });
const bot = (version: string, name: string, ordinal: number) => ({ version, bot: name, games: 10, openskill: skill(ordinal) });
const ratings: Ratings = { scales: [{ id: 'chess', bots: [bot('1.0', 'random', 5), bot('1.1', 'guided:90', 12), bot('1.2', 'guided:5000', 30)] }] };

describe('bảng xếp hạng bot', () => {
  it('một bot mang hai tag vẫn là một dòng', () => {
    const rows = botRows(registry, ratings);
    expect(rows.map((r) => r.name)).toEqual(['Chess GM Bot 1.0', 'Chess GM Bot 1.1', 'Chess GM Bot 1.2', 'Kalah GM Bot 1.0']);
    expect(rows[2]).toMatchObject({ tags: ['hard', 'released'], level: 'hard', openskill: skill(30), iterations: 5000 });
    expect(rows[2]!.msPerMove).toBeCloseTo(10_500);
    expect(rows[0]!.level).toBeNull();
  });

  it('kết quả đo của cấu hình khác, hoặc chưa có, là chưa đo', () => {
    const rows = botRows(registry, ratings);
    for (const r of [rows[1]!, rows[3]!]) expect(r).toMatchObject({ openskill: null, games: 0, measured: null });
  });

  it('mỗi dòng cho biết thuật toán', () => {
    expect(botRows(registry, ratings).map((r) => r.algorithm)).toEqual(['random', 'guided', 'guided', 'random']);
  });

  it('chia bảng theo thang; chỉ đánh dấu bot OpenSkill cao nhất của mỗi thang', () => {
    const tables = scaleTables(botRows(registry, ratings), 'skill');
    expect(tables.map((t) => [t.id, t.gameId, t.strongest])).toEqual([['chess', 'chess', 'chess/1.2'], ['kalah', 'kalah', null]]);
    expect(tables[0]!.rows.map((r) => r.key)).toEqual(['chess/1.2', 'chess/1.0', 'chess/1.1']);
  });

  it('kết quả đo ghép theo cấu hình, nên bản tải lên đánh số phiên bản cũ vẫn dùng được', () => {
    const old: Ratings = { scales: [{ id: 'chess', bots: [bot('7.7', 'guided:5000', 28)] }] };
    expect(botRows(registry, old)[2]).toMatchObject({ openskill: skill(28), version: '1.2' });
  });

  it('OpenSkill, thời gian đo được và lợi thế đi trước lấy từ kết quả nếu có', () => {
    const openskill = skill(24);
    const bins = (i: number, n: number) => Array.from({ length: 48 }, (_, k) => (k === i ? n : 0));
    const balance = { games: 50, first_score: 0.6, draw_rate: 0.2, advantage: 'slight' as const };
    const full: Ratings = {
      scales: [{
        id: 'chess',
        bots: [{ ...bot('1.0', 'random', 24), games: 0 }, bot('1.2', 'guided:5000', 24)],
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

  it('lọc theo game và tag, sắp OpenSkill giảm dần, chưa có điểm ở cuối', () => {
    const rows = botRows(registry, ratings);
    const keys = (f: Parameters<typeof selectRows>[1]) => selectRows(rows, f).map((r) => r.key);
    expect(keys({ scale: 'chess', tag: '', sort: 'game' })).toEqual(['chess/1.2', 'chess/1.0', 'chess/1.1']);
    expect(keys({ scale: '', tag: 'released', sort: 'skill' })).toEqual(['chess/1.2', 'kalah/1.0']);
    expect(keys({ scale: '', tag: '', sort: 'name' })).toEqual(['chess/1.0', 'chess/1.1', 'chess/1.2', 'kalah/1.0']);
  });
});

describe('số liệu cho biểu đồ', () => {
  const pairs = [
    // Ván 0, 2, 4 do a (random) đi trước; ván 5 chưa đấu.
    { a_bot: 'random', b_bot: 'guided:5000', results: 'abbdb-' },
    { a_bot: 'guided:5000', b_bot: 'guided:100', results: 'at' },
  ];
  const bots = [bot('1.0', 'random', 5), bot('1.1', 'guided:100', 12), bot('1.2', 'guided:5000', 30)];
  const full: Ratings = { scales: [{ id: 'chess', bots, pairs }] };

  it('tách thắng, hoà, thua theo ghế: ván chẵn do a đi trước, chạm giới hạn nước là hoà', () => {
    expect(seatRecord(pairs, 'guided:5000')).toEqual({ first: { wins: 2, draws: 1, losses: 0 }, second: { wins: 2, draws: 1, losses: 1 } });
    expect(seatRecord(pairs, 'random')).toEqual({ first: { wins: 1, draws: 0, losses: 2 }, second: { wins: 0, draws: 1, losses: 1 } });
    expect(seatRecord(pairs, 'mcts:7')).toBeNull();
    expect(seatRecord([{ a_bot: 'random', b_bot: 'mcts:7', results: '--' }], 'random')).toBeNull();
  });

  it('đối đầu có đủ hai chiều và gộp cặp ghi ngược', () => {
    const rows = botRows(registry, full);
    const twice: Ratings = { scales: [{ id: 'chess', bots, pairs: [...pairs, { a_bot: 'guided:100', b_bot: 'guided:5000', results: 'a' }] }] };
    const duels = scaleTables(rows, 'skill', twice, registry)[0]!.duels;
    expect(duels.get('chess/1.2')!.get('chess/1.0')).toEqual({ wins: 3, draws: 1, losses: 1 });
    expect(duels.get('chess/1.0')!.get('chess/1.2')).toEqual({ wins: 1, draws: 1, losses: 3 });
    expect(duels.get('chess/1.2')!.get('chess/1.1')).toEqual({ wins: 1, draws: 1, losses: 1 });
    expect(duels.get('chess/1.0')!.get('chess/1.1')).toBeUndefined();
  });

  it('màu theo thứ tự đăng ký, không theo thứ hạng; bot ngẫu nhiên không có màu', () => {
    expect(botRows(registry, full).slice(0, 3).map((r) => r.slot)).toEqual(['7', '1', '2']);
  });

  it('năng lực chỉ gồm trục mà mọi bot đều có số; thiếu nhiều quá thì không vẽ', () => {
    const web = new Set(['1.1', '1.2']);
    const got = abilities(botRows(registry, full).filter((r) => r.scaleId === 'chess'), web)!;
    expect(got.axes).toEqual(['strength', 'certainty', 'second', 'first']);
    expect(got.bots.map((b) => b.row.version)).toEqual(['1.1', '1.2']);
    expect(got.bots[1]!.values).toMatchObject({ strength: 1, first: 2.5 / 3, second: 2.5 / 4 });
    expect(abilities(botRows(registry, ratings).filter((r) => r.scaleId === 'chess'), web)).toBeNull();
    expect(abilities(botRows(registry), web)).toBeNull();
  });

  it('năng lực vẽ bot của web và bản Released; không dùng ở đâu thì vẽ mọi bot có điểm', () => {
    const chess = botRows(registry, full).filter((r) => r.scaleId === 'chess');
    const drawn = (rows: BotRow[], web: string[]) => abilities(rows, new Set(web))!.bots.map((b) => b.row.version);
    expect(drawn(chess, ['1.1'])).toEqual(['1.1', '1.2']);
    expect(drawn(chess.map((r) => ({ ...r, tags: [] })), ['1.1'])).toEqual(['1.1']);
    expect(drawn(chess.map((r) => ({ ...r, tags: [] })), [])).toEqual(chess.filter((r) => r.openskill).map((r) => r.version));
  });

  it('ghế đi trước: thắng + hoà + thua = 1; thang thời gian đầy ở ngưỡng web', () => {
    const s = firstSeatShares({ games: 80, first_score: 0.625, draw_rate: 0.3, advantage: 'slight' });
    expect(s.win).toBeCloseTo(0.475);
    expect(s.loss).toBeCloseTo(0.225);
    expect(timeShare(0.05)).toBe(0);
    expect(timeShare(10_000)).toBe(1);
    expect(timeShare(99_999)).toBe(1);
  });
});

describe('games/bots.json', () => {
  it('mọi game có bot trên web đều có mặt, preset có thật, mỗi mức đúng một bot, bot họ MCTS đúng số vòng của mức', () => {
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
        expect(tagged, `${g.id} ${l}`).toHaveLength(1);
        const { algorithm, iterations } = tagged[0]!;
        // Số vòng chỉ ràng buộc thuật toán tìm kiếm; mức nào dùng thuật toán khác do `Level::spec_for` quyết định.
        if (usesIterations(algorithm)) expect(iterations, `${g.id} ${l}`).toBe(LEVEL_ITERATIONS[l]);
      }
    }
  });

  it('chưa có số liệu trên máy chủ thì mọi bot là chưa đo', () => {
    const rows = botRows();
    expect(rows).toHaveLength(REGISTRY.games.reduce((n, g) => n + g.bots.length, 0));
    for (const r of rows) expect(r, r.key).toMatchObject({ openskill: null, games: 0, measured: null });
    for (const t of scaleTables(rows, 'skill')) expect(t, t.id).toMatchObject({ strongest: null, balance: null });
  });

  it('số liệu tải lên đúng cấu hình đã đăng ký thì ghép được vào mọi bot', () => {
    const full: Ratings = { scales: REGISTRY.games.map((g) => ({ id: g.id, bots: g.bots.map((b, i) => bot(b.version, b.bot, i)) })) };
    for (const r of botRows(REGISTRY, full)) expect(r.openskill, r.key).not.toBeNull();
  });
});

describe('leaderboard', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({ version: `2.${i + 1}`, openskill: { ordinal: 100 - i } }) as BotRow);
  const versions = (web: string[]) => leaderboard(rows, new Set(web)).map((e) => e.row.version);

  it('lấy 10 bot điểm cao nhất', () => {
    expect(versions(['2.1', '2.2', '2.3'])).toEqual(rows.slice(0, 10).map((r) => r.version));
  });

  it('bot web ngoài top 10 thế chỗ bot thấp nhất và nằm cuối, kèm hạng thật', () => {
    const got = leaderboard(rows, new Set(['2.12', '2.13', '2.14']));
    expect(got.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 12, 13, 14]);
    expect(versions(['2.1', '2.13', '2.14'])).toEqual(['2.1', '2.2', '2.3', '2.4', '2.5', '2.6', '2.7', '2.8', '2.13', '2.14']);
  });

  it('bot web chưa có điểm vẫn có mặt, không có hạng; chưa bot nào có điểm thì trống', () => {
    const unrated = [...rows.slice(0, 2), { version: '2.99', openskill: null } as BotRow];
    expect(leaderboard(unrated, new Set(['2.99'])).map((e) => e.rank)).toEqual([1, 2, null]);
    expect(leaderboard([unrated[2]!], new Set(['2.99']))).toEqual([]);
  });
});
