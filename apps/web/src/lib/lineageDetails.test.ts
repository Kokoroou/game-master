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
import lineageJson from '../../../../games/lineage.json';
import familiesJson from '../../../../games/families.json';
import { NODE_NAMES, NODE_NOTES_EN, RELATED_NOTES_EN, relatedKey } from '../i18n/lineage';
import { GAME_IDS } from '../engine/specs';
import { loadLineage, parseLineage } from './lineage';
import {
  buildLineageView,
  describeDiff,
  describeExpr,
  describePresetChanges,
  edgeKey,
  isPlayableNode,
  loadDetailSources,
  loadLineageView,
  localizeLineage,
  nodeName,
  paramLabel,
  pickGuides,
  playTargetOf,
  textCtx,
  pointerSegments,
  resolvePointer,
  safeLinks,
  stripBasePrefix,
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
  // Trang hướng dẫn ánh xạ sang game bằng trường `game` (slug trang có thể khác id engine).
  const guides = [
    { id: 'caro', title: 'Cờ caro', summary: 'Tóm tắt caro', game: 'mnk' },
    { id: 'ludo', title: 'Cờ cá ngựa', summary: 'Tóm tắt cá ngựa' },
  ];
  const view = loadLineageView(lineage, guides, ['mnk', 'ludo']);

  it('chỉ nút có nút Chơi mới hiện màu; họ game và game chưa thi công hiện xám', () => {
    const colored = lineage.nodes.filter((n) => isPlayableNode(view.nodes[n.id]));
    expect(colored.length).toBeGreaterThan(0);
    for (const n of colored) expect(view.nodes[n.id]!.play?.href).toMatch(/\/play/);
    for (const n of lineage.nodes.filter((x) => x.kind === 'family')) expect(isPlayableNode(view.nodes[n.id])).toBe(false);
    expect(isPlayableNode(view.nodes['harvest'])).toBe(false);
    expect(isPlayableNode(view.nodes['mnk'])).toBe(true);
    expect(isPlayableNode(undefined)).toBe(false);
  });

  it('mỗi nút và mỗi cạnh đều có chi tiết', () => {
    expect(Object.keys(view.nodes).sort()).toEqual(lineage.nodes.map((n) => n.id).sort());
    expect(Object.keys(view.edges)).toHaveLength(lineage.edges.length);
    for (const e of lineage.edges) {
      const d = view.edges[edgeKey(e)]!;
      expect(d.note || d.changes.length || d.params.length || d.empty).toBeTruthy();
    }
  });

  it('game gốc: tên thông dụng, tóm tắt từ trang hướng dẫn, liên kết luật đầy đủ và chơi', () => {
    const d = view.nodes['mnk']!;
    expect(d.name).toBe('Cờ caro');
    expect(d.summary).toBe('Tóm tắt caro');
    expect(d.guide).toEqual({ href: '/guide/caro', label: 'Đọc luật đầy đủ', own: true });
    expect(d.play).toEqual({ href: '/play?game=mnk', label: 'Cờ caro' });
    expect(d.facts.find((f) => f.label === 'Bàn')?.value).toBe('Lưới 15 × 15 ô');
    expect(view.nodes['ludo']!.guide?.href).toBe('/guide/ludo');
  });

  it('preset của game chơi được: link chơi chọn sẵn preset; nút con trỏ về luật của game gốc', () => {
    const d = view.nodes['mnk/tictactoe']!;
    expect(d.play?.href).toBe('/play?game=mnk&rule=mnk01');
    expect(d.guide).toEqual({ href: '/guide/caro', label: 'Luật Cờ caro', own: false });
    expect(view.nodes['ludo/nhanh-2-ngua']!.play?.href).toBe('/play?game=ludo&rule=ludo05');
  });

  it('biến thể cấu trúc: nút chơi xám (không có href), có rule_text và hình của game gốc kèm dấu hiệu', () => {
    const d = view.nodes['mnk-gravity']!;
    expect(d.play).toEqual({ label: 'Caro thả quân (trọng lực)' });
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

describe('nút Chơi suy từ dữ liệu', () => {
  const { lineage } = loadLineage();
  const src = loadDetailSources([], [...GAME_IDS]);

  it('mọi nút: game/preset chơi được có link đúng, biến thể và game chưa có giao diện thì xám, họ game không có nút', () => {
    for (const n of lineage.nodes) {
      const t = playTargetOf(n, lineage, src);
      const game = n.id.split('/')[0]!;
      if (n.kind === 'family') expect(t, n.id).toBeUndefined();
      else if (n.kind === 'variant') expect(t, n.id).toEqual((GAME_IDS as readonly string[]).includes(n.id) ? { game: n.id } : null);
      else if (!(GAME_IDS as readonly string[]).includes(game)) expect(t, n.id).toBeNull();
      else if (n.kind === 'game') expect(t, n.id).toEqual({ game: n.id });
      else expect(t, n.id).toEqual({ game, rule: n.preset });
    }
    expect(playTargetOf(lineage.nodes.find((n) => n.id === 'harvest/nhanh')!, lineage, src)).toEqual({ game: 'harvest', rule: 'nhanh' });
    expect(playTargetOf(lineage.nodes.find((n) => n.id === 'harvest')!, lineage, src)).toEqual({ game: 'harvest' });
    expect(playTargetOf(lineage.nodes.find((n) => n.id === 'mnk-gravity')!, lineage, src)).toEqual({ game: 'mnk-gravity' });
    expect(playTargetOf(lineage.nodes.find((n) => n.id === 'mnk-exact')!, lineage, src)).toBeNull();
  });

  it('preset không có trong spec thì xám', () => {
    const l = parseLineage({
      nodes: [
        { id: 'mnk', name: 'Caro', kind: 'game', spec: 'games/mnk/spec.json' },
        { id: 'mnk/khong-co', name: 'Không có', kind: 'preset', spec: 'games/mnk/spec.json', preset: 'khong-co' },
      ],
      edges: [{ from: 'mnk/khong-co', to: 'mnk', kind: 'variant_of' }],
    });
    expect(playTargetOf(l.nodes[1]!, l, src)).toBeNull();
    const v = buildLineageView(l, { ...src, guides: [] });
    expect(v.nodes['mnk/khong-co']!.play).toEqual({ label: 'Không có' });
  });

  it('bản tiếng Anh: link chơi có tiền tố /en', () => {
    const v = buildLineageView(lineage, src, 'en');
    expect(v.nodes['mnk']!.play?.href).toBe('/en/play?game=mnk');
    expect(v.nodes['ludo/ra-quan-1-6']!.play?.href).toBe('/en/play?game=ludo&rule=ludo03');
    expect(v.nodes['ludo-retreat']!.play?.href).toBeUndefined();
  });
});

describe('song ngữ', () => {
  const { lineage } = loadLineage();

  it('mọi nút trong games/lineage.json và families.json có tên tiếng Anh', () => {
    const ids = [...lineageJson.nodes.map((n) => n.id), ...familiesJson.families.map((f) => f.id)];
    const missing = ids.filter((id) => !NODE_NAMES[id]?.en);
    expect(missing).toEqual([]);
  });

  it('mọi ghi chú trong dữ liệu có bản dịch tiếng Anh', () => {
    const withNote = [...lineageJson.nodes, ...familiesJson.families].filter((n) => 'note' in n && n.note).map((n) => n.id);
    expect(withNote.filter((id) => !NODE_NOTES_EN[id])).toEqual([]);
    const related = lineage.edges.filter((e) => e.kind === 'related' && e.note);
    expect(related.filter((e) => !RELATED_NOTES_EN[relatedKey(e.from, e.to)])).toEqual([]);
  });

  it('tên thông dụng thay tên trong dữ liệu; nút chưa có bản dịch rơi về tên gốc tiếng Việt', () => {
    expect(nodeName('mnk', 'Cờ caro m,n,k', 'vi')).toBe('Cờ caro');
    expect(nodeName('mnk', 'Cờ caro m,n,k', 'en')).toBe('Caro (Gomoku)');
    const ctx = textCtx('en');
    expect(nodeName('chua-co', 'Game mới', 'en', ctx)).toBe('Game mới');
    expect([...ctx.fallback]).toEqual(['Game mới']);
    const l = localizeLineage(parseLineage({ nodes: [{ id: 'chua-co', name: 'Game mới', note: 'Ghi chú' }], edges: [] }), 'en', ctx);
    expect(l.nodes[0]).toMatchObject({ name: 'Game mới', note: 'Ghi chú' });
    expect(ctx.fallback.has('Ghi chú')).toBe(true);
  });

  it('bản tiếng Anh dịch đủ mọi chuỗi từ dữ liệu hiện có (không còn chuỗi tiếng Việt rơi về)', () => {
    const guides = [{ id: 'caro', title: 'Caro', summary: 'Caro summary', game: 'mnk', lang: 'en' as const }];
    const v = loadLineageView(lineage, guides, [...GAME_IDS], 'en');
    expect(v.fallback).toEqual([]);
    // Liên kết ngoài giữ tiêu đề gốc của trang đích (có `lang` riêng), không tính.
    const all = JSON.stringify(v, (k, x) => (k === 'links' ? undefined : (x as unknown)));
    // Không còn chữ cái tiếng Việt có dấu đặc trưng trong toàn bộ view tiếng Anh.
    expect(all).not.toMatch(/[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđơư]/i);
  });

  it('bản tiếng Anh: nhãn, câu tự sinh và liên kết luật đầy đủ', () => {
    const guides = [{ id: 'caro', title: 'Caro', summary: 'Caro summary', game: 'mnk', lang: 'en' as const }];
    const v = loadLineageView(lineage, guides, [...GAME_IDS], 'en');
    const mnkNode = v.nodes['mnk']!;
    expect(mnkNode.name).toBe('Caro (Gomoku)');
    expect(mnkNode.kind).toBe('Base rules');
    expect(mnkNode.guide).toEqual({ href: '/en/guide/caro', label: 'Read the full rules', own: true });
    expect(mnkNode.facts.find((f) => f.label === 'Board')?.value).toBe('15 × 15 grid');
    expect(mnkNode.facts.find((f) => f.label === 'Belongs to')?.value).toBe('N-in-a-row games');
    const ludoNode = v.nodes['ludo']!;
    expect(ludoNode.facts.map((f) => f.label)).toEqual(['Belongs to', 'Players', 'Board', 'Pieces', 'Dice']);
    expect(ludoNode.facts.find((f) => f.label === 'Pieces')?.value).toBe('4 horses per player');
    const exact = v.edges[edgeKey({ from: 'mnk-exact', to: 'mnk', kind: 'variant_of' })]!;
    expect(exact.relation).toBe('Rule variant of');
    expect(exact.changes[0]).toBe(
      'Change end condition #1: “the player who just moved has k in a row” becomes “the player who just moved has exactly k in a row (longer lines do not count)”.',
    );
    const ttt = v.edges[edgeKey({ from: 'mnk/tictactoe', to: 'mnk', kind: 'variant_of' })]!;
    expect(ttt.params[0]).toEqual({ label: 'Rows', parent: '15', child: '3' });
    const noCap = describeDiff(ludoNoCapture as DiffDoc, LUDO, textCtx('en'));
    expect(noCap[0]).toBe('Remove the capture effect from the action “Bring a horse out of the yard onto the start square”.');
  });

  it('trang hướng dẫn chưa có bản tiếng Anh: dùng bản tiếng Việt và đánh dấu để gắn lang="vi"', () => {
    const v = loadLineageView(lineage, [{ id: 'caro', title: 'Cờ caro', summary: 'Tóm tắt', game: 'mnk', lang: 'vi' }], ['mnk'], 'en');
    expect(v.nodes['mnk']!.summary).toBe('Tóm tắt');
    expect(v.fallback).toContain('Tóm tắt');
  });
});

describe('chọn trang hướng dẫn theo ngôn ngữ', () => {
  const e = (id: string, data: Record<string, string> = {}) => ({ id, data: { title: id, summary: '', ...data } });

  it('id có tiền tố ngôn ngữ', () => {
    const entries = [e('vi/caro', { game: 'mnk' }), e('en/caro', { game: 'mnk' }), e('vi/ludo', { game: 'ludo' })];
    expect(pickGuides(entries, 'vi').map((g) => [g.id, g.game, g.lang])).toEqual([
      ['caro', 'mnk', 'vi'],
      ['ludo', 'ludo', 'vi'],
    ]);
    expect(pickGuides(entries, 'en').map((g) => [g.id, g.title, g.lang])).toEqual([
      ['caro', 'en/caro', 'en'],
      ['ludo', 'vi/ludo', 'vi'],
    ]);
  });

  it('id không có tiền tố, bỏ trang "soon"', () => {
    const entries = [e('caro', { game: 'mnk' }), e('ludo'), e('sap-co', { status: 'soon' })];
    expect(pickGuides(entries, 'vi').map((g) => g.id)).toEqual(['caro', 'ludo']);
    expect(pickGuides(entries, 'en').every((g) => g.lang === 'vi')).toBe(true);
  });
});

describe('tên không lặp "Như luật gốc", liên kết ngoài, cạnh liên quan', () => {
  const { lineage } = loadLineage();

  it('bỏ tiền tố "Như luật gốc"/"Same as base" khỏi tên', () => {
    expect(stripBasePrefix('Như luật gốc nhưng dư bước vẫn vào đích')).toBe('Dư bước vẫn vào đích');
    expect(stripBasePrefix('Same as base, but with safe squares')).toBe('With safe squares');
    expect(stripBasePrefix('Luật chuẩn')).toBe('Luật chuẩn');
    for (const locale of ['vi', 'en'] as const) {
      const v = loadLineageView(lineage, [], [...GAME_IDS], locale);
      for (const n of Object.values(v.nodes)) {
        for (const text of [n.name, ...n.presets]) expect(text).not.toMatch(/^(như luật gốc|same as base|like the original)/i);
      }
    }
  });

  it('chỉ giữ liên kết https', () => {
    const ok = { title: 'T', url: 'https://example.org/x', lang: 'en' };
    expect(safeLinks([ok, { ...ok, url: 'http://example.org' }, { ...ok, url: 'javascript:alert(1)' }, { ...ok, url: 'x' }])).toEqual([ok]);
    expect(safeLinks(undefined)).toEqual([]);
  });

  it('chọn liên kết theo ngôn ngữ, thiếu bản Việt thì dùng tiếng Anh', () => {
    const en = { title: 'Go', url: 'https://en.wikipedia.org/wiki/Go_(game)', lang: 'en' };
    const vi = { title: 'Cờ vây', url: 'https://vi.wikipedia.org/wiki/Go' };
    const only = { title: 'Ludo', url: 'https://en.wikipedia.org/wiki/Ludo', lang: 'en' };
    expect(safeLinks([{ ...en, vi }, only], 'vi')).toEqual([{ ...vi, lang: 'vi' }, only]);
    expect(safeLinks([{ ...en, vi }, only], 'en')).toEqual([en, only]);
  });

  it('cạnh related: không đổi cha/con, panel có ghi chú', () => {
    const l = parseLineage({
      nodes: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
      edges: [{ from: 'a', to: 'b', kind: 'related', note: 'giống nhau' }],
    });
    const v = buildLineageView(l, { specs: {}, diffs: {}, refs: {}, guides: [], playable: [], links: {} });
    expect(v.edges[edgeKey(l.edges[0]!)]).toMatchObject({ relation: 'Liên quan với', note: 'giống nhau' });
    expect(v.nodes['a']!.facts).toEqual([]);
  });
});

describe('game bàn cờ có luật (Cờ Mill, Cờ lật, Cờ đam)', () => {
  it('hình đại diện vẽ riêng, có nút Chơi, không ghi "liền nhau" khi luật không xét xếp hàng', async () => {
    const lineage = (await import('../../../../games/lineage.json')).default as unknown as Lineage;
    const { GAME_IDS } = await import('../engine/specs');
    const v = loadLineageView(lineage, [], [...GAME_IDS]);
    for (const id of ['nine-mens-morris', 'reversi', 'draughts'] as const) {
      expect(v.nodes[id]!.thumb).toEqual({ kind: 'glyph', glyph: id });
      expect(JSON.stringify(v.nodes[id]!.facts)).not.toContain('liền nhau');
    }
    expect(v.nodes['reversi/6x6']!.thumb).toEqual({ kind: 'glyph', glyph: 'reversi' });
    expect(v.nodes['go']!.thumb).toMatchObject({ kind: 'glyph', family: true });
  });
});
