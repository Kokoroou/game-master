/**
 * Cờ vua, Cờ tướng, Shatranj, Makruk trên web: ánh xạ nước đi, câu hỏi "bị chiếu / hết nước" gửi cho engine, câu mô tả và thiết lập ván.
 * Engine WASM chạy thật trong Node; mọi khẳng định về luật đều đối chiếu với `.ref.json` hoặc kết quả của engine.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import chessRef from '../../../../games/chess/chess.ref.json';
import chessSpec from '../../../../games/chess/spec.json';
import makrukRef from '../../../../games/makruk/makruk.ref.json';
import makrukSpec from '../../../../games/makruk/spec.json';
import shatranjRef from '../../../../games/shatranj/shatranj.ref.json';
import shatranjSpec from '../../../../games/shatranj/spec.json';
import xiangqiRef from '../../../../games/xiangqi/xiangqi.ref.json';
import xiangqiSpec from '../../../../games/xiangqi/spec.json';
import type { GameState, Move } from './EngineClient';
import { CHESS_LIKE_IDS, chessLikeTargets, describeChessLikeMove, pieceCount, pieceName, PROMOTE_INTO, squareText, takenPiece, XIANGQI_CHAR, type ChessLikeId } from './chessLike';
import { ROYAL } from './royal';
import { sideOf } from './sides';
import { effectiveParams, specStrings } from './specs';
import { buildTurns, turnSentence, whoName } from './turns';
import { WasmCore } from './wasmCore';
import { DirectTransport, snapshotOf, WasmEngine } from './WasmEngine';
import { applyPlayQuery, DEFAULT_SETTINGS, parseSettings, seatsOf, setupParams, variantLabel } from '../components/play/settings';

const SPEC_OF = { chess: chessSpec, xiangqi: xiangqiSpec, shatranj: shatranjSpec, makruk: makrukSpec };

let engine: WasmEngine;

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
  engine = new WasmEngine(new DirectTransport(new WasmCore(wasm, specStrings(wasm))));
});

const sq = (name: string) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]!);

/** Đi các nước "e2e4"; nước không phải `move` ghi "castle:e1g1", "promote:a7a8=0"… */
async function line(moves: string, game: ChessLikeId = 'chess'): Promise<GameState[]> {
  const states = [await engine.newGame(game, {}, 1, 2)];
  for (const token of moves.split(' ')) {
    const [action, path] = token.includes(':') ? token.split(':') : ['move', token];
    const into = path!.split('=')[1];
    const args = { from: sq(path!.slice(0, 2)), to: sq(path!.slice(2, 4)), ...(into ? { into: Number(into) } : {}) };
    states.push(await engine.apply(states[states.length - 1]!, { action: action!, args } as Move));
  }
  return states;
}

const lastText = (states: GameState[], locale: 'vi' | 'en' = 'vi', game: ChessLikeId = 'chess') => {
  const [b, a] = states.slice(-2) as [GameState, GameState];
  return describeChessLikeMove(game, snapshotOf(b), a.moves[a.moves.length - 1]!, snapshotOf(a), locale);
};

describe('tên và ô', () => {
  it('mọi loại quân trong spec có tên; Cờ tướng có chữ cho cả hai bên', () => {
    for (const { id } of chessSpec.components.pieces) expect(pieceName('chess', id), id).not.toBe(id);
    for (const { id } of xiangqiSpec.components.pieces) {
      expect(pieceName('xiangqi', id), id).not.toBe(id);
      expect(XIANGQI_CHAR[id], id).toHaveLength(2);
    }
    for (const g of CHESS_LIKE_IDS) {
      const ids = SPEC_OF[g].components.pieces.map((p) => p.id);
      expect(ids).toContain(ROYAL[g]);
      // "met" và "khon" giữ tên Thái.
      for (const id of ids) if (id !== 'met' && id !== 'khon') expect(pieceName(g, id), `${g} ${id}`).not.toBe(id);
    }
  });

  it('tên ô và bên', () => {
    expect([squareText('chess', 0), squareText('chess', 60), squareText('chess', 63)]).toEqual(['a8', 'e1', 'h1']);
    expect(squareText('xiangqi', 85)).toBe('hàng 10, cột 5');
    expect([sideOf('chess', 0), sideOf('xiangqi', 0), sideOf('xiangqi', 1)]).toEqual(['white', 'red', 'black']);
    expect(whoName('xiangqi', 0, ['human', 'human'])).toBe('người chơi đỏ');
  });
});

describe('ván ngẫu nhiên', () => {
  it.each([...CHESS_LIKE_IDS])('%s: đích trên bàn, quân bị ăn và trạng thái chiếu khớp engine', async (g: ChessLikeId) => {
    let checks = 0;
    for (let seed = 1; seed <= 3; seed++) {
      let s = await engine.newGame(g, {}, seed, 2);
      expect(snapshotOf(s).royal).toEqual({ check: null, stuck: false });
      while (!snapshotOf(s).terminal) {
        const before = snapshotOf(s);
        const legal = await engine.legalMoves(s);
        const flat = [...chessLikeTargets(legal).values()].flatMap((d) => [...d.values()]);
        expect(flat.reduce((n, m) => n + m.length, 0)).toBe(legal.length);
        for (const m of flat) if (m.length > 1) expect(m.map((x) => PROMOTE_INTO[Number(x.args['into'])])).toEqual([...PROMOTE_INTO]);
        const mv = await engine.botMove(s, 'random');
        s = await engine.apply(s, mv);
        const after = snapshotOf(s);
        const lost = pieceCount(before, 0) + pieceCount(before, 1) - pieceCount(after, 0) - pieceCount(after, 1);
        expect(takenPiece(before, after) ? 1 : 0).toBe(lost);
        expect(describeChessLikeMove(g, before, mv, after).includes('ăn ')).toBe(lost === 1);
        const { check, stuck } = after.royal!;
        if (check !== null) {
          checks++;
          const loser = after.current_player ?? 1 - after.last_mover!;
          expect(after.board.cells[check]).toEqual({ piece: ROYAL[g], owner: loser });
        }
        if (!after.terminal) expect(stuck).toBe(false);
        // Cờ vua, Makruk chỉ thắng bằng chiếu hết; Cờ tướng thắng khi đối thủ hết nước; Shatranj thêm cách trơ vua.
        const mateOnly = g === 'chess' || g === 'makruk';
        const bared = g === 'shatranj' && after.winner !== null && pieceCount(after, 1 - after.winner) === 1;
        if (after.winner !== null) expect({ stuck: stuck || bared, check: mateOnly ? check !== null : true }).toEqual({ stuck: true, check: true });
      }
    }
    expect(checks).toBeGreaterThan(0);
  }, 60000);
});

describe('kết thúc theo bộ test tham chiếu', () => {
  it('mọi ca kết thúc: thắng thì bên thua hết nước, hoà vì hết nước khác hoà vì thiếu quân', async () => {
    const kinds = new Set<string>();
    for (const [g, ref] of [['chess', chessRef], ['xiangqi', xiangqiRef], ['shatranj', shatranjRef], ['makruk', makrukRef]] as const) {
      for (const c of ref.cases as unknown as { name: string; params?: Record<string, number>; moves: Move[]; expect: { terminal?: boolean; winner?: number | null } }[]) {
        if (c.params || !(c.expect.terminal || 'winner' in c.expect)) continue;
        let s = await engine.newGame(g, {}, 1, 2);
        for (const m of c.moves) s = await engine.apply(s, m);
        const snap = snapshotOf(s);
        if (!snap.terminal) continue;
        kinds.add(`${g} ${snap.winner === null ? 'draw' : 'win'} ${snap.royal!.stuck}`);
        if (snap.winner !== null) expect(snap.royal!.stuck || (g === 'shatranj' && pieceCount(snap, 1 - snap.winner) === 1), c.name).toBe(true);
      }
    }
    for (const kind of ['chess win true', 'shatranj win true', 'shatranj draw false', 'makruk win true', 'makruk draw true', 'makruk draw false']) expect([...kinds]).toContain(kind);
  }, 60000);
});

describe('câu mô tả', () => {
  it('chiếu, chiếu hết', async () => {
    const mate = await line('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7');
    expect(lastText(mate)).toBe('đi hậu từ h5 tới f7, ăn tốt, chiếu hết');
    expect(lastText(mate, 'en')).toBe('moved the queen from h5 to f7, capturing a pawn, checkmate');
    expect(snapshotOf(mate[mate.length - 1]!)).toMatchObject({ terminal: true, winner: 0, royal: { check: sq('e8'), stuck: true } });
    expect(turnSentence('chess', buildTurns('chess', mate).at(-1)!, ['human', 'human'])).toBe('Người chơi trắng đi hậu từ h5 tới f7, ăn tốt, chiếu hết.');
    const check = await line('e2e4 d7d5 f1b5');
    expect(lastText(check)).toBe('đi tượng từ f1 tới b5, chiếu');
    expect(snapshotOf(check[3]!).royal).toEqual({ check: sq('e8'), stuck: false });
  });

  it('quân bị ghim vẫn chiếu', async () => {
    // Trắng e1 vua, e2 hậu bị ghim? Đen tượng b4 chiếu qua d2 trống.
    // Mã c6 bị tượng b5 ghim vào vua e8 nhưng vẫn chiếu vua ở d4.
    const s = await line('e2e4 d7d6 e1e2 h7h6 e2e3 h6h5 e3d4 a7a5 f1b5 b8c6');
    expect(snapshotOf(s.at(-1)!).royal).toEqual({ check: sq('d4'), stuck: false });
  });

  it('bắt qua đường, nhập thành, phong cấp', async () => {
    const ep = await line('e2e4 a7a6 e4e5 d7d5 en_passant:e5d6');
    expect(lastText(ep)).toBe('đi tốt từ e5 tới d6, ăn tốt qua đường');
    expect(takenPiece(snapshotOf(ep.at(-2)!), snapshotOf(ep.at(-1)!))).toMatchObject({ cell: sq('d5'), piece: 'pawn' });
    const castle = await line('g1f3 g8f6 g2g3 g7g6 f1g2 f8g7 castle:e1g1');
    expect(lastText(castle)).toBe('nhập thành gần (vua từ e1 tới g1)');
    const promo = await line('a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 b8c6 promote:b7a8=3');
    expect(lastText(promo)).toBe('đi tốt từ b7 tới a8, ăn xe, phong mã');
    expect(lastText(promo, 'en')).toBe('moved the pawn from b7 to a8, capturing a rook, promoting to a knight');
  });

  it('Shatranj, Makruk: tốt tự phong; Shatranj: trơ vua', async () => {
    const firz = await line('a2a3 b7b6 a3a4 b6b5 a4b5 a7a6 b5a6 h7h6 a6a7 h6h5 a7b8', 'shatranj');
    expect(lastText(firz, 'vi', 'shatranj')).toBe('đi tốt từ a7 tới b8, ăn mã, phong tướng phụ');
    expect(lastText(firz, 'en', 'shatranj')).toBe('moved the pawn from a7 to b8, capturing a knight, promoting to a counsellor');
    const met = await line('a3a4 b6b5 a4b5 h6h5 b5a6', 'makruk');
    expect(lastText(met, 'vi', 'makruk')).toBe('đi tốt từ b5 tới a6, ăn tốt, phong met');
    const bare = shatranjRef.cases.find((c) => c.name.startsWith('Ăn hết quân'))!;
    const states = [await engine.newGame('shatranj', {}, 1, 2)];
    for (const m of bare.moves) states.push(await engine.apply(states.at(-1)!, m as Move));
    expect(lastText(states, 'vi', 'shatranj')).toMatch(/ăn .+, đối thủ chỉ còn vua$/);
    expect(lastText(states, 'en', 'shatranj')).toMatch(/baring the king$/);
  });

  it('hoà vì hết nước: không bị chiếu, engine báo hết nước', async () => {
    const s = await line('e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6');
    expect(snapshotOf(s.at(-1)!)).toMatchObject({ terminal: true, winner: null, royal: { check: null, stuck: true } });
  });
});

describe('thiết lập ván', () => {
  it('link vs=bot: mức và bên theo link, Khó của Cờ vua hạ xuống Trung bình; vs=pvp thì hai người', () => {
    for (const g of CHESS_LIKE_IDS) {
      const s = applyPlayQuery(DEFAULT_SETTINGS, `?game=${g}&vs=bot&level=hard&side=second`);
      expect(s.gameId).toBe(g);
      expect(seatsOf(s)).toEqual([g === 'chess' ? 'medium' : 'hard', 'human']);
      expect(seatsOf(applyPlayQuery(s, `?game=${g}&vs=pvp`))).toEqual(['human', 'human']);
      expect(setupParams(s)).toEqual({});
      expect(variantLabel(g, {}, 2)).toBe('2 người');
    }
    expect(effectiveParams('chess', {})).toEqual({ quiet_limit: 100 });
    expect(parseSettings(JSON.stringify({ gameId: 'xiangqi' })).gameId).toBe('xiangqi');
  });
});
