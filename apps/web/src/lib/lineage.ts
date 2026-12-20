// Phả hệ game: game nào là biến thể của game nào, game nào kết hợp từ những game nào.
// Nguồn chính là `games/lineage.json` (do engine sinh). Khi file chưa có, dữ liệu được suy từ các
// `games/*/spec.json`: mỗi spec là một game gốc, mỗi preset của spec là một biến thể của nó.
// Mọi thứ chạy lúc build (Astro), không fetch lúc chạy.

export type EdgeKind = 'variant_of' | 'combines';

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

/** `from` là con (biến thể) hoặc game kết hợp; `to` là cha hoặc thành phần. */
export interface LineageEdge {
  from: string;
  to: string;
  kind: EdgeKind;
}

export interface Lineage {
  nodes: LineageNode[];
  edges: LineageEdge[];
}

export type LineageSource = 'lineage.json' | 'specs';

const KINDS: readonly EdgeKind[] = ['variant_of', 'combines'];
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
    const key = `${e.from}\u0000${e.to}\u0000${e.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ from: e.from, to: e.to, kind: e.kind as EdgeKind });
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

/** Cha/thành phần của một nút (theo cạnh đi ra). */
export function parentsOf(lineage: Lineage, id: string, kind?: EdgeKind): string[] {
  return lineage.edges.filter((e) => e.from === id && (!kind || e.kind === kind)).map((e) => e.to);
}

/** Con/game kết hợp của một nút (theo cạnh đi vào). */
export function childrenOf(lineage: Lineage, id: string, kind?: EdgeKind): string[] {
  return lineage.edges.filter((e) => e.to === id && (!kind || e.kind === kind)).map((e) => e.from);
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
// Gốc ở trên, con ở dưới. Mỗi họ game (thành phần liên thông) là một khối có toạ độ riêng; trang xếp các khối
// cạnh nhau rồi xuống dòng theo bề rộng màn hình, nên không cần cuộn ngang. Trong một khối:
// - mỗi nút có một "cha chính" (cha đầu tiên theo thứ tự cạnh) để dựng cây khung; cạnh tới các cha khác (game
//   kết hợp từ nhiều game) vẽ thêm như đường cong riêng;
// - nút có từ 3 con trở lên mà con nào cũng là lá chỉ có một cha thì xếp con thành hai cột hai bên một "thân"
//   dọc (gọn như sơ đồ tổ chức), mỗi con nối vào thân bằng một nhánh ngang riêng, nhờ đó bấm được từng cạnh;
// - còn lại xếp con thành một hàng, cha căn giữa phía trên.
// Mọi thứ tất định: chỉ phụ thuộc thứ tự nút và cạnh trong dữ liệu.

export const LAYOUT = {
  /** Kích thước thẻ game (ô hình vuông + tên tối đa 3 dòng). */
  cardWidth: 112,
  cardHeight: 140,
  /** Cạnh ô hình đại diện, nằm ở đầu thẻ. */
  thumb: 72,
  cardPadding: 8,
  /** Khoảng dọc giữa cha và hàng con đầu tiên. */
  gapLevel: 40,
  /** Khoảng ngang giữa hai thẻ (hoặc hai cây con) cùng hàng. */
  gapSibling: 16,
  /** Khoảng ngang giữa hai cột con ở chế độ "thân" (chứa thân và hai nhánh ngang). */
  gapTrunk: 48,
  /** Khoảng dọc giữa hai hàng con ở chế độ "thân". */
  gapTrunkRow: 16,
  /** Lề trong của khối. */
  margin: 8,
} as const;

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
  /** Đường vẽ đầy đủ từ cha/thành phần tới con. */
  path: string;
  /** Đoạn dùng làm vùng bấm (riêng của cạnh này, không trùng cạnh khác). */
  hit: string;
  /** Điểm đặt nút tròn đánh dấu cạnh bấm được. */
  handle: { x: number; y: number };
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

type Mode = 'leaf' | 'row' | 'trunk';
interface Measure {
  width: number;
  height: number;
  mode: Mode;
  kids: string[];
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Bố cục dọc của toàn bộ phả hệ (xem chú thích đầu mục). Tất định. */
export function layoutLineage(lineage: Lineage): Layout {
  const levels = computeLevels(lineage);
  const byId = new Map(lineage.nodes.map((n) => [n.id, n]));
  const { cardWidth: W, cardHeight: H } = LAYOUT;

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

  const measures = new Map<string, Measure>();
  const measure = (id: string): Measure => {
    const known = measures.get(id);
    if (known) return known;
    const kids = treeKids.get(id) ?? [];
    let m: Measure;
    if (kids.length === 0) {
      m = { width: W, height: H, mode: 'leaf', kids };
    } else if (kids.length >= 3 && kids.every((k) => (treeKids.get(k) ?? []).length === 0 && parentCount(k) === 1)) {
      const rows = Math.ceil(kids.length / 2);
      m = {
        width: Math.max(W, 2 * W + LAYOUT.gapTrunk),
        height: H + LAYOUT.gapLevel + rows * H + (rows - 1) * LAYOUT.gapTrunkRow,
        mode: 'trunk',
        kids,
      };
    } else {
      const ms = kids.map(measure);
      const sum = ms.reduce((s, k) => s + k.width, 0) + (kids.length - 1) * LAYOUT.gapSibling;
      m = { width: Math.max(W, sum), height: H + LAYOUT.gapLevel + Math.max(...ms.map((k) => k.height)), mode: 'row', kids };
    }
    measures.set(id, m);
    return m;
  };

  const blocks: LayoutBlock[] = [];
  for (const family of families(lineage)) {
    const pos = new Map<string, { x: number; y: number }>();
    const modeOf = new Map<string, Mode>();
    const place = (id: string, left: number, top: number) => {
      const m = measure(id);
      modeOf.set(id, m.mode);
      pos.set(id, { x: left + (m.width - W) / 2, y: top });
      const childTop = top + H + LAYOUT.gapLevel;
      if (m.mode === 'trunk') {
        const trunkX = left + m.width / 2;
        m.kids.forEach((k, i) => {
          const row = Math.floor(i / 2);
          const x = i % 2 === 0 ? trunkX - LAYOUT.gapTrunk / 2 - W : trunkX + LAYOUT.gapTrunk / 2;
          pos.set(k, { x, y: childTop + row * (H + LAYOUT.gapTrunkRow) });
          modeOf.set(k, 'leaf');
        });
      } else if (m.mode === 'row') {
        const sum = m.kids.reduce((s, k) => s + measure(k).width, 0) + (m.kids.length - 1) * LAYOUT.gapSibling;
        let x = left + (m.width - sum) / 2;
        for (const k of m.kids) {
          place(k, x, childTop);
          x += measure(k).width + LAYOUT.gapSibling;
        }
      }
    };
    const roots = family.filter((id) => !primary.has(id));
    let x: number = LAYOUT.margin;
    let height = 0;
    for (const r of roots) {
      place(r, x, LAYOUT.margin);
      x += measure(r).width + LAYOUT.gapSibling;
      height = Math.max(height, measure(r).height);
    }
    const width = x - LAYOUT.gapSibling + LAYOUT.margin;

    const nodes: LayoutNode[] = family.map((id) => ({
      ...byId.get(id)!,
      x: r1(pos.get(id)!.x),
      y: r1(pos.get(id)!.y),
      width: W,
      height: H,
      level: levels.get(id) ?? 0,
      root: parentCount(id) === 0,
    }));
    const at = new Map(nodes.map((n) => [n.id, n]));
    const members = new Set(family);
    const thumbMid = LAYOUT.cardPadding + LAYOUT.thumb / 2;

    const edges: LayoutEdge[] = lineage.edges
      .filter((e) => members.has(e.from))
      .map((e) => {
        const parent = at.get(e.to)!;
        const child = at.get(e.from)!;
        const x1 = r1(parent.x + W / 2);
        const y1 = r1(parent.y + H);
        if (primary.get(e.from) === e.to && modeOf.get(e.to) === 'trunk') {
          // Thân dọc từ đáy thẻ cha xuống ngang ô hình của con, rồi rẽ ngang vào cạnh thẻ con.
          const cy = r1(child.y + thumbMid);
          const cx = child.x < parent.x ? r1(child.x + W) : r1(child.x);
          return {
            ...e,
            path: `M${x1} ${y1} V${cy} H${cx}`,
            hit: `M${x1} ${cy} H${cx}`,
            handle: { x: r1((x1 + cx) / 2), y: cy },
          };
        }
        // Đường cong từ đáy thẻ cha tới đỉnh thẻ con.
        const x2 = r1(child.x + W / 2);
        const y2 = r1(child.y);
        const ym = r1((y1 + y2) / 2);
        const path = `M${x1} ${y1} C${x1} ${ym} ${x2} ${ym} ${x2} ${y2}`;
        return { ...e, path, hit: path, handle: { x: r1((x1 + x2) / 2), y: ym } };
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
    blocks.push({
      id: roots[0] ?? family[0]!,
      width: r1(width),
      height: r1(height + 2 * LAYOUT.margin),
      nodes,
      edges,
      primary: primaryId,
      collapsed: { width: W + 2 * LAYOUT.margin, height: H + 2 * LAYOUT.margin },
      hidden,
    });
  }
  return { blocks };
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
