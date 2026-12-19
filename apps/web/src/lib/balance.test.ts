import mnkSrc from '../content/guide/mnk.mdx?raw';
import ludoSrc from '../content/guide/ludo.mdx?raw';
import { describe, expect, it } from 'vitest';
import { ci, firstPlayerSentence, pct, reports, skillSentence, type ReportId } from './balance';

describe('số liệu cân bằng', () => {
  it('đủ 8 báo cáo, tất cả có đủ phần cần cho trang guide', () => {
    const ids = Object.keys(reports) as ReportId[];
    expect(ids).toHaveLength(8);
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
  it('mnk.mdx nhúng đủ báo cáo caro', () => {
    const src = mnkSrc;
    for (const id of ['tictactoe', 'gomoku-freestyle', 'caro-19']) expect(src).toContain(`<BalanceStats id="${id}"`);
    expect(src).toContain('Số liệu cân bằng');
    expect(src).toContain('Chơi sao cho tốt');
  });
  it('ludo.mdx nhúng báo cáo 2, 3, 4 người và sơ đồ bàn', () => {
    const src = ludoSrc;
    for (const id of ['ludo-2', 'ludo-3', 'ludo-4']) expect(src).toContain(`<BalanceStats id="${id}"`);
    expect(src).toContain('<LudoBoard />');
    expect(src).toContain('Chơi sao cho tốt');
  });
});
