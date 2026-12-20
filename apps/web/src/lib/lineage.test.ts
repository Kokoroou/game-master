import { describe, expect, it } from 'vitest';
import mnk from '../../../../games/mnk/spec.json';
import ludo from '../../../../games/ludo/spec.json';
import {
  buildOutline,
  computeLevels,
  deriveFromSpecs,
  layoutLineage,
  loadLineage,
  parseLineage,
  repoPath,
  resolveLineage,
  shortPresetName,
  LAYOUT,
  type SpecLike,
} from './lineage';

// Ví dụ trong yêu cầu: A, B là biến thể của C; D kết hợp E và F.
const sample = {
  nodes: [
    { id: 'c', name: 'Game C' },
    { id: 'a', name: 'Game A' },
    { id: 'b', name: 'Game B' },
    { id: 'e', name: 'Game E' },
    { id: 'f', name: 'Game F' },
    { id: 'd', name: 'Game D' },
  ],
  edges: [
    { from: 'a', to: 'c', kind: 'variant_of' },
    { from: 'b', to: 'c', kind: 'variant_of' },
    { from: 'd', to: 'e', kind: 'combines' },
    { from: 'd', to: 'f', kind: 'combines' },
  ],
};

describe('parseLineage', () => {
  it('giữ loại nút, preset và ghi chú', () => {
    const l = parseLineage({
      nodes: [
        { id: 'g', name: 'G', kind: 'game', spec: 'games/g/spec.json', note: 'gốc' },
        { id: 'g/p', name: 'P', kind: 'preset', spec: 'games/g/spec.json', preset: 'p' },
      ],
      edges: [{ from: 'g/p', to: 'g', kind: 'variant_of' }],
    });
    expect(l.nodes[0]).toMatchObject({ kind: 'game', note: 'gốc' });
    expect(l.nodes[1]).toMatchObject({ kind: 'preset', preset: 'p' });
  });

  it('nhận dữ liệu đúng và bỏ cạnh trùng', () => {
    const l = parseLineage({ ...sample, edges: [...sample.edges, sample.edges[0]] });
    expect(l.nodes).toHaveLength(6);
    expect(l.edges).toHaveLength(4);
  });

  it.each([
    ['không phải đối tượng', null],
    ['id trùng', { nodes: [{ id: 'a', name: 'A' }, { id: 'a', name: 'A2' }], edges: [] }],
    ['cạnh trỏ tới nút không có', { nodes: [{ id: 'a', name: 'A' }], edges: [{ from: 'a', to: 'x', kind: 'variant_of' }] }],
    ['kiểu cạnh lạ', { nodes: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], edges: [{ from: 'a', to: 'b', kind: 'child' }] }],
    ['loại nút lạ', { nodes: [{ id: 'a', name: 'A', kind: 'board' }], edges: [] }],
    ['preset thiếu khoá', { nodes: [{ id: 'a/x', name: 'X', kind: 'preset', spec: 'games/a/spec.json' }], edges: [] }],
    ['tự trỏ', { nodes: [{ id: 'a', name: 'A' }], edges: [{ from: 'a', to: 'a', kind: 'variant_of' }] }],
    [
      'chu trình',
      {
        nodes: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
        edges: [{ from: 'a', to: 'b', kind: 'variant_of' }, { from: 'b', to: 'a', kind: 'combines' }],
      },
    ],
  ])('ném lỗi khi %s', (_label, raw) => {
    expect(() => parseLineage(raw)).toThrow(/lineage/);
  });
});

describe('tầng và bố cục', () => {
  const l = parseLineage(sample);

  it('gốc ở tầng 0, biến thể và game kết hợp ở tầng 1', () => {
    const levels = computeLevels(l);
    expect(levels.get('c')).toBe(0);
    expect(levels.get('e')).toBe(0);
    expect(levels.get('a')).toBe(1);
    expect(levels.get('d')).toBe(1);
  });

  it('bố cục dọc tất định, không chồng nhau, nằm trong khung', () => {
    const a = layoutLineage(l);
    expect(layoutLineage(l)).toEqual(a);
    // Một họ game: C với A, B; một họ khác: D kết hợp E và F.
    expect(a.blocks).toHaveLength(2);
    for (const b of a.blocks) {
      for (const n of b.nodes) {
        expect(n.x).toBeGreaterThanOrEqual(0);
        expect(n.y).toBeGreaterThanOrEqual(0);
        expect(n.x + n.width).toBeLessThanOrEqual(b.width);
        expect(n.y + n.height).toBeLessThanOrEqual(b.height);
      }
      for (const p of b.nodes) for (const q of b.nodes) {
        if (p === q) continue;
        const apart = p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y;
        expect(apart).toBe(true);
      }
    }
    const all = a.blocks.flatMap((b) => b.nodes);
    const at = (id: string) => all.find((n) => n.id === id)!;
    // Gốc ở trên, con ở dưới; gốc C căn giữa giữa A và B.
    expect(at('a').y).toBeGreaterThanOrEqual(at('c').y + at('c').height);
    expect(at('b').y).toBe(at('a').y);
    expect(at('c').x).toBeGreaterThan(at('a').x);
    expect(at('c').x).toBeLessThan(at('b').x);
    // Game kết hợp nằm dưới cả hai thành phần.
    expect(at('d').y).toBeGreaterThanOrEqual(at('e').y + at('e').height);
    expect(at('d').y).toBeGreaterThanOrEqual(at('f').y + at('f').height);
    expect(a.blocks.flatMap((b) => b.edges)).toHaveLength(4);
    expect(at('c').root).toBe(true);
    expect(at('d').root).toBe(false);
  });

  it('nhiều con lá thì xếp hai cột quanh một thân dọc, mỗi cạnh có vùng bấm riêng', () => {
    const kids = ['k1', 'k2', 'k3', 'k4', 'k5'];
    const lin = parseLineage({
      nodes: [{ id: 'p', name: 'P' }, ...kids.map((id) => ({ id, name: id }))],
      edges: kids.map((id) => ({ from: id, to: 'p', kind: 'variant_of' })),
    });
    const [b] = layoutLineage(lin).blocks;
    const at = (id: string) => b!.nodes.find((n) => n.id === id)!;
    expect(b!.width).toBe(2 * LAYOUT.cardWidth + LAYOUT.gapTrunk + 2 * LAYOUT.margin);
    expect(at('k1').x).toBeLessThan(at('p').x);
    expect(at('k2').x).toBeGreaterThan(at('p').x);
    expect(at('k1').y).toBe(at('k2').y);
    expect(at('k3').y).toBeGreaterThan(at('k1').y);
    const hits = new Set(b!.edges.map((e) => e.hit));
    expect(hits.size).toBe(kids.length);
    for (const e of b!.edges) {
      expect(e.path.startsWith('M')).toBe(true);
      expect(e.handle.y).toBeGreaterThan(at('p').y + at('p').height);
    }
  });
});

describe('buildOutline', () => {
  it('lồng biến thể dưới game gốc và ghi thành phần của game kết hợp', () => {
    const o = buildOutline(parseLineage(sample));
    const c = o.find((i) => i.id === 'c')!;
    expect(c.children.map((i) => i.id)).toEqual(['a', 'b']);
    const d = o.find((i) => i.id === 'd')!;
    expect(d.combines).toEqual(['Game E', 'Game F']);
    expect(o.map((i) => i.id)).not.toContain('a');
  });
});

describe('suy từ spec', () => {
  const specs = [mnk, ludo] as unknown as SpecLike[];

  it('mỗi spec là gốc, mỗi preset là biến thể', () => {
    const l = deriveFromSpecs(specs, { mnk: 'games/mnk/spec.json' });
    const presets = Object.keys(mnk.presets).length + Object.keys(ludo.presets).length;
    expect(l.nodes).toHaveLength(2 + presets);
    expect(l.edges).toHaveLength(presets);
    expect(l.edges.every((e) => e.kind === 'variant_of')).toBe(true);
    expect(l.nodes.find((n) => n.id === 'mnk')?.spec).toBe('games/mnk/spec.json');
    expect(l.nodes.find((n) => n.id === 'mnk/tictactoe')?.name).toBe('Tic-tac-toe 3×3');
  });

  it('resolveLineage dùng lineage.json khi có, ngược lại dùng spec', () => {
    expect(resolveLineage(sample, {}).source).toBe('lineage.json');
    const fromSpecs = resolveLineage(undefined, { 'games/mnk/spec.json': mnk as unknown as SpecLike });
    expect(fromSpecs.source).toBe('specs');
    expect(fromSpecs.lineage.nodes[0]?.spec).toBe('games/mnk/spec.json');
  });

  it('loadLineage chạy được với dữ liệu thật trong repo', () => {
    const { lineage } = loadLineage();
    expect(lineage.nodes.length).toBeGreaterThan(0);
    const layout = layoutLineage(lineage);
    expect(layout.blocks.flatMap((b) => b.nodes)).toHaveLength(lineage.nodes.length);
  });
});

describe('nhãn', () => {
  it('rút gọn tên preset', () => {
    expect(shortPresetName('Luật gốc: ra quân bằng 6')).toBe('Luật gốc');
    expect(shortPresetName('Mỗi người 2 ngựa, ván ngắn')).toBe('Mỗi người 2 ngựa');
  });

  it('repoPath bỏ phần tương đối', () => {
    expect(repoPath('../../../../games/mnk/spec.json')).toBe('games/mnk/spec.json');
  });
});
