import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import mnkSpec from '../../../../games/mnk/spec.json?raw';
import ludoSpec from '../../../../games/ludo/spec.json?raw';
import { clampLevel, levelAllowed } from './bots';
import type { GameState, Move } from './EngineClient';
import { IllegalMoveError } from './EngineClient';
import { capturedBetween, cellRC, describeLudoMove, RING_RC, trackCell } from './ludo';
import { apiPayload, buildRecord, parseRecord } from './record';
import { buildTurns, turnSentence } from './turns';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';

let engine: WasmEngine;

beforeAll(async () => {
  // node:fs nạp động để không cần @types/node cho cả dự án.
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, { mnk: mnkSpec, ludo: ludoSpec })));
});

/** Chơi tới hết bằng bot (hoặc tới `limit` nước). */
async function playOut(s: GameState, levels: Move['action'][] | string[], limit = 20000): Promise<GameState[]> {
  const states = [s];
  while (!(await engine.isTerminal(s)) && states.length <= limit) {
    const mv = (await engine.isChanceNode(s))
      ? (await engine.sampleChance(s))!
      : await engine.botMove(s, levels[s.currentPlayer] as 'random');
    s = await engine.apply(s, mv);
    states.push(s);
  }
  return states;
}

describe('WasmEngine: caro', () => {
  it('chơi trọn ván tic-tac-toe, engine báo kết quả', async () => {
    const s0 = await engine.newGame('mnk', { preset: 'tictactoe' }, 1, 2);
    expect(s0.currentPlayer).toBe(0);
    expect(await engine.legalMoves(s0)).toHaveLength(9);
    const states = await playOut(s0, ['medium', 'random']);
    const last = states[states.length - 1]!;
    expect(await engine.isTerminal(last)).toBe(true);
    const r = await engine.returns(last);
    expect(r.reduce((a, b) => a + b, 0)).toBe(0);
    expect(last.currentPlayer).toBe(-1);
  });

  it('nước sai ném IllegalMoveError', async () => {
    const s0 = await engine.newGame('mnk', { m: 4, n: 4, k: 3 }, 1, 2);
    const s1 = await engine.apply(s0, { action: 'place', args: { cell: 5 } });
    await expect(engine.apply(s1, { action: 'place', args: { cell: 5 } })).rejects.toBeInstanceOf(IllegalMoveError);
  });

  it('bot tất định: cùng state, cùng mức thì cùng nước', async () => {
    const s0 = await engine.newGame('mnk', { preset: 'gomoku-freestyle' }, 42, 2);
    const a = await engine.botMove(s0, 'easy');
    expect(await engine.botMove(s0, 'easy')).toEqual(a);
  });
});

describe('WasmEngine: cờ cá ngựa', () => {
  it('nút may rủi: gieo rồi engine quyết định mặt xúc xắc theo seed', async () => {
    const s0 = await engine.newGame('ludo', { preset: 'dan-gian' }, 9, 4);
    expect(await engine.isChanceNode(s0)).toBe(false);
    expect(await engine.legalMoves(s0)).toEqual([{ action: 'roll', args: {} }]);
    const s1 = await engine.apply(s0, { action: 'roll', args: {} });
    expect(await engine.isChanceNode(s1)).toBe(true);
    const c = (await engine.sampleChance(s1))!;
    expect(c.action).toBe('chance');
    expect(await engine.sampleChance(s1)).toEqual(c);
    const s2 = await engine.apply(s1, c);
    expect(snapshotOf(s2).vars.global['roll']).toBe(Number(c.args['outcome']) + 1);
  });

  it('4 bot chơi trọn ván, phát lại khớp, xuất/nhập GameRecord', async () => {
    const params = { preset: 'nhanh-2-ngua' };
    const s0 = await engine.newGame('ludo', params, 3, 4);
    const states = await playOut(s0, ['random', 'random', 'random', 'random']);
    const last = states[states.length - 1]!;
    const snap = snapshotOf(last);
    expect(snap.terminal).toBe(true);
    expect(snap.winner).not.toBeNull();
    const rec = buildRecord({
      gameId: 'ludo',
      params,
      specHash: await engine.specHash('ludo', params),
      seed: 3,
      players: 4,
      moves: last.moves,
      result: { winner: snap.winner, returns: snap.returns! },
      seats: ['random', 'random', 'random', 'random'],
    });
    expect(rec.params['pieces']).toBe(2);
    // Engine chấp nhận tệp xuất ra (khoá thêm seat_kinds bị bỏ qua) và biến thể dạng tham số đầy đủ cùng mã băm.
    const replayed = await engine.replay('ludo', rec.params, JSON.stringify(rec));
    expect(replayed.ok).toBe(true);
    const parsed = parseRecord(JSON.stringify(rec));
    expect(parsed.seats).toEqual(rec.seat_kinds);
    expect(await engine.specHash('ludo', parsed.params)).toBe(rec.spec_hash);

    const turns = buildTurns('ludo', states);
    expect(turns.length).toBeGreaterThan(4);
    expect(turns[turns.length - 1]!.end).toBe(states.length - 1);
    // Tăng dần cho kết quả giống tính lại từ đầu.
    const half = buildTurns('ludo', states.slice(0, 200));
    expect(buildTurns('ludo', states, half)).toEqual(turns);
    expect(turnSentence('ludo', turns[0]!, ['human', 'medium', 'medium', 'medium'])).toMatch(/^Bạn \(đỏ\) gieo được \d/);

    const body = apiPayload(rec, ['human', 'easy', 'random', 'hard'], 'u1');
    expect(body.seed).toBe('3');
    expect(body.seats).toEqual([
      { userId: 'u1', botLevel: null },
      { userId: null, botLevel: 1 },
      { userId: null, botLevel: 0 },
      { userId: null, botLevel: 3 },
    ]);
  });

  it('mô tả nước có đá quân', async () => {
    // Tìm một nước đá quân trong ván ngẫu nhiên 2 người.
    const states = await playOut(await engine.newGame('ludo', { preset: 'dan-gian' }, 5, 2), ['random', 'random']);
    let found = '';
    for (let i = 1; i < states.length && !found; i++) {
      const a = snapshotOf(states[i - 1]!);
      const b = snapshotOf(states[i]!);
      if (capturedBetween(a, b).length) found = describeLudoMove(a, states[i]!.moves[i - 1]!, b);
    }
    expect(found).toMatch(/đá ngựa (đỏ|xanh dương) số \d về chuồng/);
  });
});

describe('hình học bàn cá ngựa', () => {
  it('52 ô vòng chung không trùng, kề nhau', () => {
    const keys = new Set(RING_RC.map(([r, c]) => `${r},${c}`));
    expect(keys.size).toBe(52);
    for (let i = 0; i < 52; i++) {
      const [r1, c1] = RING_RC[i]!;
      const [r2, c2] = RING_RC[(i + 1) % 52]!;
      expect(Math.abs(r1 - r2) + Math.abs(c1 - c2)).toBeLessThanOrEqual(2);
    }
  });
  it('đường của từng ghế: ra quân ở ô 13s, rẽ vào cột về đích riêng, đích ở tâm', () => {
    for (let s = 0; s < 4; s++) {
      expect(trackCell(s, 0)).toBe(13 * s);
      expect(trackCell(s, 56)).toBe(57 + 6 * s);
      const [r, c] = cellRC(trackCell(s, 56)!);
      expect(Math.max(Math.abs(r - 7), Math.abs(c - 7))).toBe(1);
      const [r50, c50] = cellRC(trackCell(s, 50)!);
      const [r51, c51] = cellRC(trackCell(s, 51)!);
      expect(Math.abs(r50 - r51) + Math.abs(c50 - c51)).toBe(1);
    }
  });
});

describe('giới hạn mức bot', () => {
  it('tắt Khó cho caro 15×15 và cá ngựa 4 người, giữ Vừa', () => {
    expect(levelAllowed('hard', 'mnk', { preset: 'tictactoe' }, 2)).toBe(true);
    expect(levelAllowed('hard', 'mnk', { preset: 'gomoku-freestyle' }, 2)).toBe(false);
    expect(levelAllowed('medium', 'mnk', { preset: 'gomoku-freestyle' }, 2)).toBe(true);
    expect(clampLevel('hard', 'ludo', { preset: 'dan-gian' }, 4)).toBe('medium');
    expect(levelAllowed('hard', 'ludo', { preset: 'dan-gian' }, 2)).toBe(true);
  });
});
