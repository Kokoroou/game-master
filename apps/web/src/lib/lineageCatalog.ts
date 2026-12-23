// Đưa mọi game trong `games/catalog.json` vào phả hệ. `games/lineage.json` do engine sinh và chỉ có game có luật máy
// cùng tổ tiên của chúng; các game còn lại của danh mục thành nút `listed`, quan hệ lấy từ `relations` của catalog.
import { CATALOG_NAMES_EN, CATALOG_NOTES_EN } from '../i18n/catalogEn';
import { computeLevels, type Lineage, type LineageEdge, type LineageNode } from './lineage';

export interface CatalogGame {
  id: string;
  name: string;
  node?: string;
  relations?: { kind: LineageEdge['kind']; to: string; note?: string }[];
}

/** `enTitles`: tiêu đề trang hướng dẫn tiếng Anh theo slug. */
export function withCatalog(lineage: Lineage, games: CatalogGame[], enTitles: ReadonlyMap<string, string> = new Map()): Lineage {
  const nodes: LineageNode[] = [...lineage.nodes];
  const known = new Set(nodes.map((n) => n.id));
  const nodeOf = new Map(games.map((g) => [g.id, g.node ?? g.id]));
  for (const g of games) {
    const id = nodeOf.get(g.id)!;
    if (known.has(id)) continue;
    known.add(id);
    nodes.push({ id, name: g.name, nameEn: CATALOG_NAMES_EN[g.id] ?? enTitles.get(g.id) ?? g.name, kind: 'listed' });
  }
  const pair = (a: string, b: string) => [a, b].sort().join('~');
  const edges = [...lineage.edges];
  const linked = new Set(edges.map((e) => pair(e.from, e.to)));
  for (const g of games) {
    for (const r of g.relations ?? []) {
      const from = nodeOf.get(g.id)!;
      const to = nodeOf.get(r.to) ?? r.to;
      if (!known.has(from) || !known.has(to) || linked.has(pair(from, to))) continue;
      linked.add(pair(from, to));
      const edge: LineageEdge = { from, to, kind: r.kind };
      if (r.note) {
        edge.note = r.note;
        const en = CATALOG_NOTES_EN[`${g.id}~${r.to}`];
        if (en) edge.noteEn = en;
      }
      edges.push(edge);
    }
  }
  const out = { nodes, edges };
  computeLevels(out); // ném lỗi nếu quan hệ dòng dõi tạo vòng
  return out;
}
