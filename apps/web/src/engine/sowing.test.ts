/**
 * Kalah, Ô ăn quan và Nối điểm tạo ô trên web: ánh xạ hố/ô/cạnh ↔ nước đi, đọc State (mảng `vars.arrays`), câu mô tả
 * nước và thiết lập ván. Engine WASM chạy thật trong Node; nước hợp lệ luôn lấy từ engine.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import { boxEdges, describeDotsMove, dotsTargets, dotsView, edgeAt, edgeCount, hEdge, newBoxes, vEdge } from './dots';
import type { GameState, Move } from './EngineClient';
import { describeKalahMove, kalahTargets, kalahView, oppositeIndex, ownerOf, pitIndex, sownOrder, storeIndex } from './kalah';
import { cellIndex, cellOwner, describeOAnQuanMove, oAnQuanTargets, oAnQuanView, screenSide, sowOutcome, sownCells } from './oAnQuan';
import { levelAllowed } from './bots';
import { BOARD_GAME_IDS, GAME_IDS, hasBots, isBoardGame } from './specs';
import { buildTurns } from './turns';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';
import { specStrings } from './specs';
import { applyPlayQuery, DEFAULT_SETTINGS, parseSettings, playersOf, seatsOf, setupParams, variantLabel, withSeats } from '../components/play/settings';
import { ONLINE_GAMES } from '../lib/matches';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});

const STD = { preset: 'chuan' };

/** Đi ngẫu nhiên (bot random của engine, tất định theo seed) tới khi `stop` đúng hoặc hết ván. */
async function playUntil(gameId: string, seed: number, stop: (before: GameState, move: Move, after: GameState) => boolean, limit = 2000) {
  let s = await engine.newGame(gameId, STD, seed, 2);
  for (let i = 0; i < limit && !(await engine.isTerminal(s)); i++) {
    const mv = await engine.botMove(s, 'random');
    const next = await engine.apply(s, mv);
    if (stop(s, mv, next)) return { before: s, move: mv, after: next };
    s = next;
  }
  return null;
}

describe('danh mục game bàn cờ', () => {
  it('có trong GAME_IDS, bật bot, không chơi trực tuyến', () => {
    expect(BOARD_GAME_IDS).toEqual(['kalah', 'o-an-quan', 'dots-and-boxes', 'nine-mens-morris', 'reversi', 'draughts', 'co-ganh', 'oware', 'breakthrough', 'fox-and-hounds', 'alquerque', 'fanorona', 'fox-and-geese', 'bagh-chal', 'tafl', 'chess', 'xiangqi', 'shatranj', 'makruk', 'nim', 'congkak', 'snakes-and-ladders', 'royal-game-of-ur', 'game-of-the-goose']);
    for (const g of BOARD_GAME_IDS) {
      expect(GAME_IDS).toContain(g);
      expect(isBoardGame(g)).toBe(true);
      expect(hasBots(g), g).toBe(true);
      expect(ONLINE_GAMES).not.toContain(g);
    }
    expect(isBoardGame('harvest')).toBe(false);
  });
});

describe('Kalah', () => {
  it('chỉ số hố, kho và hố đối diện', () => {
    expect(pitIndex(0, 0, 6)).toBe(0);
    expect(pitIndex(1, 0, 6)).toBe(7);
    expect(storeIndex(0, 6)).toBe(6);
    expect(storeIndex(1, 6)).toBe(13);
    expect(ownerOf(9, 6)).toEqual({ seat: 1, pit: 2 });
    expect(ownerOf(13, 6)).toEqual({ seat: 1, pit: -1 });
    expect(oppositeIndex(0, 6)).toBe(12);
    expect(oppositeIndex(5, 6)).toBe(7);
  });

  it('đọc State và ánh xạ hố → nước đi của engine theo phía người đi', async () => {
    const s0 = await engine.newGame('kalah', STD, 1, 2);
    const v = kalahView(snapshotOf(s0));
    expect(v.pits).toBe(6);
    expect(v.board).toEqual([4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0]);
    expect(v.stores).toEqual([0, 0]);
    const t0 = kalahTargets(await engine.legalMoves(s0), 0, v.pits);
    expect([...t0.keys()]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(t0.get(3)).toEqual({ action: 'sow', args: { pit: 3 } });

    // Hố 3 (chỉ số 2) có 4 hạt: rơi vào 3, 4, 5 và kho → đi thêm lượt.
    const s1 = await engine.apply(s0, t0.get(2)!);
    expect(snapshotOf(s1).current_player).toBe(0);
    expect(describeKalahMove(snapshotOf(s0), t0.get(2)!, snapshotOf(s1))).toBe('rải hố 3 (4 hạt), hạt cuối vào kho nên đi thêm lượt');
    expect(describeKalahMove(snapshotOf(s0), t0.get(2)!, snapshotOf(s1), 'en')).toBe('sowed pit 3 (4 seeds), last seed in the store, so another turn');

    // Sau một nước không vào kho, tới lượt ghế 1: hố bấm được là 7..12.
    const legal = kalahTargets(await engine.legalMoves(s1), 0, 6);
    const s2 = await engine.apply(s1, legal.get(0)!);
    expect(snapshotOf(s2).current_player).toBe(1);
    const t1 = kalahTargets(await engine.legalMoves(s2), 1, 6);
    expect([...t1.keys()].every((i) => i >= 7 && i <= 12)).toBe(true);
    expect(t1.get(7)).toEqual({ action: 'sow', args: { pit: 0 } });
  });

  it('nhận ra nước ăn hố đối diện (hố hạt cuối và hố đối diện đều về 0)', async () => {
    let found = null;
    for (let seed = 1; seed < 40 && !found; seed++) {
      found = await playUntil('kalah', seed, (b, m, a) => !snapshotOf(a).terminal && describeKalahMove(snapshotOf(b), m, snapshotOf(a)).includes('ăn hạt'));
    }
    expect(found).not.toBeNull();
    const { before, move, after } = found!;
    const a = kalahView(snapshotOf(after));
    const seat = snapshotOf(before).current_player!;
    expect(ownerOf(a.last, 6).seat).toBe(seat);
    expect(a.board[a.last]).toBe(0);
    expect(a.board[oppositeIndex(a.last, 6)]).toBe(0);
    expect(describeKalahMove(snapshotOf(before), move, snapshotOf(after), 'en')).toMatch(/captured the opposite pit \(store \+\d+\)/);
  });

  it('thứ tự rải cho hoạt ảnh tính theo chiều tăng chỉ số từ hố xuất phát', () => {
    const before = [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0];
    const after = [4, 4, 4, 4, 4, 0, 1, 5, 5, 5, 4, 4, 4, 0];
    expect([...sownOrder(before, after, 5)]).toEqual([
      [6, 1],
      [7, 2],
      [8, 3],
      [9, 4],
    ]);
    expect(sownOrder(before, after, -1).size).toBe(0);
  });
});

describe('Ô ăn quan', () => {
  it('chỉ số ô dân, ô quan và hướng trên màn hình', () => {
    expect(cellIndex(0, 0)).toBe(1);
    expect(cellIndex(0, 4)).toBe(5);
    expect(cellIndex(1, 0)).toBe(7);
    expect(cellIndex(1, 4)).toBe(11);
    expect(cellOwner(0)).toBeNull();
    expect(cellOwner(6)).toBeNull();
    expect(cellOwner(9)).toEqual({ seat: 1, k: 2 });
    // Ghế 0 ở hàng dưới (ô 1→5 trái sang phải); ghế 1 ở hàng trên (ô 7→11 phải sang trái).
    expect(screenSide(0, 1)).toBe('right');
    expect(screenSide(0, -1)).toBe('left');
    expect(screenSide(1, 1)).toBe('left');
    expect(screenSide(1, -1)).toBe('right');
  });

  it('đọc State và gom nước hợp lệ theo ô, mỗi ô hai hướng', async () => {
    const s0 = await engine.newGame('o-an-quan', STD, 1, 2);
    const v = oAnQuanView(snapshotOf(s0));
    expect(v.cells).toEqual([0, 5, 5, 5, 5, 5, 0, 5, 5, 5, 5, 5]);
    expect(v.quan).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]);
    expect(v.dan).toEqual([0, 0]);
    expect(v.debt).toEqual([0, 0]);
    const t = oAnQuanTargets(await engine.legalMoves(s0), 0);
    expect([...t.keys()]).toEqual([1, 2, 3, 4, 5]);
    expect(t.get(3)!.map((c) => [c.side, c.dir])).toEqual([
      ['left', -1],
      ['right', 1],
    ]);
    expect(t.get(5)!.find((c) => c.side === 'right')!.move).toEqual({ action: 'sow', args: { cell: 4, dir: 1 } });

    const right = t.get(5)!.find((c) => c.side === 'right')!.move;
    const s1 = await engine.apply(s0, right);
    expect(describeOAnQuanMove(snapshotOf(s0), right, snapshotOf(s1))).toMatch(/^bốc ô 5 rải sang phải/);
    const t1 = oAnQuanTargets(await engine.legalMoves(s1), 1);
    expect([...t1.keys()].every((i) => i >= 7 && i <= 11)).toBe(true);
    const cell7 = t1.get(7)!;
    expect(cell7.find((c) => c.side === 'left')!.dir).toBe(1);
  });

  it('kết quả mỗi nước suy từ State: bảo toàn quân, ăn được và rải lại khớp số liệu engine', async () => {
    let captures = 0;
    let refills = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let s = await engine.newGame('o-an-quan', STD, seed, 2);
      while (!(await engine.isTerminal(s))) {
        const mv = await engine.botMove(s, 'random');
        const next = await engine.apply(s, mv);
        const a = snapshotOf(next);
        if (!a.terminal) {
          const v = oAnQuanView(a);
          // Dân trên bàn + dân đã ăn luôn đủ 50; quan trên bàn + quan đã ăn luôn đủ 2.
          expect(v.cells.reduce((x, y) => x + y, 0) + v.dan[0] + v.dan[1]).toBe(50);
          expect(v.quan[0]! + v.quan[6]! + v.quanWon[0] + v.quanWon[1]).toBe(2);
          const o = sowOutcome(snapshotOf(s), a);
          expect(o.dan).toBeGreaterThanOrEqual(0);
          expect(o.refill).toBeGreaterThanOrEqual(o.borrow);
          if (o.dan + o.quan > 0) {
            captures++;
            expect(describeOAnQuanMove(snapshotOf(s), mv, a)).toMatch(/, ăn \d+ (dân|quan)/);
          }
          if (o.refill > 0) {
            refills++;
            // Người được rải lại có đúng `refill` dân trên 5 ô của mình.
            const seat = a.current_player!;
            const row = v.cells.slice(1 + 6 * seat, 6 + 6 * seat);
            expect(row.reduce((x, y) => x + y, 0)).toBeGreaterThanOrEqual(o.refill);
            expect(describeOAnQuanMove(snapshotOf(s), mv, a)).toContain(`rải lại ${o.refill} dân`);
          }
        }
        s = next;
      }
      const end = oAnQuanView(snapshotOf(s));
      expect(end.score[0] + end.score[1]).toBeLessThanOrEqual(70);
    }
    expect(captures).toBeGreaterThan(0);
    expect(refills).toBeGreaterThan(0);
  });

  it('ô vừa nhận dân và khoảng cách theo hướng rải', () => {
    const before = [0, 5, 5, 5, 5, 5, 0, 5, 5, 5, 5, 5];
    const after = [0, 5, 5, 5, 0, 5, 0, 5, 5, 5, 5, 5].map((x, i) => (i <= 3 && i >= 0 ? x + 1 : x));
    after[11]! += 1;
    // Từ ô 4 rải theo hướng −1: 3, 2, 1, 0, 11.
    expect(sownCells(before, after, 4, -1)).toEqual(
      new Map([
        [0, 4],
        [1, 3],
        [2, 2],
        [3, 1],
        [11, 5],
      ]),
    );
  });
});

describe('Nối điểm tạo ô', () => {
  it('chỉ số cạnh khớp ADR 0008', () => {
    expect(edgeCount(3, 3)).toBe(24);
    expect(hEdge(3, 2, 3)).toBe(11);
    expect(vEdge(0, 0, 3, 3)).toBe(12);
    expect(vEdge(2, 3, 3, 3)).toBe(23);
    expect(edgeAt(4, 3, 3)).toEqual({ index: 4, orient: 'h', r: 1, c: 1 });
    expect(edgeAt(17, 3, 3)).toEqual({ index: 17, orient: 'v', r: 1, c: 1 });
    expect(boxEdges(0, 3, 3)).toEqual([0, 3, 12, 13]);
    expect(boxEdges(8, 3, 3)).toEqual([8, 11, 22, 23]);
    // Bàn không vuông: 2 hàng × 4 cột ô.
    expect(edgeCount(2, 4)).toBe(22);
    expect(boxEdges(5, 2, 4)).toEqual([5, 9, 18, 19]);
  });

  it('khép ô thì giành ô và đi tiếp; lịch sử gom thành một lượt', async () => {
    const draw = (edge: number): Move => ({ action: 'draw', args: { edge } });
    let s = await engine.newGame('dots-and-boxes', STD, 3, 2);
    expect(dotsTargets(await engine.legalMoves(s)).size).toBe(24);
    const states = [s];
    for (const e of [0, 3, 12]) {
      s = await engine.apply(s, draw(e));
      states.push(s);
    }
    expect(snapshotOf(s).current_player).toBe(1);
    const before = s;
    s = await engine.apply(s, draw(13));
    states.push(s);
    const a = snapshotOf(s);
    expect(a.current_player).toBe(1); // khép ô 0 nên ghế 1 đi tiếp
    const v = dotsView(a, 3, 3);
    expect(v.boxes[0]).toBe(2);
    expect(v.edges[13]).toBe(2);
    expect(v.score).toEqual([0, 1]);
    expect(newBoxes(dotsView(snapshotOf(before), 3, 3).boxes, v.boxes)).toEqual([0]);
    expect(dotsTargets(await engine.legalMoves(s)).has(13)).toBe(false);
    expect(describeDotsMove(snapshotOf(before), draw(13), a, 3, 3)).toBe('nối cạnh dọc ở cột điểm 2, giữa hàng 1 và 2, khép 1 ô');
    expect(describeDotsMove(snapshotOf(before), draw(13), a, 3, 3, 'en')).toBe('drew the vertical line on dot column 2, between rows 1 and 2, closed 1 box');

    s = await engine.apply(s, draw(23));
    states.push(s);
    const turns = buildTurns('dots-and-boxes', states);
    expect(turns.map((t) => t.seat)).toEqual([0, 1, 0, 1]);
    expect(turns[3]!.text).toBe('nối cạnh dọc ở cột điểm 2, giữa hàng 1 và 2, khép 1 ô, nối cạnh dọc ở cột điểm 4, giữa hàng 3 và 4');
  });
});

describe('thiết lập ván', () => {
  it('ghế bot theo thiết lập đã lưu và theo link; mức quá chậm bị hạ', () => {
    for (const g of BOARD_GAME_IDS.filter(hasBots)) {
      const s = withSeats({ ...DEFAULT_SETTINGS, gameId: g }, ['human', 'hard']);
      // Game cho hơn hai người giữ nguyên các ghế chưa dùng tới.
      expect(s.boardSeats[g].slice(0, 2)).toEqual(['human', 'hard']);
      const hard = levelAllowed('hard', g, setupParams(s), 2) ? 'hard' : 'medium';
      expect(seatsOf(s)).toEqual(['human', hard]);
      expect(seatsOf({ ...DEFAULT_SETTINGS, gameId: g })).toEqual(['human', 'medium']);
      expect(playersOf(s)).toBe(2);
      const q = applyPlayQuery(DEFAULT_SETTINGS, `?game=${g}&vs=bot&level=hard&side=second`);
      expect(q.gameId).toBe(g);
      expect(seatsOf(q)).toEqual([hard, 'human']);
      expect(seatsOf(applyPlayQuery(s, `?game=${g}&vs=pvp`))).toEqual(['human', 'human']);
    }
  });

  it('preset theo game: tham số gửi engine, nhãn và đọc lại thiết lập hỏng', () => {
    const s = { ...DEFAULT_SETTINGS, gameId: 'o-an-quan' as const, boardPresets: { ...DEFAULT_SETTINGS.boardPresets, 'o-an-quan': 'khong-quan-non' } };
    expect(setupParams(s)).toEqual({ preset: 'khong-quan-non' });
    expect(variantLabel('o-an-quan', { preset: 'khong-quan-non' }, 2)).toBe('Bỏ luật quan non · 2 người');
    expect(variantLabel('dots-and-boxes', { preset: '5x5' }, 2, 'en')).toBe('5×5 boxes · 2 players');
    expect(variantLabel('kalah', {}, 2)).toBe('Luật chuẩn (4 hạt) · 2 người');
    const round = parseSettings(JSON.stringify(s));
    expect(round.boardPresets['o-an-quan']).toBe('khong-quan-non');
    const bad = parseSettings(JSON.stringify({ ...s, boardPresets: { kalah: 'khong-co', 'o-an-quan': 7 }, boardSeats: { kalah: ['x'] } }));
    expect(bad.boardPresets).toEqual(DEFAULT_SETTINGS.boardPresets);
    expect(bad.boardSeats).toEqual(DEFAULT_SETTINGS.boardSeats);
    // Thiết lập cũ (trước khi có ba game) vẫn đọc được.
    expect(parseSettings(JSON.stringify({ gameId: 'ludo' })).boardPresets).toEqual(DEFAULT_SETTINGS.boardPresets);
  });

  it('mọi preset chạy được trên engine', async () => {
    for (const g of BOARD_GAME_IDS) {
      for (const preset of Object.keys((await import('./specs')).SPECS[g].presets)) {
        const s = await engine.newGame(g, { preset }, 1, 2);
        expect((await engine.legalMoves(s)).length).toBeGreaterThan(0);
      }
    }
  });
});
