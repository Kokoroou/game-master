/** Ký hiệu gọn của biên bản; engine WASM chạy thật nên mọi nước trong đây đều hợp lệ. */
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import type { GameState, Move } from './EngineClient';
import { specStrings } from './specs';
import { buildTurns } from './turns';
import { WasmCore } from './wasmCore';
import { DirectTransport, WasmEngine } from './WasmEngine';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  wasm.initSync({ module: fs.readFileSync(new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url)) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});

async function shorts(game: 'chess' | 'xiangqi' | 'shatranj' | 'makruk', moves: Move[]): Promise<string[]> {
  const states: GameState[] = [await engine.newGame(game, {}, 1, 2)];
  for (const m of moves) states.push(await engine.apply(states[states.length - 1]!, m));
  return buildTurns(game, states).map((t) => t.short);
}

const sq = (name: string) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]!);
const chess = (line: string, game: 'chess' | 'shatranj' | 'makruk' = 'chess') =>
  shorts(
    game,
    line.split(' ').map((token) => {
      const [action, path] = token.includes(':') ? token.split(':') : ['move', token];
      return { action: action!, args: { from: sq(path!.slice(0, 2)), to: sq(path!.slice(2, 4)) } };
    }),
  );

describe('SAN cho Cờ vua', () => {
  it('nước thường, ăn quân, chiếu hết', async () => {
    expect(await chess('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7')).toEqual(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#']);
  });
  it('hai quân cùng tới được một ô thì ghi thêm cột', async () => {
    expect((await chess('d2d4 d7d5 g1f3 g8f6 b1d2')).at(-1)).toBe('Nbd2');
  });
  it('nhập thành và bắt tốt', async () => {
    expect((await chess('g1f3 a7a6 g2g3 a6a5 f1g2 a5a4 castle:e1g1')).at(-1)).toBe('O-O');
    expect((await chess('e2e4 a7a6 e4e5 d7d5 en_passant:e5d6')).at(-1)).toBe('exd6');
  });
});

describe('SAN cho Shatranj và Makruk', () => {
  it('chữ quân riêng, tốt tự phong', async () => {
    expect(await chess('c1e3 b7b6 e3g5 b6b5 b1c3 b5b4 a2a3 b4a3 d2d3 a3b2 d3d4 b2a1', 'shatranj')).toEqual(
      ['Ee3', 'b6', 'Eg5', 'b5', 'Nc3', 'b4', 'a3', 'bxa3', 'd3', 'axb2', 'd4', 'bxa1=F'],
    );
    expect(await chess('c1c2 b6b5 e1d2 b5b4 a3b4 a6a5 b4a5 h6h5 a5a6', 'makruk')).toEqual(
      ['Sc2', 'b5', 'Md2', 'b4', 'axb4', 'a5', 'bxa5', 'h5', 'a6=M'],
    );
  });
});

describe('WXF cho Cờ tướng', () => {
  it('pháo ngang, mã tiến, cả hai bên đếm cột từ phải của mình', async () => {
    const mv = (from: number, to: number): Move => ({ action: 'move', args: { from, to } });
    expect(await shorts('xiangqi', [mv(70, 67), mv(1, 20)])).toEqual(['C2.5', 'H2+3']);
  });
});
