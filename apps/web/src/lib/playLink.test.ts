import { describe, expect, it } from 'vitest';
import harvest from '../../../../games/harvest/spec.json';
import ruleCodes from '../../../../games/rule-codes.json';
import { applyPlayQuery, DEFAULT_SETTINGS } from '../components/play/settings';
import { GAME_IDS, isBoardGame, SPECS } from '../engine/specs';
import { parsePlayQuery, playHref } from './playLink';

const codes: Record<string, Record<string, string>> = ruleCodes;
const presets: Record<string, object> = { mnk: SPECS.mnk.presets, ludo: SPECS.ludo.presets, harvest: harvest.presets };
const search = (href: string) => href.slice(href.indexOf('?'));
/**
 * Game chọn luật bằng mã trong link. Caro thả quân chỉ có một cấu hình trên web (bàn 6×7) nên chưa cần mã luật.
 * Các game bàn cờ (`BOARD_GAME_IDS`) chưa có mã trong `games/rule-codes.json` (dữ liệu, thêm ở PR riêng): link ghi khoá
 * preset như preset chưa có mã.
 */
const CODED = GAME_IDS.filter((g) => g !== 'mnk-gravity' && !isBoardGame(g));

describe('mã luật (games/rule-codes.json)', () => {
  it('mọi preset của game chơi được có đúng một mã', () => {
    for (const game of CODED) {
      expect(Object.values(codes[game]!).sort()).toEqual(Object.keys(SPECS[game].presets).sort());
    }
  });

  it('mã không trùng giữa các game và mỗi mã trỏ tới preset có thật', () => {
    const all = Object.values(codes).flatMap((c) => Object.keys(c));
    expect(new Set(all).size).toBe(all.length);
    for (const [game, table] of Object.entries(codes)) {
      for (const preset of Object.values(table)) expect(Object.keys(presets[game] ?? {})).toContain(preset);
    }
  });

  it('link tạo ra luôn ghi mã, nhận cả khoá preset lẫn mã', () => {
    for (const game of CODED) {
      for (const [code, preset] of Object.entries(codes[game]!)) {
        const href = `/play?game=${game}&rule=${code}`;
        expect(playHref('vi', { game, rule: preset })).toBe(href);
        expect(playHref('vi', { game, preset })).toBe(href);
        expect(playHref('vi', { game, rule: code })).toBe(href);
        expect(parsePlayQuery(search(href))).toMatchObject({ game, rule: preset });
      }
    }
  });

  it('preset chưa có mã thì ghi khoá', () => {
    expect(playHref('vi', { game: 'ludo', rule: 'luat-moi' })).toBe('/play?game=ludo&rule=luat-moi');
  });

  it('Kalah, Ô ăn quan, Nối điểm tạo ô: link ghi khoá preset, /play điền đúng luật', () => {
    expect(playHref('vi', { game: 'o-an-quan', rule: 'khong-quan-non' })).toBe('/play?game=o-an-quan&rule=khong-quan-non');
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?game=o-an-quan&rule=khong-quan-non')).toMatchObject({
      gameId: 'o-an-quan',
      boardPresets: { ...DEFAULT_SETTINGS.boardPresets, 'o-an-quan': 'khong-quan-non' },
    });
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?game=dots-and-boxes&rule=5x5').boardPresets['dots-and-boxes']).toBe('5x5');
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?game=kalah&rule=khong-co').boardPresets.kalah).toBe('chuan');
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?game=reversi&rule=6x6').boardPresets.reversi).toBe('6x6');
    // Cờ đam không có preset: link chỉ ghi game, luật lạ bị bỏ qua.
    expect(playHref('vi', { game: 'draughts' })).toBe('/play?game=draughts');
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?game=draughts&rule=chuan')).toMatchObject({ gameId: 'draughts', boardPresets: { draughts: '' } });
  });

  it('thiếu game thì suy từ mã; mã của game khác bị bỏ qua', () => {
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?rule=ludo04')).toMatchObject({ gameId: 'ludo', ludoPreset: 'nhay-qua-o-an-toan' });
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?rule=mnk01')).toMatchObject({ gameId: 'mnk', mnkPreset: '3x3' });
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?rule=harvest01')).toMatchObject({ gameId: 'harvest', harvestPreset: 'chuan' });
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?rule=khong-co')).toBe(DEFAULT_SETTINGS);
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?game=mnk&rule=ludo04')).toMatchObject({ gameId: 'mnk', mnkPreset: DEFAULT_SETTINGS.mnkPreset });
  });

  it('link cũ (khoá preset, `preset=`) vẫn chạy', () => {
    for (const q of ['?game=ludo&rule=nhay-qua-o-an-toan', '?game=ludo&preset=nhay-qua-o-an-toan', '?preset=nhay-qua-o-an-toan', '?preset=ludo04']) {
      expect(applyPlayQuery(DEFAULT_SETTINGS, q)).toMatchObject({ gameId: 'ludo', ludoPreset: 'nhay-qua-o-an-toan' });
    }
  });
});
