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
  wrapLabel,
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

  it('bố cục tất định, không chồng nhau, nằm trong khung', () => {
    const a = layoutLineage(l);
    expect(layoutLineage(l)).toEqual(a);
    for (const n of a.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x + n.width).toBeLessThanOrEqual(a.width);
      expect(n.y + n.height).toBeLessThanOrEqual(a.height);
    }
    for (const level of [0, 1]) {
      const col = a.nodes.filter((n) => n.level === level).sort((p, q) => p.y - q.y);
      for (let i = 1; i < col.length; i++) expect(col[i]!.y).toBeGreaterThanOrEqual(col[i - 1]!.y + col[i - 1]!.height);
    }
    // Gốc ở cột trái, biến thể ở cột phải; game gốc C nằm giữa hai biến thể A và B.
    const at = (id: string) => a.nodes.find((n) => n.id === id)!;
    expect(at('a').x).toBeGreaterThan(at('c').x + at('c').width);
    expect(at('c').y).toBeGreaterThan(at('a').y);
    expect(at('c').y).toBeLessThan(at('b').y);
    expect(a.edges).toHaveLength(4);
    expect(a.nodes.find((n) => n.id === 'c')?.root).toBe(true);
    expect(a.nodes.find((n) => n.id === 'd')?.root).toBe(false);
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
    expect(() => layoutLineage(lineage)).not.toThrow();
  });
});

describe('nhãn', () => {
  it('rút gọn tên preset', () => {
    expect(shortPresetName('Luật gốc: ra quân bằng 6')).toBe('Luật gốc');
    expect(shortPresetName('Mỗi người 2 ngựa, ván ngắn')).toBe('Mỗi người 2 ngựa');
  });

  it('chia tối đa 3 dòng, cắt bằng dấu chấm lửng', () => {
    const lines = wrapLabel('Như luật gốc nhưng dư bước vẫn vào đích và còn dài hơn nữa, rất rất dài hơn nữa', 200);
    expect(lines.length).toBe(3);
    expect(lines.at(-1)?.endsWith('…')).toBe(true);
    expect(wrapLabel('Ngắn', 200)).toEqual(['Ngắn']);
  });

  it('repoPath bỏ phần tương đối', () => {
    expect(repoPath('../../../../games/mnk/spec.json')).toBe('games/mnk/spec.json');
  });
});
