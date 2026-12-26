import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import { draftFamily, draftFits } from './draft';
import { isRaceGame } from './race';
import { BOARD_GAME_IDS, specStrings, type GameId } from './specs';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';

let specs: Record<GameId, string>;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  wasm.initSync({ module: fs.readFileSync(new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url)) });
  specs = specStrings(wasm);
});

const engine = () => new WasmEngine(new DirectTransport(new WasmCore(wasm, specs)));
const edit = (id: GameId, change: (s: any) => void) => {
  const spec = JSON.parse(specs[id]);
  change(spec);
  return JSON.stringify(spec);
};

describe('draftFamily', () => {
  it('biến thể giữ nguyên hình của game gốc dùng bàn của game gốc', () => {
    // Game có xúc xắc không chơi thử được ở trang nháp.
    const dice = BOARD_GAME_IDS.filter(isRaceGame);
    expect(dice).toHaveLength(3);
    for (const game of dice) expect(draftFamily(specs[game], game), game).toBeNull();
    for (const game of BOARD_GAME_IDS.filter((g) => !isRaceGame(g))) expect(draftFamily(specs[game], game), game).toMatchObject({ kind: 'base', game });
  });
  it('game đặt quân trên lưới dùng bàn X/O', () => {
    expect(draftFamily(specs.mnk, null)).toEqual({ kind: 'grid', action: 'place', arg: 'cell' });
    expect(draftFamily(specs['mnk-gravity'], 'mnk')).toMatchObject({ kind: 'grid' });
  });
  it('từ chối thứ các bàn không vẽ được', () => {
    expect(draftFamily(specs.ludo, 'ludo')).toBeNull();
    expect(draftFamily(specs.harvest, 'harvest')).toBeNull();
    expect(draftFamily(specs.breakthrough, null)).toBeNull();
    expect(draftFamily('không phải JSON', null)).toBeNull();
    expect(draftFamily(edit('mnk', (s) => (s.players.min = 3)), null)).toBeNull();
    expect(draftFamily(edit('breakthrough', (s) => (s.components.board.grid.rows = 6)), 'breakthrough')).toBeNull();
    expect(draftFamily(edit('draughts', (s) => s.components.pieces.push({ id: 'dragon' })), 'draughts')).toBeNull();
    expect(draftFamily(edit('breakthrough', (s) => s.actions[0].effects.unshift('end_turn')), 'breakthrough')).toBeNull();
  });
  it('bàn quá lớn thì không vẽ', async () => {
    const state = await engine().newGame('dots-and-boxes', {}, 1, 2);
    const fits = (rows: number) => draftFits({ kind: 'base', game: 'dots-and-boxes', params: { rows, cols: 3 } }, snapshotOf(state));
    expect(fits(3)).toBe(true);
    expect(fits(11)).toBe(false);
  });
});

describe('loadDraft', () => {
  it('chơi theo spec bản nháp, không phải spec có sẵn cùng tên', async () => {
    const e = engine();
    const tiny = edit('mnk', (s) => {
      for (const p of s.parameters) p.default = 3;
    });
    await e.loadDraft('mnk', tiny, 'mnk');
    const state = await e.newGame('mnk', {}, 1, 2);
    expect(snapshotOf(state).board.cells).toHaveLength(9);
    expect(await e.legalMoves(state)).toHaveLength(9);
  });
  it('mọi game gốc đều qua được trần chi phí của chính nó', async () => {
    for (const game of BOARD_GAME_IDS) await expect(engine().loadDraft(game, specs[game], game), game).resolves.toBeUndefined();
  });
  it('từ chối spec không qua checkSpec', async () => {
    const big = edit('mnk', (s) => {
      for (const p of s.parameters) p.default = 64;
    });
    await expect(engine().loadDraft('mnk', big, null)).rejects.toThrow('draft_rejected');
    await expect(engine().loadDraft('mnk', '{}', null)).rejects.toThrow('draft_rejected');
  });
  it('biến thể Cờ vua giữ được câu hỏi "đang bị chiếu"', async () => {
    const e = engine();
    await e.loadDraft('chess', specs.chess, 'chess');
    expect(snapshotOf(await e.newGame('chess', {}, 1, 2)).royal).toEqual({ check: null, stuck: false });
  });
});

