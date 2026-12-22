import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOC_PATH, ROOT, allRelations, guideWaves, loadSources, renderDoc, statusOf, validate } from '../../scripts/game-map.mjs';
import { GAME_IDS } from '../engine/specs';

const src = loadSources();
const game = (s: typeof src, id: string) => s.catalog.games.find((g: { id: string }) => g.id === id);
/** Bản sao đã sửa, để thử các lỗi mà phép kiểm phải bắt. */
function broken(edit: (s: typeof src) => void): string[] {
  const copy = structuredClone(src);
  edit(copy);
  return validate(copy);
}

describe('games/catalog.json', () => {
  it('hợp lệ', () => {
    expect(validate(src)).toEqual([]);
  });

  it('docs/game-map.md khớp với dữ liệu (chạy `node apps/web/scripts/game-map.mjs` nếu lệch)', () => {
    expect(readFileSync(join(ROOT, DOC_PATH), 'utf8') === renderDoc(src)).toBe(true);
  });

  it('danh sách game chơi được trên web khớp GAME_IDS', () => {
    expect(src.playable).toEqual([...GAME_IDS]);
  });

  it('trạng thái suy từ repo', () => {
    expect(statusOf(game(src, 'connect-four'), src)).toEqual({ spec: true, guide: 'tha-4-quan', web: true });
    expect(statusOf(game(src, 'gomoku'), src)).toEqual({ spec: true, guide: 'caro', web: true });
    expect(statusOf(game(src, 'chess'), src)).toEqual({ spec: false, guide: null, web: false });
  });

  it('mỗi game chưa có trang luật nằm trong đúng một đợt viết', () => {
    const planned = guideWaves(src).flatMap((w) => w.games.map((g: { id: string }) => g.id));
    const missing = src.catalog.games.filter((g: { id: string }) => !statusOf(g, src).guide);
    expect([...planned].sort()).toEqual(missing.map((g: { id: string }) => g.id).sort());
  });

  it('quan hệ gộp cả cạnh phả hệ, quy về id của catalog', () => {
    const has = (from: string, to: string) => allRelations(src).some((r) => r.from === from && r.to === to);
    expect(has('chess', 'chaturanga')).toBe(true);
    expect(has('ludo', 'ludo-classic')).toBe(true);
    expect(has('renju', 'gomoku')).toBe(true);
  });
});

describe('validate bắt lỗi', () => {
  it.each<[string, (s: typeof src) => void, RegExp]>([
    ['id trùng', (s) => s.catalog.games.push(structuredClone(game(s, 'nim'))), /nim: id trùng/],
    ['quan hệ trỏ tới id lạ', (s) => (game(s, 'renju').relations[0].to = 'khong-co'), /không có "khong-co"/],
    ['nhãn lạ', (s) => game(s, 'nim').mechanics.push('la'), /nhãn lạ "la"/],
    ['trường lạ, ví dụ trạng thái ghi tay', (s) => (game(s, 'nim').status = 'web'), /trường lạ "status"/],
    ['lặp cạnh của phả hệ', (s) => game(s, 'chess').relations.push({ kind: 'related', to: 'chaturanga', note: 'x' }), /bị lặp/],
    ['dòng dõi thành vòng', (s) => (game(s, 'gomoku').relations = [{ kind: 'variant_of', to: 'renju', note: 'x', source: 'https://a.b' }]), /bị lặp|vòng/],
    ['dòng dõi không nguồn', (s) => delete game(s, 'renju').relations[0].source, /cần source/],
    ['thương mại thiếu trademark', (s) => (game(s, 'catan').trademark = false), /trademark: true/],
    ['dưới ngưỡng không lý do', (s) => delete game(s, 'phom').editorial_reason, /editorial_reason/],
    ['spec chưa có mục', (s) => (s.catalog.excluded_specs = []), /harvest: có Rule Spec/],
  ])('%s', (_name, edit, message) => {
    expect(broken(edit).join('\n')).toMatch(message);
  });
});
