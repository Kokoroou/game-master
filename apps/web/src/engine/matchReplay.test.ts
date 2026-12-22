import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import mnkSpec from '../../../../games/mnk/spec.json?raw';
import ludoSpec from '../../../../games/ludo/spec.json?raw';
import type { GameState, Move } from './EngineClient';
import { canExtend, matchesServer, replayMatch } from './matchReplay';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, stateJsonOf, WasmEngine } from './WasmEngine';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, { mnk: mnkSpec, ludo: ludoSpec })));
});

/** Giả lập máy chủ: seed bí mật, tự gieo xúc xắc; trả danh sách nước và State (đã bỏ seed) sau `limit` nước. */
async function serverGame(gameId: string, params: Record<string, unknown>, players: number, seed: number, limit: number) {
  let s = await engine.newGame(gameId, params, seed, players);
  while (!snapshotOf(s).terminal && s.moves.length < limit) {
    const mv = snapshotOf(s).chance !== null ? (await engine.sampleChance(s))! : await engine.botMove(s, 'random');
    s = await engine.apply(s, mv);
  }
  const pub = JSON.parse(stateJsonOf(s)) as Record<string, unknown>;
  delete pub.seed;
  return { moves: s.moves as Move[], state: pub };
}

describe('replayMatch', () => {
  it('cá ngựa: dựng lại đúng State của máy chủ mà không cần seed', async () => {
    const params = { preset: 'nhanh-2-ngua' };
    const srv = await serverGame('ludo', params, 2, 987654321, 60);
    expect(srv.moves.some((m) => m.action === 'chance')).toBe(true);
    const { states, rebuilt } = await replayMatch(engine, { gameId: 'ludo', params, players: 2, moves: srv.moves });
    expect(rebuilt).toBe(true);
    expect(states).toHaveLength(srv.moves.length + 1);
    expect(matchesServer(states[states.length - 1]!, srv.state)).toBe(true);
    const mine = snapshotOf(states[states.length - 1]!);
    expect(mine.pieces).toEqual(srv.state['pieces']);
  });

  it('chỉ áp các nước mới khi danh sách cũ là tiền tố', async () => {
    const params = { preset: 'tictactoe' };
    const srv = await serverGame('mnk', params, 2, 5, 9);
    const t = { gameId: 'mnk', params, players: 2, moves: srv.moves };
    const part = await replayMatch(engine, { ...t, moves: srv.moves.slice(0, 2) });
    expect(canExtend(part.states, t)).toBe(true);
    const full = await replayMatch(engine, t, part.states);
    expect(full.rebuilt).toBe(false);
    expect(full.states[2]).toBe(part.states[2]);
    expect(matchesServer(full.states[full.states.length - 1]!, srv.state)).toBe(true);
  });

  it('dựng lại từ đầu khi lịch sử khác (nước khác, game khác)', async () => {
    const params = { preset: 'tictactoe' };
    const a = await replayMatch(engine, { gameId: 'mnk', params, players: 2, moves: [{ action: 'place', args: { cell: 0 } }] });
    const t = { gameId: 'mnk', params, players: 2, moves: [{ action: 'place', args: { cell: 4 } }] };
    expect(canExtend(a.states, t)).toBe(false);
    expect(canExtend(a.states, { ...t, gameId: 'ludo' })).toBe(false);
    expect(canExtend(a.states, { ...t, params: { preset: 'gomoku-freestyle' } })).toBe(false);
    const b = await replayMatch(engine, t, a.states);
    expect(b.rebuilt).toBe(true);
    expect(snapshotOf(b.states[1]!).last_cell).toBe(4);
  });

  it('matchesServer phát hiện lệch lượt', async () => {
    const s: GameState = await engine.newGame('mnk', { preset: 'tictactoe' }, 0, 2);
    expect(matchesServer(s, { current_player: 1, terminal: false })).toBe(false);
    expect(matchesServer(s, { current_player: 0, terminal: false })).toBe(true);
  });
});
