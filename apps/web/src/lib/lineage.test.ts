import { describe, expect, it } from 'vitest';
import mnk from '../../../../games/mnk/spec.json';
import ludo from '../../../../games/ludo/spec.json';
import {
  computeLevels,
  deriveFromSpecs,
  layoutLineage,
  loadLineage,
  parseFamilyHash,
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

  const kids = ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7', 'k8', 'k9'];
  const star = parseLineage({
    nodes: [{ id: 'p', name: 'P' }, ...kids.map((id) => ({ id, name: id }))],
    edges: kids.map((id) => ({ from: id, to: 'p', kind: 'variant_of' })),
  });

  it.each([2, 5])('nhiều con xuống dòng theo %d cột; mỗi con một đường riêng có mũi tên', (columns) => {
    const [b] = layoutLineage(star, { columns }).blocks;
    const at = (id: string) => b!.nodes.find((n) => n.id === id)!;
    expect(b!.width).toBeLessThanOrEqual(columns * (LAYOUT.cardWidth + 60) + 2 * LAYOUT.margin);
    expect(new Set(b!.nodes.map((n) => n.y)).size).toBe(1 + Math.ceil(kids.length / columns));
    expect(at('p').x + LAYOUT.cardWidth / 2).toBeCloseTo(b!.width / 2, 0);
    expect(new Set(b!.edges.map((e) => e.path)).size).toBe(kids.length);
    expect(new Set(b!.edges.map((e) => e.path.split(' ')[0])).size).toBe(kids.length); // điểm xuất phát riêng
    for (const e of b!.edges) {
      const child = at(e.from);
      expect(e.arrow).toContain(`L${child.x + child.width / 2} ${child.y}`);
    }
  });

  /** Các đoạn thẳng của một đường `M… H… V…`. */
  const segments = (d: string) => {
    let [x, y] = [0, 0];
    const out: [number, number, number, number][] = [];
    for (const part of d.match(/[MHV][^MHV]+/g) ?? []) {
      const v = part.slice(1).trim().split(' ').map(Number);
      const [nx, ny] = part[0] === 'M' ? [v[0]!, v[1]!] : part[0] === 'H' ? [v[0]!, y] : [x, v[0]!];
      if (part[0] !== 'M') out.push([x, y, nx, ny]);
      [x, y] = [nx, ny];
    }
    return out;
  };

  it.each([2, 3, 5])('dữ liệu thật, %d cột: không đường nào chui qua thẻ, thẻ không chồng nhau', (columns) => {
    const { lineage } = loadLineage();
    for (const b of layoutLineage(lineage, { columns }).blocks) {
      for (const p of b.nodes) for (const q of b.nodes) {
        if (p !== q) expect(p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y).toBe(true);
      }
      for (const e of b.edges) {
        for (const [x1, y1, x2, y2] of segments(e.path)) {
          expect(Math.min(x1, x2)).toBeGreaterThanOrEqual(0);
          expect(Math.max(x1, x2)).toBeLessThanOrEqual(b.width);
          expect(Math.max(y1, y2)).toBeLessThanOrEqual(b.height);
          const through = b.nodes.filter(
            (n) => Math.max(x1, x2) > n.x && Math.min(x1, x2) < n.x + n.width && Math.max(y1, y2) > n.y && Math.min(y1, y2) < n.y + n.height,
          );
          expect(through.map((n) => n.id), `${e.from} → ${e.to} (${b.id})`).toEqual([]);
        }
      }
    }
  });

  it('cạnh related: không tính tầng, không mũi tên, gộp hai họ; khối chơi được xếp trước', () => {
    const l = parseLineage({
      nodes: [
        { id: 'lone', name: 'L', kind: 'family' },
        { id: 'h', name: 'H', kind: 'game' },
        { id: 'c', name: 'C', kind: 'family' },
        { id: 'g', name: 'G', kind: 'game' },
      ],
      edges: [
        { from: 'h', to: 'c', kind: 'related', note: 'n' },
        { from: 'c', to: 'h', kind: 'related' },
      ],
    });
    expect(l.edges).toHaveLength(1);
    expect(computeLevels(l).get('h')).toBe(0);
    const { blocks } = layoutLineage(l, { playable: new Set(['g']) });
    expect(blocks.map((b) => b.primary)).toEqual(['g', 'h', 'lone']);
    expect(blocks[1]!.edges[0]!.arrow).toBeUndefined();
  });
});

describe('cạnh related giữa hai họ đã hình thành', () => {
  it('không gộp hai khối và không được vẽ', () => {
    const l = parseLineage({
      nodes: ['a', 'a1', 'b', 'b1'].map((id) => ({ id, name: id, kind: 'game' })),
      edges: [
        { from: 'a1', to: 'a', kind: 'variant_of' },
        { from: 'b1', to: 'b', kind: 'variant_of' },
        { from: 'b', to: 'a', kind: 'related' },
      ],
    });
    const { blocks } = layoutLineage(l);
    expect(blocks.map((x) => x.nodes.length)).toEqual([2, 2]);
    expect(blocks.flatMap((x) => x.edges).map((e) => e.kind)).toEqual(['variant_of', 'variant_of']);
  });
});

describe('nút đại diện của họ', () => {
  it('là game đầu tiên tính từ gốc', () => {
    const lin = parseLineage({
      nodes: [
        { id: 'fam', name: 'Họ', kind: 'family' },
        { id: 'g', name: 'G', kind: 'game' },
        { id: 'g-v', name: 'V', kind: 'variant' },
        { id: 'g/p1', name: 'P1', kind: 'preset', preset: 'p1' },
        { id: 'g/p2', name: 'P2', kind: 'preset', preset: 'p2' },
      ],
      edges: [
        { from: 'g', to: 'fam', kind: 'variant_of' },
        { from: 'g-v', to: 'g', kind: 'variant_of' },
        { from: 'g/p1', to: 'g', kind: 'variant_of' },
        { from: 'g/p2', to: 'g', kind: 'variant_of' },
      ],
    });
    const [b] = layoutLineage(lin).blocks;
    expect(b!.id).toBe('fam');
    expect(b!.primary).toBe('g');
  });

  it('không có game nào thì dùng gốc', () => {
    const [b] = layoutLineage(parseLineage({ nodes: [{ id: 'x', name: 'X', kind: 'family' }], edges: [] })).blocks;
    expect(b!.primary).toBe('x');
  });

  it('dữ liệu thật: mỗi họ có khoá riêng (mnk, ludo, harvest)', () => {
    const { lineage } = loadLineage();
    const keys = layoutLineage(lineage).blocks.map((b) => b.primary);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(expect.arrayContaining(['mnk', 'ludo']));
  });
});

describe('hash họ đang xem', () => {
  const familyOf = new Map([
    ['mnk', 'mnk'],
    ['mnk/tictactoe', 'mnk'],
    ['n-in-a-row', 'mnk'],
    ['ludo', 'ludo'],
    ['ludo/ra-quan-1-6', 'ludo'],
  ]);

  it('nhận id họ hoặc id một nút trong họ, bỏ khoá lạ', () => {
    expect(parseFamilyHash('#mnk', familyOf)).toBe('mnk');
    expect(parseFamilyHash('#ludo%2Fra-quan-1-6', familyOf)).toBe('ludo');
    expect(parseFamilyHash('#x,n-in-a-row,ludo', familyOf)).toBe('mnk');
    expect(parseFamilyHash('', familyOf)).toBeNull();
    expect(parseFamilyHash('#%E0%A4%A', familyOf)).toBeNull();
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
