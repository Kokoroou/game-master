/**
 * Cờ gánh, Oware, Đột phá, Cáo và chó săn trên web: ánh xạ ô ↔ nước đi, đọc State và câu mô tả. Engine WASM chạy thật
 * trong Node; nước hợp lệ luôn lấy từ engine.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import coGanhRef from '../../../../games/co-ganh/co-ganh.ref.json';
import type { GameState, Move } from './EngineClient';
import { kalahTargets } from './kalah';
import { describeOwareMove, mustFeed, owareCaptured, owareView, OWARE_PITS } from './oware';
import { sideOf } from './sides';
import { effectiveParams, specStrings } from './specs';
import { describeStepMove, GANH_LINKS, ganhFlips, isStepCell, STEP_GAME_IDS, STEP_SIZE, stepNext, stepPath, stepTargets, stepView } from './steps';
import { whoName } from './turns';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';
import { DEFAULT_SETTINGS, setupParams, variantLabel } from '../components/play/settings';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});

/** Đi ngẫu nhiên (tất định theo seed), gọi `each` ở mọi nước, tới hết ván. */
async function randomGame(gameId: string, params: Record<string, string>, seed: number, each: (before: GameState, move: Move, after: GameState) => Promise<void> | void) {
  let s = await engine.newGame(gameId, params, seed, 2);
  while (!snapshotOf(s).terminal) {
    const mv = await engine.botMove(s, 'random');
    const next = await engine.apply(s, mv);
    await each(s, mv, next);
    s = next;
  }
}

const move = (from: number, dir: number): Move => ({ action: 'move', args: { from, dir } });

describe('bên chơi', () => {
  it('Cờ gánh, Đột phá: Đen ghế 0; cáo ghế 0, chó ghế 1; Oware giữ màu ghế', () => {
    expect([sideOf('co-ganh', 0), sideOf('breakthrough', 1)]).toEqual(['black', 'white']);
    expect(whoName('fox-and-hounds', 0, ['human', 'human'])).toBe('người chơi cáo');
    expect(whoName('fox-and-hounds', 1, ['human', 'human'])).toBe('người chơi chó săn');
    expect(whoName('fox-and-hounds', 1, ['human', 'human'], 'en')).toBe('hound player');
    expect(sideOf('oware', 0)).toBeNull();
  });
});

describe('game đi quân sang ô kề', () => {
  it('ván ngẫu nhiên: ô đích vẽ ra khớp engine ở mọi nước', async () => {
    for (const g of STEP_GAME_IDS) {
      for (let seed = 1; seed <= 6; seed++) {
        await randomGame(g, {}, seed, async (before, mv, after) => {
          const [b, a] = [snapshotOf(before), snapshotOf(after)];
          const { from, to } = stepPath(g, mv);
          const legal = await engine.legalMoves(before);
          const t = stepTargets(g, legal);
          expect([...t.values()].reduce((n, d) => n + d.size, 0)).toBe(legal.length);
          expect(t.get(from)!.get(to)).toEqual(mv);
          expect(isStepCell(g, to)).toBe(true);
          expect(b.board.cells[from]!.owner).toBe(b.current_player);
          expect(a.board.cells[from]).toBeNull();
          expect(a.board.cells[to]!.owner).toBe(b.current_player);
          const took = g === 'breakthrough' && b.board.cells[to] !== null;
          expect(describeStepMove(g, b, mv, a).includes('ăn 1 quân')).toBe(took);
          if (g !== 'co-ganh') expect(stepView(a).count.reduce((x, y) => x + y)).toBe(stepView(b).count.reduce((x, y) => x + y) - (took ? 1 : 0));
        });
      }
    }
  });

  it('mũi tên: Cáo và chó săn chỉ qua ô tối, bàn khác đi từng ô, không ra ngoài bàn', () => {
    expect(stepNext('co-ganh', 4, 0, 1)).toBeNull();
    expect(stepNext('co-ganh', 4, 1, 0)).toBe(9);
    expect(stepNext('breakthrough', 8, 1, 0)).toBe(16);
    for (let c = 0; c < 64; c++) {
      if (!isStepCell('fox-and-hounds', c)) continue;
      for (const [dr, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
        const next = stepNext('fox-and-hounds', c, dr, dc);
        if (next !== null) expect(isStepCell('fox-and-hounds', next)).toBe(true);
      }
    }
  });
});

describe('Cờ gánh', () => {
  it('đường kẻ khớp nước đi của engine: 40 đoạn ngang dọc và 16 đoạn chéo', async () => {
    expect(GANH_LINKS).toHaveLength(56);
    const links = new Set(GANH_LINKS.flatMap(([a, b]) => [`${a}-${b}`, `${b}-${a}`]));
    const used = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      await randomGame('co-ganh', {}, seed, async (before) => {
        for (const m of await engine.legalMoves(before)) {
          const { from, to } = stepPath('co-ganh', m);
          used.add(`${from}-${to}`);
        }
      });
    }
    expect([...used].filter((l) => !links.has(l))).toEqual([]);
    expect(used.size).toBe(112);
  });

  it('gánh và chẹt: tổng quân đổi màu bằng biến `flips`; quân bị gánh luôn thành cặp', async () => {
    let [carries, traps, forced] = [0, 0, 0];
    for (let seed = 1; seed <= 12; seed++) {
      await randomGame('co-ganh', {}, seed, async (before, mv, after) => {
        const [b, a] = [snapshotOf(before), snapshotOf(after)];
        const { carried, trapped } = ganhFlips(b, mv, a);
        expect(carried.length + trapped.length).toBe(a.vars.global['flips']);
        expect(carried.length % 2).toBe(0);
        carries += carried.length;
        traps += trapped.length;
        const { open } = stepView(b);
        if (open.length) {
          forced++;
          expect(b.phase).toBe('forced');
          for (const d of stepTargets('co-ganh', await engine.legalMoves(before)).values()) for (const to of d.keys()) expect(open).toContain(to);
        }
      });
    }
    expect(Math.min(carries, traps, forced)).toBeGreaterThan(0);
  });

  it('bộ tham chiếu: đi lại được và mô tả đủ mọi nước', async () => {
    for (const c of coGanhRef.cases) {
      let s = await engine.newGame('co-ganh', {}, 1, 2);
      for (const m of c.moves as unknown as Move[]) {
        const next = await engine.apply(s, m);
        expect(describeStepMove('co-ganh', snapshotOf(s), m, snapshotOf(next), 'en')).toMatch(/^moved from row/);
        s = next;
        if (snapshotOf(s).terminal) break;
      }
    }
  });
});

describe('Đột phá', () => {
  it('đi thẳng, đi chéo, ăn chéo', async () => {
    let s = await engine.newGame('breakthrough', {}, 1, 2);
    // Đen 9→17→25→33 (thẳng xuống), Trắng đi quân ở cột 8 (thẳng lên).
    for (const m of [move(9, 1), move(55, 4), move(17, 1), move(47, 4), move(25, 1), move(39, 4)]) s = await engine.apply(s, m);
    const t = stepTargets('breakthrough', await engine.legalMoves(s));
    expect(t.get(33)!.has(41)).toBe(true);
    s = await engine.apply(s, move(33, 1));
    s = await engine.apply(s, move(31, 4));
    const before = snapshotOf(s);
    const cap = stepTargets('breakthrough', await engine.legalMoves(s)).get(41)!;
    // Trước mặt là quân trắng ở 49: không đi thẳng được, chỉ ăn chéo 48 hoặc 50.
    expect([...cap.keys()].sort()).toEqual([48, 50]);
    const after = snapshotOf(await engine.apply(s, cap.get(50)!));
    expect(describeStepMove('breakthrough', before, cap.get(50)!, after)).toBe('đi từ hàng 6, cột 2 tới hàng 7, cột 3, ăn 1 quân');
    expect(stepView(after).count).toEqual([16, 15]);
  });
});

describe('Oware', () => {
  it('xếp theo khuôn Kalah: 6 hố, ô hạt ăn được, hố bấm được đúng nước engine', async () => {
    const s = await engine.newGame('oware', { preset: 'chuan' }, 1, 2);
    const v = owareView(snapshotOf(s));
    expect(v).toEqual({ pits: 6, board: [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0], stores: [0, 0], last: -1 });
    expect([...kalahTargets(await engine.legalMoves(s), 0, OWARE_PITS).keys()]).toEqual([0, 1, 2, 3, 4, 5]);
    const mv: Move = { action: 'sow', args: { pit: 2 } };
    const next = snapshotOf(await engine.apply(s, mv));
    expect(owareView(next).last).toBe(7);
    expect(describeOwareMove(snapshotOf(s), mv, next)).toBe('rải hố 3 (4 hạt)');
  });

  it('ván ngẫu nhiên: đủ 48 hạt, hố bị ăn đọc từ State cộng lại đúng số hạt ăn', async () => {
    let [captures, settled, fed] = [0, 0, 0];
    for (let seed = 1; seed <= 25; seed++) {
      await randomGame('oware', {}, seed, (before, mv, after) => {
        const [b, a] = [snapshotOf(before), snapshotOf(after)];
        const [vb, va] = [owareView(b), owareView(a)];
        const seat = b.current_player!;
        expect(va.board.reduce((x, y) => x + y)).toBe(48);
        const text = describeOwareMove(b, mv, a);
        const gain = a.vars.global['gain']!;
        expect(text.includes(', ăn ')).toBe(gain > 0);
        const end = text.includes('nhận hạt còn lại');
        if (end) settled++;
        if (mustFeed(b)) fed++;
        if (gain > 0 && !end) {
          captures++;
          const pits = owareCaptured(a, seat);
          // Ít hơn 12 hạt thì mỗi hố bị ăn vừa nhận đúng một hạt.
          const seeds = b.vars.arrays!['board']![seat * 6 + Number(mv.args['pit'])]!;
          if (seeds < 12) expect(pits.reduce((n, i) => n + vb.board[i]! + 1, 0)).toBe(gain);
        }
        if (gain === 0) expect(owareCaptured(a, seat)).toEqual([]);
      });
    }
    expect(Math.min(captures, settled)).toBeGreaterThan(0);
    expect(fed).toBeGreaterThan(0);
  });
});

describe('thiết lập ván', () => {
  it('preset và nhãn; Đột phá, Cáo và chó săn không có preset', () => {
    expect(setupParams({ ...DEFAULT_SETTINGS, gameId: 'breakthrough' })).toEqual({});
    expect(effectiveParams('breakthrough', {})).toEqual({});
    expect(variantLabel('fox-and-hounds', {}, 2)).toBe('2 người');
    expect(variantLabel('co-ganh', { preset: 'khong-mo' }, 2)).toBe('Không có luật mở · 2 người');
    expect(variantLabel('oware', { preset: 'an-sach' }, 2, 'en')).toBe('Full capture allowed · 2 players');
    expect(STEP_SIZE['co-ganh']).toBe(5);
  });
});
