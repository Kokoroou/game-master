import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../../../../crates/gm-wasm/pkg/web/gm_wasm.js';
import { CATALOG, type SpecSource } from '../../../api/src/v1/adapters/wasm/catalog';
import { API_ERRORS, GAME_ACTIONS } from './apiGuide';

interface Spec {
  chance?: unknown[];
  players: { min: number; max: number };
  actions: { id: string; args?: { name: string }[] }[];
  turn?: { no_moves?: string };
}

beforeAll(async () => {
  const fs = (await import('node:fs' as string)) as { readFileSync(u: URL): Uint8Array };
  const url = new URL('../../../../crates/gm-wasm/pkg/web/gm_wasm_bg.wasm', import.meta.url);
  wasm.initSync({ module: fs.readFileSync(url) });
});

const specJson = (source: SpecSource): string =>
  'diff' in source ? wasm.applyDiff(JSON.stringify(source.base), JSON.stringify(source.diff)) : JSON.stringify(source);

/** Game tạo phiên được: bản hiện hành trong danh mục API không có ngẫu nhiên. */
function supported(): [string, string, Spec][] {
  return [...CATALOG].flatMap(([id, [current]]): [string, string, Spec][] => {
    const json = specJson(current);
    const spec = JSON.parse(json) as Spec;
    return spec.chance?.length ? [] : [[id, json, spec]];
  });
}

/** Nước hợp lệ ở thế đầu ván. */
function opening(id: string): { action: string; args: Record<string, number> }[] {
  const [, json] = supported().find(([game]) => game === id)!;
  const game = wasm.WasmGame.fromSpec(json, '{}');
  const moves = JSON.parse(game.codedMoves(game.newGame('0', 2))) as { move: { action: string; args: Record<string, number> } }[];
  return moves.map((m) => m.move);
}

describe('bảng hành động', () => {
  it('có đúng các game API hỗ trợ', () => {
    expect(GAME_ACTIONS.map((g) => g.id).sort()).toEqual(supported().map(([id]) => id).sort());
  });

  it('hành động, đối số và số người khớp spec', () => {
    for (const [id, , spec] of supported()) {
      const expected = spec.actions.map((a) => (a.args?.length ? `${a.id} {${a.args.map((x) => x.name).join(', ')}}` : a.id));
      // `no_moves: "pass"` thêm nước bỏ lượt; giá trị khác (`draw`...) chỉ là cách kết thúc ván.
      if (spec.turn?.no_moves === 'pass') expected.push('pass');
      expect([...GAME_ACTIONS.find((g) => g.id === id)!.actions].sort(), id).toEqual(expected.sort());
      // Cột "Người" của trang ghi 2.
      expect(spec.players, id).toEqual({ min: 2, max: 2 });
    }
  });

  it('cách đánh số khớp engine ở thế đầu ván', () => {
    const froms = (id: string) => opening(id).map((m) => m.args.from!);
    // Hàng 0 trên cùng: quân rơi xuống hàng dưới, ghế 0 của cờ vua và cờ tướng ở phía dưới.
    expect(opening('mnk-gravity').every((m) => m.args.cell! >= 14 * 15)).toBe(true);
    expect(froms('chess').every((c) => c >= 6 * 8)).toBe(true);
    expect(froms('xiangqi').every((c) => c >= 5 * 9)).toBe(true);
    // Đột phá: ghế 0 ở trên, dùng hướng 0–2.
    expect(opening('breakthrough').every((m) => m.args.from! < 2 * 8 && m.args.dir! <= 2)).toBe(true);
    expect(opening('o-an-quan').every((m) => m.args.cell! <= 4 && Math.abs(m.args.dir!) === 1)).toBe(true);
  });
});

describe('bảng mã lỗi', () => {
  const sources = Object.values(
    import.meta.glob<string>('../../../api/src/v1/**/*.ts', { query: '?raw', import: 'default', eager: true }),
  ).join('\n');

  it('có đúng các mã mà API v1 trả, với đúng HTTP status', () => {
    const inCode = new Map<string, number>();
    for (const m of sources.matchAll(/V1Error\(\s*(\d{3}),\s*(?:"([a-z_]+)"|code\b)/g)) if (m[2]) inCode.set(m[2], Number(m[1]));
    // Hai chỗ không dựng bằng `new V1Error("...")`: 404 của route lạ, 500, và mã chuyển tiếp từ engine (422).
    for (const m of sources.matchAll(/code: "([a-z_]+)"[^\n]*?\}, (\d{3})\)/g)) inCode.set(m[1]!, Number(m[2]));
    for (const m of sources.matchAll(/code === "([a-z_]+)"\) return new V1Error\((\d{3})/g)) inCode.set(m[1]!, Number(m[2]));

    const listed = new Map(API_ERRORS.flatMap((e) => e.codes.map((c) => [c, e.status] as const)));
    expect(Object.fromEntries([...listed].sort())).toEqual(Object.fromEntries([...inCode].sort()));
  });
});
