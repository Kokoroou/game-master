/**
 * Cờ Mill, Cờ lật, Cờ đam trên web: ánh xạ ô ↔ nước đi, đọc State, câu mô tả nước và thiết lập ván. Engine WASM chạy
 * thật trong Node; nước hợp lệ luôn lấy từ engine.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import { describeDraughtsMove, draughtsPath, draughtsStep, draughtsTargets, draughtsView, isDarkSquare } from './draughts';
import type { GameState, Move } from './EngineClient';
import { describeMorrisMove, MORRIS_LINES, MORRIS_LINKS, MORRIS_RC, morrisStep, morrisTargets, morrisView, newMills, pointText } from './morris';
import { describeReversiMove, flippedCells, gridDistance, reversiTargets, reversiView } from './reversi';
import { sideOf } from './sides';
import { effectiveParams, specStrings } from './specs';
import { buildTurns, whoName } from './turns';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, stateJsonOf, WasmEngine } from './WasmEngine';
import { DEFAULT_SETTINGS, setupParams, variantLabel } from '../components/play/settings';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});

const cell = (action: string, c: number): Move => ({ action, args: { cell: c } });
const dir = (action: string, from: number, d: number): Move => ({ action, args: { from, dir: d } });

/** Đi lần lượt các nước, trả mọi trạng thái (kể cả đầu ván). */
async function playAll(gameId: string, params: Record<string, string>, moves: readonly Move[]): Promise<GameState[]> {
  const states = [await engine.newGame(gameId, params, 1, 2)];
  for (const m of moves) states.push(await engine.apply(states[states.length - 1]!, m));
  return states;
}

/** Đi ngẫu nhiên (tất định theo seed), gọi `each` ở mọi nước, tới hết ván. */
async function randomGame(gameId: string, params: Record<string, string>, seed: number, each: (before: GameState, move: Move, after: GameState) => Promise<void> | void) {
  let s = await engine.newGame(gameId, params, seed, 2);
  while (!snapshotOf(s).terminal) {
    const mv = await engine.botMove(s, 'random');
    const next = await engine.apply(s, mv);
    await each(s, mv, next);
    s = next;
  }
  return s;
}

describe('màu quân', () => {
  it('Cờ Mill: Trắng ghế 0; Cờ lật, Cờ đam: Đen ghế 0; game khác giữ màu ghế', () => {
    expect([0, 1].map((s) => sideOf('nine-mens-morris', s))).toEqual(['white', 'black']);
    expect([0, 1].map((s) => sideOf('reversi', s))).toEqual(['black', 'white']);
    expect(sideOf('kalah', 0)).toBeNull();
    expect(whoName('draughts', 0, ['human', 'human'])).toBe('người chơi đen');
    expect(whoName('nine-mens-morris', 0, ['human', 'human'], 'en')).toBe('white player');
    expect(whoName('kalah', 0, ['human', 'human'])).toBe('người chơi đỏ');
  });
});

describe('Cờ Mill', () => {
  it('toạ độ khớp đồ thị của spec: 32 đoạn, 16 đường ba điểm, mọi đoạn nằm ngang hoặc dọc', () => {
    expect(MORRIS_RC).toHaveLength(24);
    expect(new Set(MORRIS_RC.map((p) => p.join())).size).toBe(24);
    expect(MORRIS_LINKS).toHaveLength(32);
    for (const [a, b] of MORRIS_LINKS) {
      const [p, q] = [MORRIS_RC[a!]!, MORRIS_RC[b!]!];
      expect(p[0] === q[0] || p[1] === q[1]).toBe(true);
      // Đi bằng mũi tên từ điểm này tới ngay điểm kề.
      expect(morrisStep(a!, Math.sign(q[0] - p[0]), Math.sign(q[1] - p[1]))).toBe(b);
    }
    expect(MORRIS_LINES).toHaveLength(16);
    expect(MORRIS_LINES.every((l) => l.length === 3)).toBe(true);
    expect(MORRIS_LINES).toContainEqual([16, 19, 22]);
    expect(morrisStep(0, 0, -1)).toBeNull();
  });

  it('tên điểm không trùng nhau', () => {
    expect(pointText(0)).toBe('góc trên trái vòng ngoài');
    expect(pointText(12)).toBe('giữa cạnh phải vòng trong');
    expect(pointText(19, 'en')).toBe('middle bottom midpoint');
    for (const l of ['vi', 'en'] as const) expect(new Set(MORRIS_RC.map((_, i) => pointText(i, l))).size).toBe(24);
  });

  it('đặt quân, xếp cối, bắt quân', async () => {
    const states = await playAll('nine-mens-morris', { preset: 'chuan' }, [cell('place', 0), cell('place', 9), cell('place', 1), cell('place', 10), cell('place', 2)]);
    expect(morrisView(snapshotOf(states[0]!))).toMatchObject({ hand: [9, 9], onBoard: [0, 0], removing: false });
    expect(morrisTargets(await engine.legalMoves(states[0]!)).place.size).toBe(24);
    const s5 = states[5]!;
    const v = morrisView(snapshotOf(s5));
    expect(v).toMatchObject({ hand: [6, 7], onBoard: [3, 2], removing: true });
    expect(newMills(snapshotOf(s5))).toEqual([[0, 1, 2]]);
    expect(newMills(snapshotOf(states[4]!))).toEqual([]);
    expect(describeMorrisMove(cell('place', 2), snapshotOf(s5))).toBe('đặt quân ở góc trên phải vòng ngoài, xếp được cối');
    const t = morrisTargets(await engine.legalMoves(s5));
    expect([...t.remove.keys()]).toEqual([9, 10]);
    expect(t.place.size + t.move.size).toBe(0);
    states.push(await engine.apply(s5, t.remove.get(9)!));
    expect(snapshotOf(states[6]!).current_player).toBe(1);
    // Đặt và bắt nằm trong cùng một lượt của Trắng.
    expect(buildTurns('nine-mens-morris', states).at(-1)).toMatchObject({ seat: 0, text: 'đặt quân ở góc trên phải vòng ngoài, xếp được cối, bắt quân ở giữa cạnh trái vòng ngoài' });
  });

  it('pha đi: nước đi gom theo quân, ô đích trống; State giữ history khi khôi phục', async () => {
    let moved = 0;
    const end = await randomGame('nine-mens-morris', { preset: 'chuan' }, 3, async (before, _m, after) => {
      const snap = snapshotOf(before);
      const t = morrisTargets(await engine.legalMoves(before));
      const { owners } = morrisView(snap);
      for (const [from, to] of t.move) {
        moved++;
        expect(owners[from]).toBe(snap.current_player);
        for (const c of to.keys()) expect(owners[c]).toBe(-1);
      }
      for (const c of t.remove.keys()) expect(owners[c]).toBe(1 - snap.current_player!);
      // Có cối (pha `remove`) khi và chỉ khi tìm thấy đường ba quân qua điểm vừa đi.
      expect(newMills(snapshotOf(after)).length > 0).toBe(snapshotOf(after).phase === 'remove');
    });
    expect(moved).toBeGreaterThan(0);
    const history = snapshotOf(end).history!;
    expect(history.length).toBeGreaterThan(0);
    expect((JSON.parse(stateJsonOf(end)) as { history: string[] }).history).toEqual(history);
  });
});

describe('Cờ lật', () => {
  it('đọc bàn, ô đặt được và quân bị lật', async () => {
    const s0 = await engine.newGame('reversi', { preset: 'chuan' }, 1, 2);
    const v = reversiView(snapshotOf(s0));
    expect(v).toMatchObject({ size: 8, count: [2, 2] });
    expect([v.owners[27], v.owners[36], v.owners[28], v.owners[35]].sort()).toEqual([0, 0, 1, 1]);
    const t = reversiTargets(await engine.legalMoves(s0));
    expect([...t.place.keys()]).toEqual([20, 29, 34, 43]);
    expect(t.pass).toBeNull();
    const s1 = await engine.apply(s0, t.place.get(20)!);
    expect(flippedCells(snapshotOf(s0), snapshotOf(s1))).toEqual([28]);
    expect(describeReversiMove(snapshotOf(s0), t.place.get(20)!, snapshotOf(s1))).toBe('đặt quân ở hàng 3, cột 5, lật 1 quân');
  });

  it('mỗi nước lật đúng số quân, và engine buộc bỏ lượt khi không đặt được', async () => {
    let passes = 0;
    for (let seed = 1; seed <= 12; seed++) {
      await randomGame('reversi', { preset: '6x6' }, seed, async (before, move, after) => {
        const [b, a] = [snapshotOf(before), snapshotOf(after)];
        const t = reversiTargets(await engine.legalMoves(before));
        const flips = flippedCells(b, a);
        if (move.action === 'pass') {
          passes++;
          expect(t.place.size).toBe(0);
          expect(t.pass).toEqual({ action: 'pass', args: {} });
          expect(flips).toEqual([]);
          expect(describeReversiMove(b, move, a)).toBe('không có ô nào đặt được nên bỏ lượt');
          return;
        }
        expect(t.pass).toBeNull();
        expect(flips.length).toBeGreaterThan(0);
        const seat = b.current_player!;
        expect(reversiView(a).count[seat]! - reversiView(b).count[seat]!).toBe(flips.length + 1);
        expect(describeReversiMove(b, move, a)).toContain(`lật ${flips.length} quân`);
      });
    }
    expect(passes).toBeGreaterThan(0);
  });

  it('khoảng cách để lật lan dần; cỡ bàn theo preset', async () => {
    expect(gridDistance(0, 27, 8)).toBe(3);
    expect(gridDistance(8, 10, 8)).toBe(2);
    for (const [preset, n] of [['6x6', 6], ['10x10', 10]] as const) {
      expect(reversiView(snapshotOf(await engine.newGame('reversi', { preset }, 1, 2))).size).toBe(n);
    }
  });
});

describe('Cờ đam', () => {
  it('mở đầu: ô tối, bốn quân đi được, đích tính từ hướng', async () => {
    const s0 = await engine.newGame('draughts', {}, 1, 2);
    const v = draughtsView(snapshotOf(s0));
    expect(v).toMatchObject({ men: [12, 12], kings: [0, 0], chain: null });
    v.cells.forEach((p, i) => p && expect(isDarkSquare(i)).toBe(true));
    const t = draughtsTargets(await engine.legalMoves(s0));
    expect([...t.moves.keys()]).toEqual([17, 19, 21, 23]);
    expect([...t.moves.get(17)!.keys()].sort()).toEqual([24, 26]);
    expect(t.mustCapture).toBe(false);
    expect(draughtsPath(dir('jump', 26, 2))).toEqual({ from: 26, to: 8, captured: 17 });
  });

  it('mũi tên đi hết 32 ô tối', () => {
    const seen = new Set([1]);
    const queue = [1];
    while (queue.length) {
      const c = queue.shift()!;
      for (const [r, d] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = draughtsStep(c, r, d);
        if (n === null) continue;
        expect(isDarkSquare(n)).toBe(true);
        if (!seen.has(n)) queue.push(n);
        seen.add(n);
      }
    }
    expect(seen.size).toBe(32);
  });

  it('bắt buộc ăn, ăn và mô tả nước', async () => {
    const states = await playAll('draughts', {}, [dir('step', 17, 0), dir('step', 40, 3)]);
    // Quân trắng vừa tới ô 33, kề quân đen ở ô 26 và ô 40 phía sau trống: Đen phải ăn.
    const t = draughtsTargets(await engine.legalMoves(states[2]!));
    expect(t.mustCapture).toBe(true);
    expect([...t.moves]).toEqual([[26, new Map([[40, dir('jump', 26, 1)]])]]);
    states.push(await engine.apply(states[2]!, dir('jump', 26, 1)));
    expect(draughtsView(snapshotOf(states[3]!)).men).toEqual([12, 11]);
    expect(describeDraughtsMove(snapshotOf(states[2]!), dir('jump', 26, 1), snapshotOf(states[3]!))).toBe('nhảy từ hàng 4, cột 3 tới hàng 6, cột 1, ăn 1 quân');
    expect(describeDraughtsMove(snapshotOf(states[0]!), dir('step', 17, 0), snapshotOf(states[1]!))).toBe('đi từ hàng 3, cột 2 tới hàng 4, cột 3');
  });

  it('ván ngẫu nhiên: nước engine khớp ô đích vẽ ra; có ăn tiếp và phong vua', async () => {
    let chains = 0;
    let crowned = 0;
    for (let seed = 1; seed <= 12; seed++) {
      await randomGame('draughts', {}, seed, async (before, move, after) => {
        const [b, a] = [draughtsView(snapshotOf(before)), draughtsView(snapshotOf(after))];
        const seat = snapshotOf(before).current_player!;
        const { from, to, captured } = draughtsPath(move);
        const t = draughtsTargets(await engine.legalMoves(before));
        expect(t.moves.get(from)!.get(to)).toEqual(move);
        expect(a.cells[from]).toBeNull();
        expect(a.cells[to]!.owner).toBe(seat);
        expect(t.mustCapture).toBe(captured !== null);
        if (captured !== null) {
          expect(b.cells[captured]!.owner).toBe(1 - seat);
          expect(a.cells[captured]).toBeNull();
        }
        if (b.chain !== null) {
          chains++;
          expect([...t.moves.keys()]).toEqual([b.chain]);
        }
        const text = describeDraughtsMove(snapshotOf(before), move, snapshotOf(after));
        const up = !b.cells[from]!.king && a.cells[to]!.king;
        if (up) crowned++;
        expect(text.includes('được phong vua')).toBe(up);
      });
    }
    expect(chains).toBeGreaterThan(0);
    expect(crowned).toBeGreaterThan(0);
  });
});

describe('thiết lập ván', () => {
  it('Cờ đam không có preset: gửi engine tham số rỗng, nhãn chỉ có số người', () => {
    expect(setupParams({ ...DEFAULT_SETTINGS, gameId: 'draughts' })).toEqual({});
    expect(variantLabel('draughts', {}, 2)).toBe('2 người');
    expect(effectiveParams('draughts', {})).toEqual({ quiet_limit: 80 });
    expect(setupParams({ ...DEFAULT_SETTINGS, gameId: 'reversi' })).toEqual({ preset: 'chuan' });
    expect(variantLabel('nine-mens-morris', { preset: 'khong-bay' }, 2)).toBe('Không có luật bay · 2 người');
  });
});
