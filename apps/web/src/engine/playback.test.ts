import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import { isStepped, playSteps, sowSteps } from './playback';
import { specStrings } from './specs';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});

const STD = { preset: 'chuan' };

describe('phát lại từng bước', () => {
  it('nước mở đầu Ô ăn quan: bốc rồi rải từng ô một hạt', async () => {
    const s = await engine.newGame('o-an-quan', STD, 1, 2);
    const steps = sowSteps(snapshotOf(s), await engine.trace(s, { action: 'sow', args: { cell: 4, dir: 1 } }));
    expect(steps.slice(0, 6).map((x) => [x.kind, x.cell, x.hand])).toEqual([
      ['pickup', 5, 5],
      ['drop', 6, 4],
      ['drop', 7, 3],
      ['drop', 8, 2],
      ['drop', 9, 1],
      ['drop', 10, 0],
    ]);
    expect(steps.every((x) => x.snap.current_player === 0)).toBe(true);
  });

  it.each(['kalah', 'oware', 'congkak', 'o-an-quan'] as const)('%s: bước cuối khớp thế sau nước đi', async (game) => {
    expect(isStepped(game)).toBe(true);
    let s = await engine.newGame(game, STD, 7, 2);
    for (let i = 0; i < 200 && !(await engine.isTerminal(s)); i++) {
      const mv = await engine.botMove(s, 'random');
      const steps = sowSteps(snapshotOf(s), await engine.trace(s, mv));
      const next = await engine.apply(s, mv);
      expect(steps.length).toBeGreaterThan(0);
      expect(steps[steps.length - 1]!.snap.vars.arrays).toEqual(snapshotOf(next).vars.arrays);
      expect(Math.min(...steps.map((x) => x.hand))).toBeGreaterThanOrEqual(0);
      s = next;
    }
  });

  it.each(['ludo', 'snakes-and-ladders', 'royal-game-of-ur', 'game-of-the-goose'] as const)('%s: quân tới đúng ô sau các bước', async (game) => {
    expect(isStepped(game)).toBe(true);
    let s = await engine.newGame(game, {}, 3, 2);
    let walked = 0;
    for (let i = 0; i < 300 && !(await engine.isTerminal(s)); i++) {
      const mv = (await engine.sampleChance(s)) ?? (await engine.botMove(s, 'random'));
      const steps = playSteps(game, snapshotOf(s), await engine.trace(s, mv));
      const next = await engine.apply(s, mv);
      const at = (x: ReturnType<typeof snapshotOf>) => x.pieces?.map((p) => p.progress);
      if (steps.length > 0) expect(at(steps[steps.length - 1]!.snap)).toEqual(at(snapshotOf(next)));
      else expect(at(snapshotOf(next))).toEqual(at(snapshotOf(s)));
      if (steps.length > 1) walked++;
      s = next;
    }
    expect(walked).toBeGreaterThan(0);
  });
});
