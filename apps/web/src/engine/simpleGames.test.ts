/**
 * Nim, Congkak và ba game đua xúc xắc trên web: hình học bàn, đọc State, câu tả nước, ký hiệu gọn và thiết lập số người.
 * Engine WASM chạy thật trong Node.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import { applyPlayQuery, boardPlayerOptions, DEFAULT_SETTINGS, parseSettings, playersOf, seatsOf } from '../components/play/settings';
import type { GameState, Move } from './EngineClient';
import { describeCongkakMove, kalahView, pitIndex } from './kalah';
import { describeNimMove, nimHeaps, nimKey, nimStart, nimTargets } from './nim';
import { compactRace, describeRaceMove, GOOSE_RC, gooseTag, LADDERS, movedPiece, progressOf, RACE_GAME_IDS, rollOf, rollTotal, SNAKES, snakesRC, urRC, urTargets, type RaceGameId } from './race';
import { effectiveParams, specStrings } from './specs';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  wasm.initSync({ module: fs.readFileSync(new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url)) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});

/** Cả ván đi ngẫu nhiên, tất định theo seed. */
async function randomGame(game: string, players: number, seed: number): Promise<{ states: GameState[]; moves: Move[] }> {
  const states = [await engine.newGame(game, { preset: 'chuan' }, seed, players)];
  const moves: Move[] = [];
  for (;;) {
    const s = states[states.length - 1]!;
    if (await engine.isTerminal(s)) return { states, moves };
    const m = (await engine.isChanceNode(s)) ? (await engine.sampleChance(s))! : await engine.botMove(s, 'random');
    moves.push(m);
    states.push(await engine.apply(s, m));
  }
}

describe('Nim', () => {
  it('mỗi viên ứng với một nước, câu tả ghi số còn lại', async () => {
    const s = await engine.newGame('nim', { preset: 'chuan' }, 1, 2);
    expect(nimStart(effectiveParams('nim', { preset: 'chuan' }))).toEqual([3, 5, 7, 0, 0]);
    const targets = nimTargets(await engine.legalMoves(s));
    expect(targets.size).toBe(15);
    const next = await engine.apply(s, targets.get(nimKey(2, 5))!);
    expect(nimHeaps(snapshotOf(next))).toEqual([3, 5, 2, 0, 0]);
    expect(describeNimMove(targets.get(nimKey(2, 5))!, snapshotOf(next))).toBe('lấy 5 viên ở đống 3, còn 2 viên');
    const empty = await engine.apply(s, targets.get(nimKey(0, 3))!);
    expect(describeNimMove(targets.get(nimKey(0, 3))!, snapshotOf(empty))).toBe('lấy 3 viên ở đống 1, hết đống');
    expect(describeNimMove(targets.get(nimKey(0, 3))!, snapshotOf(empty), 'en')).toBe('took 3 from heap 1, emptying it');
  });
});

describe('Congkak', () => {
  it('câu tả nói đúng nơi hạt cuối rơi và số hạt vào kho', async () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 3; seed++) {
      const { states, moves } = await randomGame('congkak', 2, seed);
      moves.forEach((m, i) => {
        const [b, a] = [snapshotOf(states[i]!), snapshotOf(states[i + 1]!)];
        const seat = b.current_player as 0 | 1;
        const text = describeCongkakMove(b, m, a);
        expect(text).toContain(`rải hố ${Number(m.args['pit']) + 1} (${kalahView(b).board[pitIndex(seat, Number(m.args['pit']), 7)]} hạt)`);
        const kind = a.terminal ? 'hết' : /vào kho nên/.test(text) ? 'kho' : /bên mình/.test(text) ? 'mình' : 'kia';
        seen.add(kind);
        if (!a.terminal) expect(a.current_player === seat, text).toBe(kind === 'kho');
        if (/bốc rải tiếp/.test(text)) seen.add('tiếp');
      });
    }
    expect([...seen].sort()).toEqual(['hết', 'kho', 'kia', 'mình', 'tiếp'].sort());
  });
});

describe('bàn đua', () => {
  const key = (rc: readonly [number, number]) => rc.join(',');
  it('mỗi ô một chỗ, hai ô liền số nằm cạnh nhau', () => {
    const snakes = Array.from({ length: 100 }, (_, i) => snakesRC(i));
    expect([snakes[0], snakes[9], snakes[10], snakes[99]]).toEqual([[9, 0], [9, 9], [8, 9], [0, 0]]);
    const ur = Array.from({ length: 14 }, (_, i) => urRC(0, i));
    for (const [cells, n] of [[snakes, 100], [GOOSE_RC, 63], [ur, 14]] as const) {
      expect(new Set(cells.map(key)).size).toBe(n);
      cells.slice(1).forEach(([r, c], i) => expect(Math.abs(r - cells[i]![0]) + Math.abs(c - cells[i]![1])).toBe(1));
    }
    const all = new Set([0, 1].flatMap((s) => Array.from({ length: 14 }, (_, i) => key(urRC(s, i)))));
    expect(all.size).toBe(20);
    expect(gooseTag(4)).toBe('goose');
    expect(gooseTag(57)).toBe('skull');
    expect(gooseTag(62)).toBeNull();
  });

  it.each(RACE_GAME_IDS)('%s: xúc xắc, quân vừa đi, câu tả và ký hiệu khớp engine suốt ván', async (game: RaceGameId) => {
    const players = game === 'royal-game-of-ur' ? 2 : 3;
    const texts: string[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const { states, moves } = await randomGame(game, players, seed);
      for (let i = 0; i < moves.length; i++) {
        const [b, a] = [snapshotOf(states[i]!), snapshotOf(states[i + 1]!)];
        const m = moves[i]!;
        const text = describeRaceMove(game, b, m, a);
        const en = describeRaceMove(game, b, m, a, 'en');
        expect(en === '').toBe(text === '');
        expect(text + en).not.toMatch(/NaN|undefined/);
        expect(compactRace(game, b, m, a)).not.toMatch(/NaN|undefined/);
        texts.push(text);
        const faces = rollOf(game, moves.slice(0, i + 1));
        if (m.action === 'roll') expect(rollTotal(faces)).toBeNull();
        else if (a.chance === null) expect(rollTotal(faces)).not.toBeNull();
        if (m.action === 'move') {
          const target = urTargets(await engine.legalMoves(states[i]!), b).get(Number(m.args['piece']))!;
          expect(target.to).toBe(progressOf(a, b.current_player!, Number(m.args['piece'])));
          expect(movedPiece(b, a)?.index).toBe(m.args['piece']);
        } else if (game !== 'royal-game-of-ur' && text !== '' && m.action === 'chance') {
          const to = progressOf(a, b.current_player!) + 1;
          expect(text).toContain(to === 0 ? 'điểm xuất phát' : `ô ${to}`);
        }
      }
    }
    const phrases: Record<RaceGameId, string[]> = {
      'snakes-and-ladders': ['leo thang lên', 'rắn kéo xuống', 'dư bước nên đứng yên'],
      'game-of-the-goose': ['nhờ ô ngỗng', 'lùi lại từ ô 63', 'đẩy quân'],
      'royal-game-of-ur': ['bắt quân', 'hoa thị', 'về đích', 'không đi được'],
    };
    for (const p of phrases[game]) expect(texts.some((t) => t.includes(p)), p).toBe(true);
    if (game === 'snakes-and-ladders') {
      for (const t of texts) {
        const link = /tới ô (\d+), (?:leo thang lên|rắn kéo xuống) ô (\d+)/.exec(t);
        if (link) expect([...LADDERS, ...SNAKES]).toContainEqual([Number(link[1]) - 1, Number(link[2]) - 1]);
      }
    }
  }, 30000);
});

describe('số người chơi', () => {
  it('chỉ game đua cho tới bốn người mới chọn được', () => {
    expect(boardPlayerOptions('snakes-and-ladders')).toEqual([2, 3, 4]);
    expect(boardPlayerOptions('royal-game-of-ur')).toEqual([2]);
    const s = applyPlayQuery(DEFAULT_SETTINGS, '?game=game-of-the-goose&players=4&vs=bot&level=easy');
    expect(playersOf(s)).toBe(4);
    expect(seatsOf(s)).toEqual(['human', 'easy', 'easy', 'easy']);
    expect(playersOf(parseSettings(JSON.stringify(s)))).toBe(4);
    expect(parseSettings(JSON.stringify({ ...s, boardPlayers: { 'game-of-the-goose': 9, nim: 3 } })).boardPlayers).toEqual({});
    expect(playersOf(applyPlayQuery(DEFAULT_SETTINGS, '?game=nim&players=4'))).toBe(2);
  });
});
