// Phả hệ game: game nào là biến thể của game nào, game nào kết hợp từ những game nào.
// Nguồn chính là `games/lineage.json` (do engine sinh). Khi file chưa có, dữ liệu được suy từ các
// `games/*/spec.json`: mỗi spec là một game gốc, mỗi preset của spec là một biến thể của nó.
// Mọi thứ chạy lúc build (Astro), không fetch lúc chạy.

export type EdgeKind = 'variant_of' | 'combines';

export interface LineageNode {
  id: string;
  name: string;
  /** Đường dẫn tới spec trong repo (tuỳ chọn), ví dụ `games/mnk/spec.json`. */
  spec?: string;
  /** Mô tả ngắn (tuỳ chọn). */
  description?: string;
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
    if (typeof n.spec === 'string') node.spec = n.spec;
    if (typeof n.description === 'string') node.description = n.description;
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
    const root: LineageNode = { id: s.id, name: s.name };
    if (paths[s.id]) root.spec = paths[s.id];
    nodes.push(root);
    for (const [key, preset] of Object.entries(s.presets ?? {})) {
      const id = `${s.id}/${key}`;
      const node: LineageNode = { id, name: preset.description ? shortPresetName(preset.description) : key };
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

// ---------- Bố cục SVG ----------

export interface LayoutNode extends LineageNode {
  x: number;
  y: number;
  width: number;
  height: number;
  level: number;
  /** Nút gốc: không là biến thể hay kết hợp của game nào. */
  root: boolean;
}

export interface LayoutEdge extends LineageEdge {
  /** Đường cong SVG từ cạnh phải của nút cha/thành phần tới cạnh trái của nút con. */
  path: string;
}

export interface Layout {
  width: number;
  height: number;
  nodes: LayoutNode[];
  edges: LayoutEdge[];
}

export const LAYOUT = {
  nodeHeight: 60,
  lineHeight: 17,
  minNodeWidth: 112,
  maxNodeWidth: 200,
  charWidth: 7.6, // ước lượng bề rộng một ký tự ở cỡ chữ 14px
  paddingX: 14,
  /** Khoảng giữa hai cột (tầng). */
  gapX: 56,
  /** Khoảng giữa hai nút cùng cột. */
  gapY: 12,
  /** Khoảng giữa hai họ game (thành phần liên thông). */
  gapFamily: 32,
  margin: 16,
} as const;

/** Ước lượng bề rộng ô: tên ngắn thì một dòng, tên dài thì xuống dòng trong bề rộng tối đa. */
export function nodeWidth(name: string): number {
  const w = Math.ceil([...name].length * LAYOUT.charWidth + LAYOUT.paddingX * 2);
  return Math.min(LAYOUT.maxNodeWidth, Math.max(LAYOUT.minNodeWidth, w));
}

/**
 * Chia tên thành tối đa 3 dòng vừa ô (theo từ); dòng cuối cắt bằng "…" nếu vẫn dài. Tên đầy đủ vẫn có
 * trong <title> của nút và trong danh sách văn bản.
 */
export function wrapLabel(name: string, width: number, maxLines = 3): string[] {
  const max = Math.max(1, Math.floor((width - LAYOUT.paddingX * 2) / LAYOUT.charWidth));
  const lines: string[] = [];
  let current = '';
  const words = name.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const candidate = current ? `${current} ${word}` : word;
    if ([...candidate].length <= max || current === '') {
      current = candidate;
      continue;
    }
    lines.push(current);
    current = word;
    if (lines.length === maxLines - 1) {
      current = words.slice(i).join(' ');
      break;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines).map((line) => {
    const chars = [...line];
    return chars.length <= max ? line : `${chars.slice(0, Math.max(1, max - 1)).join('').trimEnd()}…`;
  });
}

/** Chia nút thành các họ (thành phần liên thông), theo thứ tự xuất hiện của nút đầu tiên. */
function families(lineage: Lineage): string[][] {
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

/**
 * Bố cục theo tầng từ trái sang phải: gốc ở cột đầu, biến thể và game kết hợp ở các cột sau; mỗi họ game
 * một khối xếp chồng theo chiều dọc. Trong một cột, nút xếp theo thứ tự trung bình của cha (tầng 0 theo
 * thứ tự dữ liệu); nút có con được căn giữa theo các con. Tất định.
 */
export function layoutLineage(lineage: Lineage): Layout {
  const levels = computeLevels(lineage);
  const byId = new Map(lineage.nodes.map((n) => [n.id, n]));
  const levelOf = (id: string) => levels.get(id) ?? 0;
  const maxLevel = Math.max(0, ...levels.values());

  // Cột: bề rộng bằng nút rộng nhất của tầng đó (mọi nút trong cột cùng bề rộng cho gọn).
  const colWidth: number[] = Array.from({ length: maxLevel + 1 }, () => LAYOUT.minNodeWidth);
  for (const n of lineage.nodes) colWidth[levelOf(n.id)] = Math.max(colWidth[levelOf(n.id)]!, nodeWidth(n.name));
  const colX: number[] = [];
  let cx: number = LAYOUT.margin;
  for (let l = 0; l <= maxLevel; l++) {
    colX.push(cx);
    cx += colWidth[l]! + LAYOUT.gapX;
  }
  const width = cx - LAYOUT.gapX + LAYOUT.margin;

  const h = LAYOUT.nodeHeight;
  const center = new Map<string, number>();
  let top: number = LAYOUT.margin;
  for (const family of families(lineage)) {
    // Thứ tự trong từng cột.
    const rank = new Map<string, number>();
    const cols: string[][] = Array.from({ length: maxLevel + 1 }, () => []);
    for (const id of family) cols[levelOf(id)]!.push(id);
    cols.forEach((col, l) => {
      if (l > 0) {
        const key = (id: string) => {
          const ps = parentsOf(lineage, id).map((p) => rank.get(p) ?? 0);
          return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 0;
        };
        col.sort((a, b) => key(a) - key(b));
      }
      col.forEach((id, i) => rank.set(id, i));
    });

    // Vị trí dọc: từ cột sâu nhất về cột gốc; nút có con căn giữa theo con, rồi đẩy xuống để không chồng.
    let bottom: number = top;
    for (let l = maxLevel; l >= 0; l--) {
      let prevBottom = -Infinity;
      for (const id of cols[l]!) {
        const kids = childrenOf(lineage, id).filter((c) => center.has(c));
        const wanted = kids.length
          ? kids.reduce((s, c) => s + center.get(c)!, 0) / kids.length
          : Math.max(top + h / 2, prevBottom + LAYOUT.gapY + h / 2);
        const c = Math.max(wanted, top + h / 2, prevBottom + LAYOUT.gapY + h / 2);
        center.set(id, c);
        prevBottom = c + h / 2;
        bottom = Math.max(bottom, prevBottom);
      }
    }
    // Nút không có con nhưng có nhiều cha (thường là game kết hợp): dời về giữa các cha nếu còn chỗ.
    for (let l = 1; l <= maxLevel; l++) {
      let prevBottom = -Infinity;
      for (const id of cols[l]!) {
        const ps = parentsOf(lineage, id);
        const movable = ps.length > 1 && childrenOf(lineage, id).length === 0;
        const wanted = movable ? ps.reduce((s, p) => s + center.get(p)!, 0) / ps.length : center.get(id)!;
        const c = Math.max(wanted, top + h / 2, prevBottom + LAYOUT.gapY + h / 2);
        center.set(id, c);
        prevBottom = c + h / 2;
        bottom = Math.max(bottom, prevBottom);
      }
    }
    top = bottom + LAYOUT.gapFamily;
  }
  const height = Math.max(top - LAYOUT.gapFamily, LAYOUT.margin) + LAYOUT.margin;

  const nodes: LayoutNode[] = [];
  const pos = new Map<string, LayoutNode>();
  for (const n of lineage.nodes) {
    const l = levelOf(n.id);
    const ln: LayoutNode = {
      ...byId.get(n.id)!,
      x: colX[l]!,
      y: Math.round(center.get(n.id)! - h / 2),
      width: colWidth[l]!,
      height: h,
      level: l,
      root: parentsOf(lineage, n.id).length === 0,
    };
    nodes.push(ln);
    pos.set(n.id, ln);
  }

  const edges: LayoutEdge[] = lineage.edges.map((e) => {
    const parent = pos.get(e.to)!;
    const child = pos.get(e.from)!;
    const x1 = parent.x + parent.width;
    const y1 = parent.y + parent.height / 2;
    const x2 = child.x;
    const y2 = child.y + child.height / 2;
    const mx = (x1 + x2) / 2;
    return { ...e, path: `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}` };
  });

  return { width, height, nodes, edges };
}

// ---------- Danh sách văn bản (trợ năng) ----------

export interface OutlineItem {
  id: string;
  name: string;
  description?: string;
  /** Tên các game thành phần nếu nút là game kết hợp. */
  combines: string[];
  children: OutlineItem[];
}

/**
 * Cây lồng nhau theo quan hệ biến thể: gốc là các nút không là biến thể của game nào; con là biến thể.
 * Nút là biến thể của nhiều game xuất hiện dưới mỗi cha. Quan hệ kết hợp ghi ở trường `combines`.
 */
export function buildOutline(lineage: Lineage): OutlineItem[] {
  const byId = new Map(lineage.nodes.map((n) => [n.id, n]));
  const make = (id: string, path: Set<string>): OutlineItem => {
    const n = byId.get(id)!;
    const next = new Set(path).add(id);
    const item: OutlineItem = {
      id,
      name: n.name,
      combines: parentsOf(lineage, id, 'combines').map((p) => byId.get(p)?.name ?? p),
      children: childrenOf(lineage, id, 'variant_of')
        .filter((c) => !next.has(c))
        .map((c) => make(c, next)),
    };
    if (n.description) item.description = n.description;
    return item;
  };
  return lineage.nodes.filter((n) => parentsOf(lineage, n.id, 'variant_of').length === 0).map((n) => make(n.id, new Set()));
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
