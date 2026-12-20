import { describe, expect, it } from 'vitest';
import mnk from '../../../../games/mnk/spec.json';
import ludo from '../../../../games/ludo/spec.json';
import harvest from '../../../../games/harvest/spec.json';
import mnkExact from '../../../../games/mnk/variants/mnk-exact.json';
import mnkNoDiagonal from '../../../../games/mnk/variants/mnk-no-diagonal.json';
import mnkMisere from '../../../../games/mnk/variants/mnk-misere.json';
import ludoNoCapture from '../../../../games/ludo/variants/ludo-no-capture.json';
import ludoRetreat from '../../../../games/ludo/variants/ludo-retreat.json';
import harvestCalm from '../../../../games/harvest/variants/harvest-calm.json';
import { loadLineage, parseLineage } from './lineage';
import {
  buildLineageView,
  describeDiff,
  describeExpr,
  describePresetChanges,
  edgeKey,
  loadLineageView,
  paramLabel,
  pointerSegments,
  resolvePointer,
  thumbFromSpec,
  type DiffDoc,
  type SpecDoc,
} from './lineageDetails';

const MNK = mnk as unknown as SpecDoc;
const LUDO = ludo as unknown as SpecDoc;
const HARVEST = harvest as unknown as SpecDoc;

describe('JSON Pointer có @id', () => {
  it('chọn phần tử mảng theo id hoặc name', () => {
    expect(pointerSegments('/a~1b/@x/0')).toEqual(['a/b', '@x', '0']);
    const action = resolvePointer(MNK, ['actions', '@place']) as { id: string };
    expect(action.id).toBe('place');
    const dir = resolvePointer(MNK, pointerSegments('/components/board/grid/directions/@se')) as { dr: number };
    expect(dir.dr).toBe(1);
    expect(resolvePointer(MNK, ['actions', '@nope'])).toBeUndefined();
  });
});

describe('khác biệt của preset', () => {
  it('liệt kê tham số đổi so với mặc định', () => {
    expect(describePresetChanges(MNK, 'tictactoe')).toEqual([
      { label: 'Số hàng', parent: '15', child: '3' },
      { label: 'Số cột', parent: '15', child: '3' },
      { label: 'Số quân liền nhau để thắng', parent: '5', child: '3' },
    ]);
    expect(describePresetChanges(MNK, 'gomoku-freestyle')).toEqual([]);
  });

  it('tham số dạng cờ hiển thị Có/Không, nhãn bỏ tiền tố "1:"', () => {
    const rows = describePresetChanges(LUDO, 'ra-quan-1-6');
    expect(rows).toEqual([{ label: 'Tung được 1 cũng được ra quân (ngoài 6)', parent: 'Không', child: 'Có' }]);
    const exact = LUDO.parameters!.find((p) => p.name === 'exact_finish')!;
    expect(paramLabel(exact)).toBe('Phải tung đúng số bước để vào đích');
  });
});

describe('dịch spec-diff sang câu tiếng Việt', () => {
  it('bỏ hướng chéo', () => {
    const s = describeDiff(mnkNoDiagonal as DiffDoc, MNK);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatch(/^Bỏ hướng chéo xuống phải/);
    expect(s[1]).toMatch(/^Bỏ hướng chéo xuống trái/);
  });

  it('bỏ hiệu ứng đá quân, gọi đúng tên hành động', () => {
    const s = describeDiff(ludoNoCapture as DiffDoc, LUDO);
    expect(s[0]).toBe('Bỏ hiệu ứng đá quân khỏi hành động “Ra một ngựa từ chuồng lên ô xuất quân”.');
  });

  it('thêm hành động mới và cho phép ở một bước của lượt', () => {
    const s = describeDiff(ludoRetreat as DiffDoc, LUDO);
    expect(s.some((x) => x.startsWith('Cho phép hành động “Lùi một ngựa'))).toBe(true);
    expect(s.some((x) => x.startsWith('Thêm hành động mới'))).toBe(true);
  });

  it('đổi kết quả (misère) và bỏ qua phép test', () => {
    const s = describeDiff(mnkMisere as DiffDoc, MNK);
    expect(s).toHaveLength(1);
    expect(s[0]).toContain('người vừa đi thắng');
    expect(s[0]).toContain('đối thủ của người vừa đi');
  });

  it('đổi điều kiện kết thúc: trước và sau', () => {
    const [s] = describeDiff(mnkExact as DiffDoc, MNK);
    expect(s).toBe('Đổi điều kiện kết thúc ván thứ 1: “người vừa đi có k quân liền nhau” thành “người vừa đi có đúng k quân liền nhau (dài hơn không tính)”.');
  });

  it('đổi và bỏ nhánh của sự kiện ngẫu nhiên', () => {
    const s = describeDiff(harvestCalm as DiffDoc, HARVEST);
    expect(s[0]).toContain('“roll = 5” thành “roll ≥ 5”');
    expect(s[1]).toContain('Bỏ nhánh “khi roll = 6”');
  });

  it('phép lạ vẫn ra câu chung', () => {
    const diff: DiffDoc = { id: 'x', name: 'X', base: 'mnk', ops: [{ op: 'replace', path: '/scoring/win', value: 2 }] };
    expect(describeDiff(diff, MNK)).toEqual(['Đổi /scoring/win: 2.']);
  });

  it('biểu thức: phép tính dùng tên tham số ngắn', () => {
    const e = { compare: { left: { add: [{ mul: [2, { arg: 'cell' }] }, 1] }, op: 'eq', right: { mul: [{ param: 'm' }, { param: 'n' }] } } };
    expect(describeExpr(e, MNK)).toBe('(2 × cell) + 1 = m × n');
    expect(describeExpr({ compare: { left: 'move_count', op: 'gt', right: 0 } })).toBe('số nước đã đi > 0');
  });
});

describe('hình đại diện sinh từ spec', () => {
  it('caro: cỡ bàn và độ dài chuỗi theo tham số', () => {
    expect(thumbFromSpec(MNK, { m: 3, n: 3, k: 3 })).toEqual({ kind: 'grid', rows: 3, cols: 3, line: 3 });
    expect(thumbFromSpec(MNK, { m: 19, n: 19, k: 5 })).toEqual({ kind: 'grid', rows: 19, cols: 19, line: 5 });
  });
  it('cá ngựa: số người theo đường đua, số ngựa theo tham số', () => {
    expect(thumbFromSpec(LUDO, { pieces: 2 })).toEqual({ kind: 'race', seats: 4, pieces: 2 });
  });
  it('mùa vụ: xúc xắc kèm ngưỡng điểm thắng', () => {
    expect(thumbFromSpec(HARVEST, { target: 7 })).toEqual({ kind: 'dice', badge: 7 });
  });
});

describe('chi tiết nút và cạnh với dữ liệu thật', () => {
  const { lineage } = loadLineage();
  const guides = [{ id: 'mnk', title: 'Cờ caro m,n,k', summary: 'Tóm tắt caro' }];
  const view = loadLineageView(lineage, guides, ['mnk', 'ludo']);

  it('mỗi nút và mỗi cạnh đều có chi tiết', () => {
    expect(Object.keys(view.nodes).sort()).toEqual(lineage.nodes.map((n) => n.id).sort());
    expect(Object.keys(view.edges)).toHaveLength(lineage.edges.length);
    for (const e of lineage.edges) {
      const d = view.edges[edgeKey(e)]!;
      expect(d.note || d.changes.length || d.params.length || d.empty).toBeTruthy();
    }
  });

  it('game gốc: tóm tắt từ trang hướng dẫn, liên kết hướng dẫn và chơi', () => {
    const d = view.nodes['mnk']!;
    expect(d.summary).toBe('Tóm tắt caro');
    expect(d.links.map((l) => l.href)).toEqual(['/guide/mnk', '/play?game=mnk']);
    expect(d.facts.find((f) => f.label === 'Bàn')?.value).toBe('Lưới 15 × 15 ô');
  });

  it('biến thể cấu trúc: không có liên kết chơi, có rule_text và hình của game gốc kèm dấu hiệu', () => {
    const d = view.nodes['mnk-gravity']!;
    expect(d.links.some((l) => l.href.startsWith('/play'))).toBe(false);
    expect(d.ruleText).toMatch(/trọng lực/);
    expect(d.thumb).toMatchObject({ kind: 'grid', mark: 'gravity' });
  });

  it('cạnh preset: bảng tham số; cạnh biến thể: câu thay đổi và rule_text; cạnh họ game: ghi chú quan hệ', () => {
    const preset = view.edges[edgeKey({ from: 'mnk/tictactoe', to: 'mnk', kind: 'variant_of' })]!;
    expect(preset.params.map((p) => p.child)).toEqual(['3', '3', '3']);
    const variant = view.edges[edgeKey({ from: 'ludo-no-capture', to: 'ludo', kind: 'variant_of' })]!;
    expect(variant.changes).toHaveLength(2);
    expect(variant.ruleText).toBeTruthy();
    const family = view.edges[edgeKey({ from: 'mnk', to: 'n-in-a-row', kind: 'variant_of' })]!;
    expect(family.note).toMatch(/tic-tac-toe/);
  });

  it('họ game mượn hình của game con, vẽ kiểu họ game', () => {
    expect(view.nodes['n-in-a-row']!.thumb).toMatchObject({ kind: 'grid', family: true });
    expect(view.nodes['pachisi']!.thumb).toMatchObject({ kind: 'race', family: true, mark: 'cowrie' });
  });

  it('suy không cần lineage.json: preset không có đường dẫn spec vẫn lấy spec của cha', () => {
    const l = parseLineage({
      nodes: [
        { id: 'mnk', name: 'Caro', kind: 'game', spec: 'games/mnk/spec.json' },
        { id: 'mnk/tictactoe', name: 'TTT', kind: 'preset', preset: 'tictactoe' },
      ],
      edges: [{ from: 'mnk/tictactoe', to: 'mnk', kind: 'variant_of' }],
    });
    const v = buildLineageView(l, { specs: { mnk: MNK }, diffs: {}, refs: {}, guides: [], playable: [] });
    expect(v.nodes['mnk/tictactoe']!.thumb).toEqual({ kind: 'grid', rows: 3, cols: 3, line: 3 });
  });
});
