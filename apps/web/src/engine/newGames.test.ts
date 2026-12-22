/**
 * Thả 4 quân (biến thể `mnk-gravity`, preset `connect-4`) và Mùa vụ (`games/harvest`) trên web: spec dựng từ diff,
 * ánh xạ cột → nước đi, đọc State của Mùa vụ, câu mô tả nước, thiết lập ván. Engine WASM chạy thật trong Node.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import mnkSpec from '../../../../games/mnk/spec.json';
import gravityDiff from '../../../../games/mnk/variants/mnk-gravity.json';
import gravityRef from '../../../../games/mnk/variants/mnk-gravity.ref.json';
import { dropCellFor, dropTargets } from './drop';
import type { GameState, Move } from './EngineClient';
import { deltaOf, deltaText, describeHarvestMove, harvestView, moveLabel } from './harvest';
import { clampLevel, levelAllowed, msPerIteration } from './bots';
import { buildRecord, parseRecord } from './record';
import { GAME_IDS, SPECS, effectiveParams, isGameId, specStrings } from './specs';
import { buildTurns, turnSentence, whoName } from './turns';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';
import { applyPlayQuery, DEFAULT_SETTINGS, gameTitle, parseSettings, playersOf, seatsOf, setupParams, variantLabel, withSeats } from '../components/play/settings';
import { playHref } from '../lib/playLink';
import { serverCanSave } from '../lib/archive';
import { account } from '../i18n/account';

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});

const C4 = { preset: 'connect-4' };
const place = (cell: number): Move => ({ action: 'place', args: { cell } });

async function playOut(s: GameState, levels: string[], limit = 5000): Promise<GameState[]> {
  const states = [s];
  while (!(await engine.isTerminal(s)) && states.length <= limit) {
    const mv = (await engine.isChanceNode(s)) ? (await engine.sampleChance(s))! : await engine.botMove(s, levels[s.currentPlayer] as 'random');
    s = await engine.apply(s, mv);
    states.push(s);
  }
  return states;
}

describe('danh mục game', () => {
  it('có đủ mười sáu game, id hợp lệ', () => {
    expect(GAME_IDS).toEqual(['mnk', 'mnk-gravity', 'ludo', 'harvest', 'kalah', 'o-an-quan', 'dots-and-boxes', 'nine-mens-morris', 'reversi', 'draughts', 'co-ganh', 'oware', 'breakthrough', 'fox-and-hounds', 'chess', 'xiangqi']);
    expect(isGameId('mnk-gravity')).toBe(true);
    expect(isGameId('harvest')).toBe(true);
    expect(isGameId('shogi')).toBe(false);
    expect(Object.keys(specStrings(wasm)).sort()).toEqual([...GAME_IDS].sort());
  });

  it('spec caro thả quân giữ tham số của caro và có thêm preset connect-4', () => {
    expect(SPECS['mnk-gravity'].id).toBe('mnk-gravity');
    expect(SPECS['mnk-gravity'].parameters.map((p) => p.name)).toEqual(['m', 'n', 'k']);
    expect(effectiveParams('mnk-gravity', C4)).toEqual({ m: 6, n: 7, k: 4 });
    expect(SPECS.mnk.presets['connect-4']).toBeUndefined();
  });

  it('tên hiển thị riêng của dự án, không dùng nhãn hiệu', () => {
    for (const locale of ['vi', 'en'] as const) {
      for (const g of GAME_IDS) expect(gameTitle(g, locale)).not.toMatch(/connect/i);
    }
    expect(gameTitle('mnk-gravity')).toBe('Thả 4 quân');
    expect(gameTitle('harvest')).toBe('Mùa vụ');
  });

  it('trang admin có nhãn cho mọi game (không hiện id thô)', () => {
    for (const locale of ['vi', 'en'] as const) {
      for (const g of GAME_IDS) expect(account[locale].games[g], `${locale} ${g}`).toBeTruthy();
    }
  });
});

describe('applyDiff (biến thể cấu trúc, qua WASM)', () => {
  const diffJson = JSON.stringify(gravityDiff);

  it('đặt đầu spec theo diff; siêu dữ liệu của giao diện khớp spec engine dựng ra', () => {
    const out = JSON.parse(wasm.applyDiff(JSON.stringify(mnkSpec), diffJson)) as typeof mnkSpec & { lineage: { variant_of: string } };
    expect(out.lineage.variant_of).toBe('mnk');
    expect(out.actions[0]!.precondition).toHaveLength(2);
    const meta = SPECS['mnk-gravity'];
    expect({ id: out.id, name: out.name, players: out.players, parameters: out.parameters, presets: out.presets }).toEqual({
      id: meta.id,
      name: meta.name,
      players: meta.players,
      parameters: meta.parameters,
      presets: meta.presets,
    });
  });

  it('cùng mã băm với `gm variant apply` của engine Rust', async () => {
    // Giá trị in ra bởi `gm variant apply games/mnk/variants/mnk-gravity.json`. Đổi spec caro hoặc diff thì mã băm
    // đổi (ván Thả 4 quân đã lưu không phát lại được nữa): cập nhật cả giá trị này.
    expect(await engine.specHash('mnk-gravity', {})).toBe('1442273b583157a858fa9962667b58d80e9fa093403200e50de4ef50efa9b32d');
  });

  it('engine báo lỗi khi diff không áp được', () => {
    expect(() => wasm.applyDiff(JSON.stringify({ ...mnkSpec, id: 'khac' }), diffJson)).toThrow(/mnk/);
    const bad = { ...gravityDiff, ops: [{ op: 'remove', path: '/actions/@khong-co' }] };
    expect(() => wasm.applyDiff(JSON.stringify(mnkSpec), JSON.stringify(bad))).toThrow(/khong-co/);
  });

  it('bộ test tham chiếu viết tay (mnk-gravity.ref.json) đúng trên spec dựng ra', async () => {
    type Expect = { legal?: Move[]; illegal?: Move[]; legal_count?: number; winner?: number | null; terminal?: boolean; returns?: number[] };
    const cases = (gravityRef as unknown as { cases: { name: string; preset?: string; params?: Record<string, number>; players?: number; seed?: number; moves?: Move[]; expect: Expect }[] }).cases;
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases) {
      const params = { ...(c.preset ? { preset: c.preset } : {}), ...(c.params ?? {}) };
      let s = await engine.newGame('mnk-gravity', params, c.seed ?? 0, c.players ?? 2);
      for (const mv of c.moves ?? []) s = await engine.apply(s, mv);
      const legal = JSON.stringify(await engine.legalMoves(s));
      const e = c.expect;
      for (const mv of e.legal ?? []) expect(legal, c.name).toContain(JSON.stringify(mv));
      for (const mv of e.illegal ?? []) expect(legal, c.name).not.toContain(JSON.stringify(mv));
      if (e.legal_count !== undefined) expect((await engine.legalMoves(s)).length, c.name).toBe(e.legal_count);
      const snap = snapshotOf(s);
      if (e.winner !== undefined) expect(snap.winner, c.name).toBe(e.winner);
      if (e.terminal !== undefined) expect(snap.terminal, c.name).toBe(e.terminal);
      if (e.returns !== undefined) expect(await engine.returns(s), c.name).toEqual(e.returns);
    }
  });
});

describe('Thả 4 quân: ánh xạ cột → nước đi', () => {
  it('gom nước hợp lệ theo cột; bấm ô bất kỳ trong cột ra ô đích', () => {
    const legal = [place(35), place(36), place(29), { action: 'pass', args: {} }];
    const t = dropTargets(legal, 7);
    expect([...t.entries()]).toEqual([
      [0, 35],
      [1, 36],
    ]);
    expect(dropCellFor(0, 7, t)).toBe(35);
    expect(dropCellFor(7, 7, t)).toBe(35);
    expect(dropCellFor(8, 7, t)).toBe(36);
    expect(dropCellFor(2, 7, t)).toBeNull();
  });

  it('với engine: đầu ván 7 cột thả được ở hàng dưới cùng, quân chồng lên nhau', async () => {
    let s = await engine.newGame('mnk-gravity', C4, 1, 2);
    let t = dropTargets(await engine.legalMoves(s), 7);
    expect(t.size).toBe(7);
    expect([...t.values()]).toEqual([35, 36, 37, 38, 39, 40, 41]);
    // Bấm ô trên cùng của cột 4 (chỉ số 3): quân rơi xuống hàng dưới cùng.
    s = await engine.apply(s, place(dropCellFor(3, 7, t)!));
    expect(snapshotOf(s).board.cells[38]?.owner).toBe(0);
    t = dropTargets(await engine.legalMoves(s), 7);
    expect(dropCellFor(3, 7, t)).toBe(31);
    // Đặt thẳng lên ô lơ lửng thì engine từ chối.
    await expect(engine.apply(s, place(3))).rejects.toThrow();
  });

  it('cột đầy thì không còn trong map; thắng theo cột', async () => {
    let s = await engine.newGame('mnk-gravity', C4, 1, 2);
    for (const cell of [38, 39, 31, 32, 24, 25, 17]) s = await engine.apply(s, place(cell));
    const snap = snapshotOf(s);
    expect(snap.terminal).toBe(true);
    expect(snap.winner).toBe(0);
    let f = await engine.newGame('mnk-gravity', C4, 1, 2);
    for (const cell of [35, 28, 21, 14, 7, 0]) f = await engine.apply(f, place(cell));
    expect(dropTargets(await engine.legalMoves(f), 7).has(0)).toBe(false);
  });

  it('bot Khó chặn nước thắng ngay; ván bot đấu bot kết thúc', async () => {
    // X có ba quân ở hàng dưới cùng (cột 1–3), O đặt hai quân ngay trên; X doạ thắng ở ô 38 (cột 4).
    let s = await engine.newGame('mnk-gravity', C4, 3, 2);
    for (const cell of [35, 28, 36, 29, 37]) s = await engine.apply(s, place(cell));
    // Tới lượt O: bot Khó phải chặn.
    expect(await engine.botMove(s, 'hard')).toEqual(place(38));
    const states = await playOut(await engine.newGame('mnk-gravity', C4, 9, 2), ['easy', 'random']);
    expect(snapshotOf(states[states.length - 1]!).terminal).toBe(true);
  });

  it('câu mô tả và lịch sử', async () => {
    const s0 = await engine.newGame('mnk-gravity', C4, 1, 2);
    const s1 = await engine.apply(s0, place(38));
    const turns = buildTurns('mnk-gravity', [s0, s1]);
    expect(turns[0]!.text).toBe('thả quân vào cột 4 (rơi xuống hàng 6)');
    expect(turnSentence('mnk-gravity', turns[0]!, ['human', 'easy'])).toBe('Bạn (X) thả quân vào cột 4 (rơi xuống hàng 6).');
    expect(buildTurns('mnk-gravity', [s0, s1], [], 'en')[0]!.text).toBe('dropped into column 4 (landed on row 6)');
    expect(whoName('mnk-gravity', 1, ['human', 'easy'])).toBe('bot (O)');
  });

  it('mức bot không bị hạ với bàn 6×7', () => {
    expect(msPerIteration('mnk-gravity', C4, 2)).toBeCloseTo(42 * 0.0027);
    expect(levelAllowed('hard', 'mnk-gravity', C4, 2)).toBe(true);
  });
});

describe('Mùa vụ', () => {
  it('đọc State ban đầu theo spec', async () => {
    const s = await engine.newGame('harvest', { preset: 'chuan' }, 5, 3);
    const v = harvestView(snapshotOf(s));
    expect(v.players).toHaveLength(3);
    expect(v.players[0]).toEqual({ rice: 1, wood: 1, fish: 1, paddy: 1, forest: 1, pond: 1, house: 0, points: 3 });
    expect(v).toMatchObject({ roll: 0, actions: 0, turns: 0, round: 1, phase: 'roll' });
    expect(await engine.legalMoves(s)).toEqual([{ action: 'roll', args: {} }]);
  });

  it('tung xúc xắc rồi xây: tác dụng tính từ engine, nhãn và câu mô tả', async () => {
    const s0 = await engine.newGame('harvest', { preset: 'chuan' }, 5, 2);
    const s1 = await engine.apply(s0, { action: 'roll', args: {} });
    expect(await engine.isChanceNode(s1)).toBe(true);
    const chance = (await engine.sampleChance(s1))!;
    const s2 = await engine.apply(s1, chance);
    const v2 = harvestView(snapshotOf(s2));
    expect(v2.phase).toBe('build');
    expect(v2.roll).toBeGreaterThanOrEqual(1);
    expect(v2.roll).toBeLessThanOrEqual(6);
    const roller = deltaOf(snapshotOf(s1), snapshotOf(s2), 0);
    expect(describeHarvestMove(snapshotOf(s1), chance, snapshotOf(s2))).toBe(
      `tung được ${v2.roll}${roller.length ? ` (${deltaText(roller)})` : ''}`,
    );

    const legal = await engine.legalMoves(s2);
    expect(legal).toContainEqual({ action: 'end', args: {} });
    // Ban đầu mỗi loại 1 tài nguyên: xây ruộng/rừng/ao được nếu xúc xắc không phải bão.
    const build = legal.find((m) => m.action === 'build');
    if (build) {
      const s3 = await engine.apply(s2, build);
      const ds = deltaOf(snapshotOf(s2), snapshotOf(s3), 0);
      expect(ds.find((d) => d.v === 'points')?.d).toBeGreaterThan(0);
      expect(ds.some((d) => d.d < 0)).toBe(true);
      expect(moveLabel(build)).toMatch(/^Xây (ruộng|rừng|ao|nhà)$/);
      expect(describeHarvestMove(snapshotOf(s2), build, snapshotOf(s3))).toMatch(/^xây (ruộng|rừng|ao|nhà) \(.*\+1 điểm\)$/);
      expect(harvestView(snapshotOf(s3)).actions).toBe(1);
    }
  });

  it('nhãn đổi tài nguyên đọc số lượng từ tác dụng (theo trade_rate của biến thể)', () => {
    const mv: Move = { action: 'trade', args: { give: 0, get: 2 } };
    expect(moveLabel(mv, 'vi', [{ v: 'rice', d: -2 }, { v: 'fish', d: 1 }])).toBe('Đổi 2 lúa lấy 1 cá');
    expect(moveLabel(mv, 'en', [{ v: 'rice', d: -3 }, { v: 'fish', d: 1 }])).toBe('Trade 3 rice for 1 fish');
    expect(moveLabel(mv)).toBe('Đổi lúa lấy cá');
    expect(deltaText([{ v: 'wood', d: -1 }, { v: 'paddy', d: 1 }])).toBe('\u22121 gỗ, +1 ruộng');
    expect(moveLabel({ action: 'end', args: {} }, 'en')).toBe('End turn');
  });

  it('bot chơi trọn ván; lịch sử gom lượt; ghi và đọc lại tệp ván', async () => {
    const s0 = await engine.newGame('harvest', { preset: 'nhanh' }, 11, 3);
    const states = await playOut(s0, ['easy', 'random', 'random']);
    const last = states[states.length - 1]!;
    const snap = snapshotOf(last);
    expect(snap.terminal).toBe(true);
    const turns = buildTurns('harvest', states);
    expect(turns.length).toBeGreaterThan(3);
    expect(turns[0]!.text).toMatch(/^tung được \d/);
    expect(turnSentence('harvest', turns[0]!, ['human', 'easy', 'random'])).toMatch(/^Bạn \(đỏ\) tung được \d/);
    if (snap.winner !== null) expect(harvestView(snap).players[snap.winner]!.points).toBeGreaterThanOrEqual(7);

    const specHash = await engine.specHash('harvest', { preset: 'nhanh' });
    const rec = buildRecord({
      gameId: 'harvest',
      params: { preset: 'nhanh' },
      specHash,
      seed: 11,
      players: 3,
      moves: last.moves,
      result: { winner: snap.winner, returns: snap.returns ?? [] },
      seats: ['human', 'easy', 'random'],
    });
    const back = parseRecord(JSON.stringify(rec));
    expect(back).toMatchObject({ gameId: 'harvest', players: 3, seed: 11 });
    expect(await engine.specHash('harvest', back.params)).toBe(specHash);
    const replay = await engine.replay('harvest', back.params, JSON.stringify(rec));
    expect(replay.ok).toBe(true);
  }, 30000);

  it('Khó bật cả ở thiết lập chậm nhất (4 người, 200 vòng: dưới 10 giây mỗi nước)', () => {
    expect(levelAllowed('hard', 'harvest', { preset: 'chuan' }, 2)).toBe(true);
    expect(levelAllowed('hard', 'harvest', { preset: 'dai' }, 4)).toBe(true);
    expect(levelAllowed('hard', 'harvest', { preset: 'dai', max_rounds: 200 }, 4)).toBe(true);
    expect(clampLevel('hard', 'harvest', { preset: 'dai', max_rounds: 200 }, 4)).toBe('hard');
  });

  it('ván của các game bàn cờ chưa lưu lên máy chủ, kể cả ván với bot', () => {
    // API (apps/api/src/engine/specs.ts) chưa nhận các game này.
    const localOnly = ['kalah', 'o-an-quan', 'dots-and-boxes', 'nine-mens-morris', 'reversi', 'draughts', 'co-ganh', 'oware', 'breakthrough', 'fox-and-hounds', 'chess', 'xiangqi'];
    for (const g of GAME_IDS) expect(serverCanSave(g), g).toBe(!localOnly.includes(g));
  });
});

describe('thiết lập ván cho game mới', () => {
  it('tham số, số người và ghế', () => {
    const g = { ...DEFAULT_SETTINGS, gameId: 'mnk-gravity' as const };
    expect(setupParams(g)).toEqual({ preset: 'connect-4' });
    expect(playersOf(g)).toBe(2);
    expect(seatsOf(g)).toEqual(['human', 'medium']);
    expect(withSeats(g, ['hard', 'human']).gravitySeats).toEqual(['hard', 'human']);
    expect(withSeats(g, ['hard', 'human']).mnkSeats).toEqual(DEFAULT_SETTINGS.mnkSeats);

    const h = { ...DEFAULT_SETTINGS, gameId: 'harvest' as const, harvestPlayers: 3, harvestPreset: 'dai' };
    expect(setupParams(h)).toEqual({ preset: 'dai' });
    expect(seatsOf(h)).toHaveLength(3);
    const h2 = withSeats(h, ['easy', 'human', 'hard']);
    expect(h2.harvestSeats).toEqual(['easy', 'human', 'hard', 'medium']);
    expect(variantLabel('harvest', { preset: 'dai' }, 3)).toBe('Ván dài · 3 người');
    expect(variantLabel('harvest', { preset: 'nhanh' }, 2, 'en')).toBe('Quick game · 2 players');
    expect(variantLabel('mnk-gravity', C4, 2)).toBe('6×7, nối 4');
  });

  it('đọc thiết lập đã lưu: giá trị hỏng của game mới về mặc định', () => {
    const s = parseSettings(JSON.stringify({ gameId: 'harvest', harvestPlayers: 7, harvestPreset: 'khong-co', gravitySeats: ['x'] }));
    expect(s).toMatchObject({ gameId: 'harvest', harvestPlayers: 2, harvestPreset: 'chuan', gravitySeats: DEFAULT_SETTINGS.gravitySeats });
  });

  it('link sâu: game mới, mã luật Mùa vụ, số người', () => {
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?game=mnk-gravity&level=hard')).toMatchObject({ gameId: 'mnk-gravity', gravitySeats: ['human', 'hard'] });
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?game=harvest&rule=harvest02&players=3')).toMatchObject({
      gameId: 'harvest',
      harvestPreset: 'nhanh',
      harvestPlayers: 3,
    });
    // Mã luật chỉ thuộc Mùa vụ thì suy ra game.
    expect(applyPlayQuery(DEFAULT_SETTINGS, '?rule=harvest03').gameId).toBe('harvest');
    expect(playHref('vi', { game: 'harvest', rule: 'nhanh', players: 3 })).toBe('/play?game=harvest&rule=harvest02&players=3');
    expect(playHref('en', { game: 'mnk-gravity' })).toBe('/en/play?game=mnk-gravity');
  });
});
