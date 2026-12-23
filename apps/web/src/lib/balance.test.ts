import caroSrc from '../content/guide/vi/caro.mdx?raw';
import ludoSrc from '../content/guide/vi/ludo.mdx?raw';
import caroEnSrc from '../content/guide/en/caro.mdx?raw';
import ludoEnSrc from '../content/guide/en/ludo.mdx?raw';
import harvestSrc from '../content/guide/vi/mua-vu.mdx?raw';
import harvestEnSrc from '../content/guide/en/mua-vu.mdx?raw';
import { describe, expect, it } from 'vitest';
import { ci, firstPlayerSentence, pct, reports, skillSentence, type ReportId } from './balance';

describe('số liệu cân bằng', () => {
  it('đủ 11 báo cáo, tất cả có đủ phần cần cho trang guide', () => {
    const ids = Object.keys(reports) as ReportId[];
    expect(ids).toHaveLength(11);
    for (const id of ids) {
      const r = reports[id];
      expect(r.first_player_advantage.seats.length).toBe(r.game.players);
      expect(r.first_player_advantage.games).toBeGreaterThanOrEqual(2000);
      expect(r.game_length.decisions.mean).toBeGreaterThan(0);
      expect(r.skill_vs_luck.games).toBeGreaterThan(0);
    }
  });

  it('định dạng phần trăm kiểu Việt', () => {
    expect(pct(0.5873)).toBe('58,7%');
    expect(ci(reports.tictactoe.first_player_advantage.seats[0]!.wins)).toMatch(/^\d+,\d–\d+,\d%$/);
  });

  it('câu giải thích trích đúng số từ JSON', () => {
    const r = reports.tictactoe;
    const s = firstPlayerSentence(r);
    expect(s).toContain(pct(r.first_player_advantage.seats[0]!.wins.rate));
    expect(s).toContain('ngẫu nhiên');
    expect(skillSentence(r)).toContain(pct(r.skill_vs_luck.wins.rate));
  });

  it('tic-tac-toe: đi trước có lợi rõ rệt khi chơi ngẫu nhiên', () => {
    const w = reports.tictactoe.first_player_advantage.seats[0]!.wins;
    expect(w.ci95[0]).toBeGreaterThan(0.5);
  });
});

describe('trang guide dùng số liệu từ JSON', () => {
  it('caro.mdx nhúng đủ báo cáo caro', () => {
    const src = caroSrc;
    for (const id of ['tictactoe', 'gomoku-freestyle', 'caro-19']) expect(src).toContain(`<BalanceStats id="${id}"`);
    expect(src).toContain('Số liệu cân bằng');
    expect(src).toContain('Chơi sao cho tốt');
  });
  it('ludo.mdx nhúng báo cáo 2, 3, 4 người và sơ đồ bàn', () => {
    const src = ludoSrc;
    for (const id of ['ludo-2', 'ludo-3', 'ludo-4']) expect(src).toContain(`<BalanceStats id="${id}"`);
    expect(src).toContain('<LudoBoard locale="vi" />');
    expect(src).toContain('Chơi sao cho tốt');
  });
  it('bản tiếng Anh nhúng cùng bộ báo cáo với locale="en"', () => {
    for (const id of ['tictactoe', 'gomoku-freestyle', 'caro-19']) expect(caroEnSrc).toContain(`<BalanceStats id="${id}" level={4} locale="en" />`);
    for (const id of ['ludo-2', 'ludo-3', 'ludo-4']) expect(ludoEnSrc).toContain(`<BalanceStats id="${id}" level={4} locale="en" />`);
    expect(ludoEnSrc).toContain('<LudoBoard locale="en" />');
    expect(caroEnSrc).toContain('## Playing well');
  });
  it('mua-vu.mdx nhúng báo cáo Mùa vụ 2, 3, 4 người ở cả hai ngôn ngữ', () => {
    for (const id of ['harvest-2', 'harvest-3', 'harvest-4']) {
      expect(harvestSrc).toContain(`<BalanceStats id="${id}" level={4} locale="vi" />`);
      expect(harvestEnSrc).toContain(`<BalanceStats id="${id}" level={4} locale="en" />`);
    }
  });
});

describe('số liệu theo ngôn ngữ', () => {
  it('định dạng số kiểu Anh và câu giải thích tiếng Anh', () => {
    expect(pct(0.5873, 'en')).toBe('58.7%');
    expect(ci(reports.tictactoe.first_player_advantage.seats[0]!.wins, 'en')).toMatch(/^\d+\.\d–\d+\.\d%$/);
    const s = firstPlayerSentence(reports.tictactoe, 'en');
    expect(s).toContain('random');
    expect(s).toContain(pct(reports.tictactoe.first_player_advantage.seats[0]!.wins.rate, 'en'));
    expect(skillSentence(reports.tictactoe, 'en')).toContain('MCTS bot');
  });
});

describe('điểm bot chỉ dành cho admin', () => {
  it('repo không có file kết quả đấu, báo cáo cân bằng không có Elo', () => {
    expect(Object.keys(import.meta.glob('../../../../docs/research/bot-ratings/ratings*'))).toEqual([]);
    for (const [id, r] of Object.entries(reports)) expect((r.skill_vs_luck as { elo?: unknown }).elo ?? null, id).toBeNull();
  });
});
