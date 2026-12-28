/**
 * Bot của các game bàn cờ (hàm đánh giá `games/<id>/bot.json`, ADR 0010): mức theo cỡ bàn, ván trọn vẹn trên engine WASM
 * và câu tả lượt của bot (đi thêm lượt, ăn liên tiếp, bắt quân, bỏ lượt).
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import { BOARD_MS_PER_ITERATION, botSpec, clampLevel, LEVELS, levelAllowed, setBotConfig } from './bots';
import type { BotLevel, GameParams, GameState } from './EngineClient';
import { BOARD_GAME_IDS, hasBots, SPECS, specStrings, type BoardGameId } from './specs';
import { buildTurns, turnSentence } from './turns';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';
import { DEFAULT_SETTINGS, setupParams } from '../components/play/settings';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});
afterEach(() => setBotConfig(null));

async function playOut(game: BoardGameId, params: GameParams, seed: number, bots: [BotLevel, BotLevel]) {
  const states: GameState[] = [await engine.newGame(game, params, seed, 2)];
  for (;;) {
    const s = states[states.length - 1]!;
    if (await engine.isTerminal(s)) return states;
    const move = (await engine.isChanceNode(s)) ? (await engine.sampleChance(s))! : await engine.botMove(s, bots[s.currentPlayer] as BotLevel);
    states.push(await engine.apply(s, move));
  }
}

const allowed = (g: BoardGameId, preset: string) => LEVELS.filter((l) => levelAllowed(l, g, preset ? { preset } : {}, 2));

describe('mức bot theo thời gian đo được', () => {
  it('mọi game bàn cờ có số đo, và số đo riêng chỉ ghi cho preset có thật', () => {
    for (const g of BOARD_GAME_IDS) {
      const table = BOARD_MS_PER_ITERATION[g];
      expect(table[''], g).toBeGreaterThan(0);
      for (const p of Object.keys(table)) if (p) expect(SPECS[g].presets, `${g} ${p}`).toHaveProperty(p);
      for (const p of ['', ...Object.keys(SPECS[g].presets)]) expect(allowed(g, p), `${g} ${p}`).toContain('easy');
    }
  });

  it('mức vượt ngân sách thời gian bị tắt', () => {
    expect(allowed('kalah', 'chuan')).toEqual([...LEVELS]);
    expect(allowed('dots-and-boxes', 'chuan')).toEqual([...LEVELS]);
    expect(allowed('dots-and-boxes', '5x5')).toEqual([...LEVELS]);
    expect(allowed('reversi', 'chuan')).toEqual([...LEVELS]);
    expect(allowed('chess', '')).toEqual(['random', 'easy', 'medium']);
    expect(allowed('xiangqi', '')).toEqual([...LEVELS]);
    expect(allowed('shatranj', '')).toEqual([...LEVELS]);
    expect(allowed('makruk', '')).toEqual([...LEVELS]);
    expect(allowed('reversi', '10x10')).toEqual(['random', 'easy', 'medium']);
    expect(clampLevel('hard', 'reversi', { preset: '10x10' }, 2)).toBe('medium');
  });

  it('admin đổi số vòng: game bàn cờ dùng guided:N, engine nhận được', async () => {
    const levels = { easy: { enabled: true, version: '11.2' }, medium: { enabled: true, version: '11.2' }, hard: { enabled: true, version: '11.3' } };
    setBotConfig({ games: { kalah: { defaultLevel: 'easy', levels } } });
    expect(botSpec('easy', 'kalah')).toBe('guided:1000');
    expect(botSpec('medium', 'kalah')).toBe('medium');
    const s = await engine.newGame('kalah', { preset: 'chuan' }, 1, 2);
    expect(await engine.legalMoves(s)).toContainEqual(await engine.botMove(s, 'easy'));
  });
});

describe('bot chơi trọn ván', () => {
  // Rắn và thang, Trò con ngỗng chỉ có may rủi nên không mức nào hơn mức nào.
  const LUCK = ['snakes-and-ladders', 'game-of-the-goose'];
  it.each(BOARD_GAME_IDS.filter((g) => hasBots(g) && !LUCK.includes(g)))('%s: bot Dễ thắng bot Ngẫu nhiên ở phần lớn ván', async (g) => {
    const params = setupParams({ ...DEFAULT_SETTINGS, gameId: g, boardPresets: { ...DEFAULT_SETTINGS.boardPresets, reversi: '6x6' } });
    let wins = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const seat = seed % 2;
      const states = await playOut(g, params, seed, seat === 0 ? ['easy', 'random'] : ['random', 'easy']);
      if (snapshotOf(states[states.length - 1]!).winner === seat) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(3);
  }, 60000);

  it.each([
    ['kalah', { preset: 'chuan' }, /^Bot .*đi thêm lượt, rải hố/],
    ['draughts', {}, /^Bot .*ăn 1 quân, nhảy từ/],
    ['nine-mens-morris', { preset: 'chuan' }, /^Bot .*xếp được cối, bắt quân/],
    ['reversi', { preset: '6x6' }, /^Bot .*bỏ lượt/],
    ['dots-and-boxes', { preset: 'chuan' }, /^Bot .*khép 1 ô, nối cạnh/],
  ] as const)('%s: lượt nhiều bước của bot gom thành một câu', async (g, params, pattern) => {
    const states = await playOut(g, params, 3, ['easy', 'easy']);
    expect(buildTurns(g, states).some((t) => pattern.test(turnSentence(g, t, ['easy', 'easy'])))).toBe(true);
  }, 60000);
});
