// Phả hệ game: game nào là biến thể của game nào, game nào kết hợp từ những game nào.
// Nguồn chính là `games/lineage.json` (do engine sinh). Khi file chưa có, dữ liệu được suy từ các
// `games/*/spec.json`: mỗi spec là một game gốc, mỗi preset của spec là một biến thể của nó.
// Mọi thứ chạy lúc build (Astro), không fetch lúc chạy.

/** `related`: liên hệ không phân cấp giữa hai nút bất kỳ (không tính tầng, không tính cha/con). */
export type EdgeKind = 'variant_of' | 'combines' | 'related';

/**
 * Loại nút (theo `games/lineage.json`): `game` có spec riêng, `variant` là spec-diff trên một game,
 * `preset` là cấu hình tham số dựng sẵn của spec, `family` là họ game/game lịch sử chưa có spec.
 */
export type NodeKind = 'game' | 'variant' | 'preset' | 'family';

export interface LineageNode {
  id: string;
  name: string;
  /** Loại nút (tuỳ chọn; dữ liệu cũ không có). */
  kind?: NodeKind;
  /** Đường dẫn tới spec trong repo (tuỳ chọn), ví dụ `games/mnk/spec.json`. */
  spec?: string;
  /** Khoá preset trong spec khi `kind` là `preset`. */
  preset?: string;
  /** Mô tả ngắn (tuỳ chọn). */
  description?: string;
  /** Ghi chú quan hệ với game cha (`relation_note` của spec/diff, hoặc ghi chú của họ game). */
  note?: string;
}

/** `from` là con (biến thể) hoặc game kết hợp; `to` là cha hoặc thành phần. Cạnh `related` không có chiều. */
export interface LineageEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  /** Ghi chú của cạnh `related` (tiếng Việt). */
  note?: string;
}

export interface Lineage {
  nodes: LineageNode[];
  edges: LineageEdge[];
}

export type LineageSource = 'lineage.json' | 'specs';

const KINDS: readonly EdgeKind[] = ['variant_of', 'combines', 'related'];
const NODE_KINDS: readonly NodeKind[] = ['game', 'variant', 'preset', 'family'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Kiểm và chuẩn hoá dữ liệu phả hệ. Ném lỗi (làm build thất bại) khi dữ liệu sai: id trùng, cạnh trỏ
 * tới nút không có, kiểu cạnh lạ, tự trỏ vào mình, hoặc có chu trình.
 */
export function parseLineage(raw: unknown): Lineage {
  if (!isRecord(raw) || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) {
    throw new Error('lineage: cần đối tượng { nodes: [...], edges: [...] }');
  }
  const nodes: LineageNode[] = [];
  const ids = new Set<string>();
  for (const n of raw.nodes) {
    if (!isRecord(n) || typeof n.id !== 'string' || n.id === '' || typeof n.name !== 'string') {
      throw new Error(`lineage: nút không hợp lệ: ${JSON.stringify(n)}`);
    }
    if (ids.has(n.id)) throw new Error(`lineage: id nút bị trùng: ${n.id}`);
    ids.add(n.id);
    const node: LineageNode = { id: n.id, name: n.name };
    if (n.kind !== undefined) {
      if (!NODE_KINDS.includes(n.kind as NodeKind)) throw new Error(`lineage: loại nút lạ: ${String(n.kind)} (${n.id})`);
      node.kind = n.kind as NodeKind;
    }
    if (typeof n.spec === 'string') node.spec = n.spec;
    if (typeof n.preset === 'string') node.preset = n.preset;
    if (typeof n.description === 'string') node.description = n.description;
    if (typeof n.note === 'string' && n.note !== '') node.note = n.note;
    if (node.kind === 'preset' && !node.preset) throw new Error(`lineage: preset ${n.id} thiếu khoá "preset"`);
    nodes.push(node);
  }
  const edges: LineageEdge[] = [];
  const seen = new Set<string>();
  for (const e of raw.edges) {
    if (!isRecord(e) || typeof e.from !== 'string' || typeof e.to !== 'string') {
      throw new Error(`lineage: cạnh không hợp lệ: ${JSON.stringify(e)}`);
    }
    if (!KINDS.includes(e.kind as EdgeKind)) throw new Error(`lineage: kiểu cạnh lạ: ${String(e.kind)}`);
    if (!ids.has(e.from) || !ids.has(e.to)) {
      throw new Error(`lineage: cạnh ${e.from} → ${e.to} trỏ tới nút không có`);
    }
    if (e.from === e.to) throw new Error(`lineage: nút ${e.from} trỏ vào chính nó`);
    // Cạnh `related` không có chiều: a–b và b–a là một.
    const ends = e.kind === 'related' ? [e.from, e.to].sort() : [e.from, e.to];
    const key = `${ends.join('\u0000')}\u0000${e.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const edge: LineageEdge = { from: e.from, to: e.to, kind: e.kind as EdgeKind };
    if (e.kind === 'related' && typeof e.note === 'string' && e.note !== '') edge.note = e.note;
    edges.push(edge);
  }
  const lineage = { nodes, edges };
  computeLevels(lineage); // ném lỗi nếu có chu trình
  return lineage;
}

/** Phần spec cần để suy phả hệ. */
export interface SpecLike {
  id: string;
  name: string;
  description?: string;
  presets?: Record<string, { description?: string }>;
}

/**
 * Suy phả hệ từ các spec: mỗi spec là một nút gốc; mỗi preset là nút `<spec>/<preset>` biến thể của spec.
 * `paths` (tuỳ chọn) ánh xạ id spec → đường dẫn file trong repo.
 */
export function deriveFromSpecs(specs: SpecLike[], paths: Record<string, string> = {}): Lineage {
  const nodes: LineageNode[] = [];
  const edges: LineageEdge[] = [];
  const sorted = [...specs].sort((a, b) => a.id.localeCompare(b.id));
  for (const s of sorted) {
    const root: LineageNode = { id: s.id, name: s.name, kind: 'game' };
    if (paths[s.id]) root.spec = paths[s.id];
    nodes.push(root);
    for (const [key, preset] of Object.entries(s.presets ?? {})) {
      const id = `${s.id}/${key}`;
      const node: LineageNode = { id, name: preset.description ? shortPresetName(preset.description) : key, kind: 'preset', preset: key };
      if (paths[s.id]) node.spec = paths[s.id];
      if (preset.description) node.description = preset.description;
      nodes.push(node);
      edges.push({ from: id, to: s.id, kind: 'variant_of' });
    }
  }
  return parseLineage({ nodes, edges });
}

/** Lấy phần trước dấu ":" hoặc "," đầu tiên làm tên ngắn của preset (mô tả preset thường dài). */
export function shortPresetName(description: string): string {
  const cut = description.split(/[:,]/)[0]?.trim() ?? description;
  return cut.length > 0 ? cut : description;
}

/** Khoá duy nhất của một cạnh (dùng chung cho bố cục, chi tiết và island). */
export const edgeKey = (e: { from: string; to: string; kind: EdgeKind }) => `${e.from}>${e.to}>${e.kind}`;

const matches = (e: LineageEdge, kind: EdgeKind | undefined) => (kind ? e.kind === kind : e.kind !== 'related');

/** Cha/thành phần của một nút (theo cạnh đi ra; không kể `related` trừ khi hỏi đích danh). */
export function parentsOf(lineage: Lineage, id: string, kind?: EdgeKind): string[] {
  return lineage.edges.filter((e) => e.from === id && matches(e, kind)).map((e) => e.to);
}

/** Con/game kết hợp của một nút (theo cạnh đi vào). */
export function childrenOf(lineage: Lineage, id: string, kind?: EdgeKind): string[] {
  return lineage.edges.filter((e) => e.to === id && matches(e, kind)).map((e) => e.from);
}

/**
 * Tầng của từng nút: nút không có cha/thành phần ở tầng 0; nút khác ở tầng = 1 + tầng lớn nhất của
 * các cha/thành phần (đường dài nhất). Ném lỗi nếu có chu trình.
 */
export function computeLevels(lineage: Lineage): Map<string, number> {
  const levels = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (id: string): number => {
    const known = levels.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) throw new Error(`lineage: có chu trình đi qua ${id}`);
    visiting.add(id);
    const ps = parentsOf(lineage, id);
    const level = ps.length === 0 ? 0 : 1 + Math.max(...ps.map(visit));
    visiting.delete(id);
    levels.set(id, level);
    return level;
  };
  for (const n of lineage.nodes) visit(n.id);
  return levels;
}

// ---------- Bố cục dọc ----------
//
// Luật gốc ở trên, biến thể ở dưới. Mỗi họ game (thành phần liên thông, kể cả qua cạnh `related`) là một khối có toạ
// độ riêng; trang xếp các khối cạnh nhau rồi xuống dòng. Trong một khối:
// - mỗi nút có một "cha chính" (cha đầu tiên theo thứ tự cạnh) để dựng cây khung; con được xếp thành các hàng tối đa
//   `columns` thẻ, cha căn giữa phía trên;
// - mỗi cạnh cha → con là một đường vuông góc RIÊNG, có mũi tên ở con: xuất phát từ một điểm riêng ở đáy thẻ cha,
//   rẽ ở một làn riêng trong khoảng trống giữa hai hàng, đi qua khe giữa các thẻ (mỗi đường một rãnh) xuống hàng dưới.
//   Nhờ vậy không đường nào chui qua thẻ và không hai đường nào gộp làm một;
// - cạnh phụ (cha thứ hai của game kết hợp, cạnh `related`) được dò đường trên lưới các khoảng trống (A*).
// Mọi thứ tất định: chỉ phụ thuộc thứ tự nút, cạnh trong dữ liệu và `columns`.

export const LAYOUT = {
  /** Kích thước thẻ game (ô hình vuông + tên). */
  cardWidth: 112,
  cardHeight: 148,
  /** Cạnh ô hình đại diện, nằm ở đầu thẻ. */
  thumb: 72,
  cardPadding: 8,
  /** Khoảng ngang tối thiểu giữa hai thẻ (hoặc hai cây con) cùng hàng. */
  gapSibling: 24,
  /** Khoảng cách giữa hai đường song song. */
  lane: 6,
  /** Phần đầu và phần đuôi (chứa chấm bấm và mũi tên) của khoảng giữa hai hàng. */
  gapHead: 12,
  gapDrop: 28,
  /** Lề trong của khối. */
  margin: 14,
  /** Số thẻ tối đa trên một hàng con khi chưa biết bề rộng màn hình (vừa điện thoại). */
  columns: 2,
} as const;

export interface LayoutOptions {
  /** Số thẻ tối đa trên một hàng con. */
  columns?: number;
  /** Id các nút chơi được: khối chứa chúng xếp trước. */
  playable?: ReadonlySet<string>;
}

export interface LayoutNode extends LineageNode {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Tầng theo đường dài nhất từ gốc (0 = gốc). */
  level: number;
  /** Nút gốc: không là biến thể hay kết hợp của game nào. */
  root: boolean;
}

export interface LayoutEdge extends LineageEdge {
  /** Đường vẽ đầy đủ. */
  path: string;
  /** Đoạn dùng làm vùng bấm (với cạnh cha → con: đoạn cuối, riêng của cạnh này). */
  hit: string;
  /** Điểm đặt nút tròn đánh dấu cạnh bấm được. */
  handle: { x: number; y: number };
  /** Mũi tên ở đầu con (cạnh `related` không có). */
  arrow?: string;
}

export interface LayoutBlock {
  /** Id nút gốc đầu tiên của khối. */
  id: string;
  width: number;
  height: number;
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  /**
   * Nút đại diện khi họ thu gọn: game có luật đầy đủ đầu tiên tính từ gốc (duyệt theo chiều rộng), không có thì
   * gốc đầu tiên. Id này cũng là khoá của họ trong URL (`#mnk`).
   */
  primary: string;
  /** Khung khi thu gọn: chỉ một thẻ (nút đại diện) ở góc trên trái, cách lề `LAYOUT.margin`. */
  collapsed: { width: number; height: number };
  /** Số nút bị ẩn khi thu gọn, theo loại (`family` gồm cả họ game tổ tiên của nút đại diện). */
  hidden: Record<NodeKind, number>;
  /** Trong số nút bị ẩn: số nút thuộc nhánh khác, chỉ nối với nút đại diện qua cạnh `related`/kết hợp. */
  linked: number;
}

export interface Layout {
  blocks: LayoutBlock[];
}

/** Chia nút thành các họ (thành phần liên thông), theo thứ tự xuất hiện của nút đầu tiên. */
export function families(lineage: Lineage): string[][] {
  const parent = new Map(lineage.nodes.map((n) => [n.id, n.id]));
  const find = (id: string): string => {
    let r = id;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(id, r);
    return r;
  };
  for (const e of lineage.edges) {
    const a = find(e.from);
    const b = find(e.to);
    if (a !== b) parent.set(a, b);
  }
  const groups = new Map<string, string[]>();
  for (const n of lineage.nodes) {
    const r = find(n.id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(n.id);
  }
  return [...groups.values()];
}

type Point = [number, number];

/** Cây con đã đo, toạ độ tính từ góc trên trái của nó. Thẻ gốc nằm giữa mép trên. */
interface Box {
  width: number;
  height: number;
  nodes: Map<string, Point>;
  /** Đường đi (gấp khúc) từ cha tới con, theo id con. */
  routes: Map<string, Point[]>;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function shift(box: Box, dx: number, dy: number, into: Box): void {
  for (const [id, [x, y]] of box.nodes) into.nodes.set(id, [x + dx, y + dy]);
  for (const [id, pts] of box.routes) into.routes.set(id, pts.map(([x, y]): Point => [x + dx, y + dy]));
}

/** Xếp các hộp thành hàng rộng tối đa `columns` thẻ (một hộp rộng hơn thì đứng riêng một hàng). */
function packRows(boxes: Box[], columns: number): number[][] {
  const cap = columns * LAYOUT.cardWidth + (columns - 1) * LAYOUT.gapSibling;
  const rows: number[][] = [];
  let used = 0;
  boxes.forEach((b, i) => {
    const row = rows.at(-1);
    if (row && used + LAYOUT.gapSibling + b.width <= cap) {
      row.push(i);
      used += LAYOUT.gapSibling + b.width;
    } else {
      rows.push([i]);
      used = b.width;
    }
  });
  return rows;
}

/** Ghép cây con của `id` từ các cây con của con nó và vạch đường riêng tới từng con. */
function compose(id: string, kids: string[], boxes: Box[], columns: number): Box {
  const { cardWidth: W, cardHeight: H, lane: LANE } = LAYOUT;
  const rows = packRows(boxes, columns);
  const rowOf: number[] = [];
  rows.forEach((row, r) => row.forEach((i) => (rowOf[i] = r)));

  // Mép trái của từng hộp (tính từ giữa cây) với khe `gutter`.
  const lefts = (gutter: number) => {
    const at: number[] = [];
    for (const row of rows) {
      const w = sum(row.map((i) => boxes[i]!.width)) + (row.length - 1) * gutter;
      let x = -w / 2;
      for (const i of row) {
        at[i] = x;
        x += boxes[i]!.width + gutter;
      }
    }
    return at;
  };
  // Tâm các khe của một hàng; hàng chỉ có một hộp thì đi vòng hai bên.
  const corridors = (r: number, at: number[], gutter: number): number[] => {
    const row = rows[r]!;
    if (row.length === 1) {
      const i = row[0]!;
      return [at[i]! - gutter / 2, at[i]! + boxes[i]!.width + gutter / 2];
    }
    return row.slice(0, -1).map((i) => at[i]! + boxes[i]!.width + gutter / 2);
  };

  // Chọn khe cho từng đường đi xuống hàng dưới: gần tâm con nhất, bằng nhau thì khe ít đường hơn.
  const probe = lefts(LAYOUT.gapSibling);
  const load = new Map<string, number>();
  const via = boxes.map((b, i) => {
    const cx = probe[i]! + b.width / 2;
    return Array.from({ length: rowOf[i]! }, (_, r) => {
      const cs = corridors(r, probe, LAYOUT.gapSibling);
      let best = 0;
      const score = (k: number) => Math.abs(cs[k]! - cx) * 100 + (load.get(`${r}:${k}`) ?? 0);
      for (let k = 1; k < cs.length; k++) if (score(k) < score(best)) best = k;
      load.set(`${r}:${best}`, (load.get(`${r}:${best}`) ?? 0) + 1);
      return best;
    });
  });
  const gutter = Math.max(LAYOUT.gapSibling, Math.max(0, ...load.values()) * LANE + 12);
  const at = lefts(gutter);
  const cx = boxes.map((b, i) => at[i]! + b.width / 2);

  // Rãnh riêng trong mỗi khe: đường rẽ sớm nằm phía ngoài (phía nó sẽ rẽ) để không cắt đường còn đi tiếp.
  const xs: number[][] = boxes.map((_, i) => via[i]!.map((k, r) => corridors(r, at, gutter)[k]!));
  rows.forEach((_, r) => {
    corridors(r, at, gutter).forEach((centre, k) => {
      const users = boxes.map((_, i) => i).filter((i) => rowOf[i]! > r && via[i]![r] === k);
      const left = users.filter((i) => cx[i]! < centre).sort((a, b) => rowOf[a]! - rowOf[b]! || cx[a]! - cx[b]!);
      const right = users.filter((i) => cx[i]! >= centre).sort((a, b) => rowOf[b]! - rowOf[a]! || cx[a]! - cx[b]!);
      [...left, ...right].forEach((i, j) => (xs[i]![r] = centre + (j - (users.length - 1) / 2) * LANE));
    });
  });

  // Điểm xuất phát ở đáy thẻ cha: theo đúng thứ tự trái → phải của nơi đến đầu tiên.
  const first = boxes.map((_, i) => xs[i]![0] ?? cx[i]!);
  const port: number[] = [];
  const usable = W - 16;
  boxes
    .map((_, i) => i)
    .sort((a, b) => first[a]! - first[b]! || a - b)
    .forEach((i, j) => (port[i] = -W / 2 + 8 + (usable * (j + 0.5)) / boxes.length));

  // Từng khoảng trống: mỗi đường cần đổi cột được một làn ngang riêng.
  const out: Box = { width: W, height: H, nodes: new Map(), routes: new Map() };
  const paths: Point[][] = boxes.map((_, i) => [[port[i]!, H]]);
  const tops: number[] = [];
  let y = H;
  rows.forEach((row, r) => {
    const moves = boxes
      .map((_, i) => i)
      .filter((i) => rowOf[i]! >= r)
      .map((i) => ({ i, from: paths[i]!.at(-1)![0], to: rowOf[i] === r ? cx[i]! : xs[i]![r]! }))
      .filter((m) => Math.abs(m.from - m.to) >= 0.5);
    const lanes = [
      moves.filter((m) => m.to < m.from).sort((a, b) => a.to - b.to),
      moves.filter((m) => m.to > m.from).sort((a, b) => b.to - a.to),
    ];
    for (const side of lanes) {
      side.forEach((m, j) => {
        const ly = y + LAYOUT.gapHead + j * LANE;
        paths[m.i]!.push([m.from, ly], [m.to, ly]);
      });
    }
    const n = Math.max(lanes[0]!.length, lanes[1]!.length, 1);
    y += LAYOUT.gapHead + (n - 1) * LANE + LAYOUT.gapDrop;
    tops[r] = y;
    y += Math.max(...row.map((i) => boxes[i]!.height));
  });

  // Bề rộng cây: đủ chứa mọi hộp và mọi đường, đối xứng quanh tâm thẻ cha.
  const half = Math.max(
    W / 2,
    ...boxes.map((b, i) => Math.max(-at[i]!, at[i]! + b.width)),
    ...xs.flat().map((x) => Math.abs(x) + LANE),
  );
  out.width = 2 * half;
  out.height = y;
  out.nodes.set(id, [half - W / 2, 0]);
  boxes.forEach((b, i) => {
    const top = tops[rowOf[i]!]!;
    shift(b, half + at[i]!, top, out);
    const childCx = cx[i]!;
    out.routes.set(
      kids[i]!,
      [...paths[i]!, [childCx, top] as Point].map(([x, py]): Point => [half + x, py]),
    );
  });
  return out;
}

/** Đường gấp khúc → thuộc tính `d`, bỏ đỉnh trùng hoặc thẳng hàng. */
function toPath(pts: Point[]): string {
  const clean: Point[] = [];
  for (const p of pts) {
    const last = clean.at(-1);
    if (last && r1(last[0]) === r1(p[0]) && r1(last[1]) === r1(p[1])) continue;
    const prev = clean.at(-2);
    if (prev && last && ((r1(prev[0]) === r1(last[0]) && r1(last[0]) === r1(p[0])) || (r1(prev[1]) === r1(last[1]) && r1(last[1]) === r1(p[1])))) {
      clean.pop();
    }
    clean.push(p);
  }
  return clean
    .map(([x, y], i) => {
      if (i === 0) return `M${r1(x)} ${r1(y)}`;
      return r1(x) === r1(clean[i - 1]![0]) ? `V${r1(y)}` : `H${r1(x)}`;
    })
    .join(' ');
}

const ARROW = 8;
const arrowAt = (x: number, y: number) => `M${r1(x - 5)} ${r1(y - ARROW)} L${r1(x)} ${r1(y)} L${r1(x + 5)} ${r1(y - ARROW)} Z`;

/** Cạnh cha → con của cây khung, từ đường đã vạch. */
function treeEdge(e: LineageEdge, pts: Point[]): LayoutEdge {
  const [x, top] = pts.at(-1)!;
  const line = [...pts.slice(0, -1), [x, top - ARROW + 1] as Point];
  // Vùng bấm: đoạn ngang cuối (nếu có) và đoạn thả xuống con.
  const turn = pts.length > 2 ? pts.slice(-3) : [[x, top - LAYOUT.gapDrop] as Point, pts.at(-1)!];
  return {
    ...e,
    path: toPath(line),
    hit: toPath(turn),
    handle: { x: r1(x), y: r1(top - 15) },
    arrow: arrowAt(x, top),
  };
}

// ---------- Dò đường cho cạnh phụ ----------

interface Rect {
  x: number;
  y: number;
}
type Segment = [Point, Point];

/** Có đoạn nào đã vẽ chạy chồng lên đoạn a–b không (cùng phương, cách nhau dưới 3px). */
function overlaps(used: Segment[], a: Point, b: Point): boolean {
  const axis = a[1] === b[1] ? 0 : 1; // trục chạy dọc theo đoạn
  const other = 1 - axis;
  const lo = Math.min(a[axis]!, b[axis]!);
  const hi = Math.max(a[axis]!, b[axis]!);
  return used.some(
    ([p, q]) =>
      p[other] !== undefined &&
      Math.abs(p[other]! - q[other]!) < 0.5 &&
      Math.abs(p[other]! - a[other]!) < 3 &&
      Math.min(hi, Math.max(p[axis]!, q[axis]!)) - Math.max(lo, Math.min(p[axis]!, q[axis]!)) > 1,
  );
}

/**
 * Đường vuông góc ngắn (ít gấp khúc, ít chạy chồng) giữa hai thẻ, không đi xuyên thẻ nào. `intoTop`: kết thúc ở mép
 * trên của đích (cạnh có mũi tên).
 */
function routeBetween(from: Rect, to: Rect, nodes: Rect[], width: number, height: number, used: Segment[], intoTop: boolean): Point[] {
  const { cardWidth: W, cardHeight: H } = LAYOUT;
  const uniq = (v: number[], max: number) => [...new Set(v.map(r1).filter((x) => x >= 2 && x <= max - 2))].sort((a, b) => a - b);
  // Cổng ra/vào: [điểm trên mép thẻ, điểm ngay ngoài thẻ, phí ưu tiên].
  const ports = (n: Rect, topOnly: boolean): [Point, Point, number][] => {
    const top: [Point, Point, number][] = [
      [[r1(n.x + 18), n.y], [r1(n.x + 18), r1(n.y - 10)], topOnly ? 0 : 30],
      [[r1(n.x + W - 18), n.y], [r1(n.x + W - 18), r1(n.y - 10)], topOnly ? 0 : 30],
    ];
    if (topOnly) return top;
    return [
      ...[18, W - 18].map((dx): [Point, Point, number] => [[r1(n.x + dx), r1(n.y + H)], [r1(n.x + dx), r1(n.y + H + 9)], 0]),
      [[n.x, r1(n.y + H / 2)], [r1(n.x - 9), r1(n.y + H / 2)], 4],
      [[r1(n.x + W), r1(n.y + H / 2)], [r1(n.x + W + 9), r1(n.y + H / 2)], 4],
      ...top,
    ];
  };
  const starts = ports(from, false);
  const ends = ports(to, intoTop);
  const xs = uniq(
    [6, width - 6, ...nodes.flatMap((n) => [n.x - 9, n.x + 18, n.x + W / 2, n.x + W - 18, n.x + W + 9, n.x + W + 15]), ...[...starts, ...ends].map((p) => p[1][0])],
    width,
  );
  const ys = uniq(
    [6, height - 6, ...nodes.flatMap((n) => [n.y - 10, n.y - 16, n.y + H / 2, n.y + H + 9, n.y + H + 15]), ...[...starts, ...ends].map((p) => p[1][1])],
    height,
  );
  const inside = (x: number, y: number) => nodes.some((n) => x > n.x - 3 && x < n.x + W + 3 && y > n.y - 3 && y < n.y + H + 3);
  const crosses = (a: Point, b: Point) =>
    nodes.some(
      (n) =>
        Math.max(a[0], b[0]) > n.x - 3 && Math.min(a[0], b[0]) < n.x + W + 3 && Math.max(a[1], b[1]) > n.y - 3 && Math.min(a[1], b[1]) < n.y + H + 3,
    );
  const nx = xs.length;
  const total = nx * ys.length * 2; // trạng thái: đỉnh × phương đến (0 ngang, 1 dọc)
  const cost = new Array<number>(total).fill(Infinity);
  const prev = new Array<number>(total).fill(-1);
  const origin = new Map<number, Point>();
  const heap: [number, number][] = [];
  const push = (c: number, s: number) => {
    heap.push([c, s]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]![0] <= heap[i]![0]) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c]![0] < heap[m]![0]) m = c;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  const state = (p: Point, dir: number) => (ys.indexOf(p[1]) * nx + xs.indexOf(p[0])) * 2 + dir;
  for (const [edge, out, fee] of starts) {
    if (!xs.includes(out[0]) || !ys.includes(out[1]) || inside(out[0], out[1])) continue;
    const s = state(out, edge[0] === out[0] ? 1 : 0);
    if (fee < cost[s]!) {
      cost[s] = fee;
      origin.set(s, edge);
      push(fee, s);
    }
  }
  const goals = new Map<number, [Point, number]>();
  for (const [edge, out, fee] of ends) {
    if (!xs.includes(out[0]) || !ys.includes(out[1]) || inside(out[0], out[1])) continue;
    const dir = edge[0] === out[0] ? 1 : 0;
    for (const d of [0, 1]) goals.set(state(out, d), [edge, fee + (d === dir ? 0 : 14)]);
  }
  let best = -1;
  let bestCost = Infinity;
  while (heap.length) {
    const [c, s] = pop();
    if (c > cost[s]!) continue;
    if (c >= bestCost) break;
    const goal = goals.get(s);
    if (goal && c + goal[1] < bestCost) {
      bestCost = c + goal[1];
      best = s;
    }
    const v = s >> 1;
    const i = v % nx;
    const j = Math.floor(v / nx);
    const a: Point = [xs[i]!, ys[j]!];
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const k = i + di;
      const l = j + dj;
      if (k < 0 || l < 0 || k >= nx || l >= ys.length) continue;
      const b: Point = [xs[k]!, ys[l]!];
      if (inside(b[0], b[1]) || crosses(a, b)) continue;
      const dir = dj === 0 ? 0 : 1;
      const len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
      const next = c + len * (overlaps(used, a, b) ? 6 : 1) + (dir === (s & 1) ? 0 : 14);
      const t = (l * nx + k) * 2 + dir;
      if (next < cost[t]!) {
        cost[t] = next;
        prev[t] = s;
        push(next, t);
      }
    }
  }
  if (best < 0) return [[from.x + W / 2, from.y + H], [from.x + W / 2, to.y], [to.x + W / 2, to.y]];
  const pts: Point[] = [goals.get(best)![0]];
  let s = best;
  for (;;) {
    const v = s >> 1;
    pts.push([xs[v % nx]!, ys[Math.floor(v / nx)]!]);
    if (prev[s]! < 0) break;
    s = prev[s]!;
  }
  pts.push(origin.get(s)!);
  return pts.reverse();
}

const segmentsOf = (pts: Point[]): Segment[] => pts.slice(1).map((p, i): Segment => [pts[i]!, p]);

/** Điểm giữa đoạn dài nhất (đặt chấm bấm của cạnh phụ). */
function midOfLongest(pts: Point[]): { x: number; y: number } {
  let best: Segment = [pts[0]!, pts[0]!];
  let len = -1;
  for (const [a, b] of segmentsOf(pts)) {
    const l = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    if (l > len) [best, len] = [[a, b], l];
  }
  return { x: r1((best[0][0] + best[1][0]) / 2), y: r1((best[0][1] + best[1][1]) / 2) };
}

/** Bố cục dọc của toàn bộ phả hệ (xem chú thích đầu mục). Tất định. */
export function layoutLineage(lineage: Lineage, options: LayoutOptions = {}): Layout {
  const columns = Math.max(1, Math.floor(options.columns ?? LAYOUT.columns));
  const levels = computeLevels(lineage);
  const byId = new Map(lineage.nodes.map((n) => [n.id, n]));
  const { cardWidth: W, cardHeight: H, margin: M } = LAYOUT;

  // Cha chính: cha đầu tiên theo thứ tự cạnh (ưu tiên quan hệ biến thể).
  const primary = new Map<string, string>();
  for (const kind of ['variant_of', 'combines'] as const) {
    for (const e of lineage.edges) if (e.kind === kind && !primary.has(e.from)) primary.set(e.from, e.to);
  }
  const treeKids = new Map<string, string[]>();
  for (const n of lineage.nodes) {
    const p = primary.get(n.id);
    if (p === undefined) continue;
    if (!treeKids.has(p)) treeKids.set(p, []);
    treeKids.get(p)!.push(n.id);
  }
  const parentCount = (id: string) => parentsOf(lineage, id).length;

  const measure = (id: string): Box => {
    const kids = treeKids.get(id) ?? [];
    if (kids.length === 0) return { width: W, height: H, nodes: new Map([[id, [0, 0]]]), routes: new Map() };
    return compose(id, kids, kids.map(measure), columns);
  };

  const blocks: LayoutBlock[] = [];
  for (const family of families(lineage)) {
    const roots = family.filter((id) => !primary.has(id));
    const boxes = roots.map(measure);
    const all: Box = { width: 0, height: 0, nodes: new Map(), routes: new Map() };
    const rows = packRows(boxes, columns);
    const rowWidth = (row: number[]) => sum(row.map((i) => boxes[i]!.width)) + (row.length - 1) * LAYOUT.gapSibling;
    const inner = Math.max(...rows.map(rowWidth));
    let y: number = M;
    for (const row of rows) {
      let x = M + (inner - rowWidth(row)) / 2;
      for (const i of row) {
        shift(boxes[i]!, x, y, all);
        x += boxes[i]!.width + LAYOUT.gapSibling;
      }
      y += Math.max(...row.map((i) => boxes[i]!.height)) + LAYOUT.gapDrop;
    }
    const width = r1(inner + 2 * M);
    const height = r1(y - LAYOUT.gapDrop + M);

    const nodes: LayoutNode[] = family.map((id) => ({
      ...byId.get(id)!,
      x: r1(all.nodes.get(id)![0]),
      y: r1(all.nodes.get(id)![1]),
      width: W,
      height: H,
      level: levels.get(id) ?? 0,
      root: parentCount(id) === 0,
    }));
    const at = new Map(nodes.map((n) => [n.id, n]));
    const members = new Set(family);
    const own = lineage.edges.filter((e) => members.has(e.from));
    const isTree = (e: LineageEdge) => e.kind !== 'related' && primary.get(e.from) === e.to;
    const used: Segment[] = [...all.routes.values()].flatMap(segmentsOf);
    const edges: LayoutEdge[] = own.map((e) => {
      if (isTree(e)) return treeEdge(e, all.routes.get(e.from)!);
      const related = e.kind === 'related';
      // Cạnh kết hợp đi từ thành phần (to) tới game kết hợp (from), mũi tên ở con.
      const pts = routeBetween(at.get(related ? e.from : e.to)!, at.get(related ? e.to : e.from)!, nodes, width, height, used, !related);
      used.push(...segmentsOf(pts));
      const d = toPath(pts);
      const end = pts.at(-1)!;
      return { ...e, path: d, hit: d, handle: midOfLongest(pts), ...(related ? {} : { arrow: arrowAt(end[0], end[1]) }) };
    });

    // Nút đại diện: game đầu tiên theo chiều rộng từ các gốc, đi theo cây khung.
    let primaryId: string = roots[0] ?? family[0]!;
    const queue = [...roots];
    while (queue.length) {
      const id = queue.shift()!;
      if (byId.get(id)?.kind === 'game') {
        primaryId = id;
        break;
      }
      queue.push(...(treeKids.get(id) ?? []));
    }
    const hidden: Record<NodeKind, number> = { game: 0, variant: 0, preset: 0, family: 0 };
    for (const n of nodes) if (n.id !== primaryId) hidden[n.kind ?? (n.root ? 'game' : 'variant')] += 1;
    // Nhánh khác của khối (không chứa nút đại diện).
    let top = primaryId;
    while (primary.has(top)) top = primary.get(top)!;
    const tree = (id: string): string[] => [id, ...(treeKids.get(id) ?? []).flatMap(tree)];
    blocks.push({
      id: roots[0] ?? family[0]!,
      width,
      height,
      nodes,
      edges,
      primary: primaryId,
      collapsed: { width: W + 2 * M, height: H + 2 * M },
      hidden,
      linked: family.length - tree(top).length,
    });
  }

  // Họ chơi được trước, rồi họ có luật đầy đủ, rồi cây nhiều nút, cuối cùng là thẻ lẻ; cùng hạng giữ thứ tự dữ liệu.
  const rank = (b: LayoutBlock) =>
    b.nodes.some((n) => options.playable?.has(n.id)) ? 0 : b.nodes.some((n) => n.kind === 'game') ? 1 : b.nodes.length > 1 ? 2 : 3;
  return { blocks: blocks.sort((a, b) => rank(a) - rank(b)) };
}

// ---------- Họ đang mở (hash của URL) ----------

/** Đọc các khoá trong hash (`#mnk,ludo/dan-gian`). Khoá là id họ (nút đại diện) hoặc id một nút trong họ. */
export function parseOpenHash(hash: string, familyOf: ReadonlyMap<string, string>): Set<string> {
  const out = new Set<string>();
  let raw = hash.replace(/^#/, '');
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // hash hỏng: bỏ qua
  }
  for (const token of raw.split(',')) {
    const fam = familyOf.get(token.trim());
    if (fam) out.add(fam);
  }
  return out;
}

/** Hash cho tập họ đang mở, theo thứ tự các khối trên trang (tất định). */
export function openHash(open: ReadonlySet<string>, order: readonly string[]): string {
  const keys = order.filter((k) => open.has(k));
  return keys.length ? `#${keys.join(',')}` : '';
}

// ---------- Nạp dữ liệu lúc build ----------

/**
 * Chọn nguồn: `lineage.json` nếu có, ngược lại suy từ spec. Tách khỏi `import.meta.glob` để test được.
 * `specFiles` là ánh xạ đường dẫn (tương đối gốc repo, ví dụ `games/mnk/spec.json`) → nội dung spec.
 */
export function resolveLineage(
  lineageJson: unknown | undefined,
  specFiles: Record<string, SpecLike>,
): { lineage: Lineage; source: LineageSource } {
  if (lineageJson !== undefined) return { lineage: parseLineage(lineageJson), source: 'lineage.json' };
  const paths: Record<string, string> = {};
  for (const [path, spec] of Object.entries(specFiles)) paths[spec.id] = path;
  return { lineage: deriveFromSpecs(Object.values(specFiles), paths), source: 'specs' };
}

/** Đổi khoá của `import.meta.glob` (`../../../../games/...`) thành đường dẫn tính từ gốc repo. */
export function repoPath(globKey: string): string {
  const i = globKey.indexOf('games/');
  return i >= 0 ? globKey.slice(i) : globKey;
}

export function loadLineage(): { lineage: Lineage; source: LineageSource } {
  // Glob không khớp file nào thì trả {} chứ không lỗi, nên build vẫn chạy khi chưa có lineage.json.
  const lineageFiles = import.meta.glob<unknown>('../../../../games/lineage.json', { eager: true, import: 'default' });
  const specGlob = import.meta.glob<SpecLike>('../../../../games/*/spec.json', { eager: true, import: 'default' });
  const specFiles: Record<string, SpecLike> = {};
  for (const [key, spec] of Object.entries(specGlob)) specFiles[repoPath(key)] = spec;
  const lineageJson = Object.values(lineageFiles)[0];
  return resolveLineage(lineageJson, specFiles);
}
