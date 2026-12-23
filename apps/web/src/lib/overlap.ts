// Gom game trong danh mục theo tổ hợp cơ chế (kiểu biểu đồ UpSet). Quan hệ game–cơ chế là nhiều–nhiều nên cây không
// biểu diễn được, và 30 tập thì quá nhiều cho biểu đồ Venn.

export interface OverlapGame {
  id: string;
  mechanics: string[];
}

export interface OverlapColumn {
  id: string;
  /** Số game dùng cơ chế này (kể cả ở mọi tổ hợp). */
  total: number;
}

export interface OverlapRow<G> {
  /** Các cơ chế phổ biến của tổ hợp, theo thứ tự cột. Rỗng: game chỉ có cơ chế hiếm. */
  mechanics: string[];
  games: { game: G; rare: string[] }[];
}

/** Cơ chế có ở ít nhất ngần này game thì thành một cột. */
export const MIN_COLUMN_GAMES = 5;

export function buildOverlap<G extends OverlapGame>(games: G[], min: number = MIN_COLUMN_GAMES): { columns: OverlapColumn[]; rows: OverlapRow<G>[] } {
  const totals = new Map<string, number>();
  for (const g of games) for (const m of g.mechanics) totals.set(m, (totals.get(m) ?? 0) + 1);
  // Cột đông trước; bằng nhau giữ thứ tự gặp trong dữ liệu.
  const columns = [...totals].filter(([, n]) => n >= min).map(([id, total]) => ({ id, total })).sort((a, b) => b.total - a.total);
  const order = new Map(columns.map((c, i) => [c.id, i]));
  const rows = new Map<string, OverlapRow<G>>();
  for (const game of games) {
    const common = game.mechanics.filter((m) => order.has(m)).sort((a, b) => order.get(a)! - order.get(b)!);
    const key = common.join('+');
    let row = rows.get(key);
    if (!row) rows.set(key, (row = { mechanics: common, games: [] }));
    row.games.push({ game, rare: game.mechanics.filter((m) => !order.has(m)) });
  }
  // Đông trước, rồi ít cơ chế trước, rồi theo vị trí cột; hàng "không có cơ chế phổ biến" luôn ở cuối.
  const rank = (r: OverlapRow<G>) => r.mechanics.map((m) => String(order.get(m)!).padStart(2, '0')).join();
  const sorted = [...rows.values()].sort(
    (a, b) =>
      Number(a.mechanics.length === 0) - Number(b.mechanics.length === 0) ||
      b.games.length - a.games.length ||
      a.mechanics.length - b.mechanics.length ||
      rank(a).localeCompare(rank(b)),
  );
  return { columns, rows: sorted };
}

/** Trang hướng dẫn của một game trong danh mục: trùng slug, không thì theo game máy của nút (`mnk/caro-19` → `mnk`; không có nút thì
 * lấy id, ví dụ `chess` → trang `co-vua`). */
export function guideSlug(game: { id: string; node?: string }, guides: { id: string; game?: string }[]): string | undefined {
  const engine = (game.node ?? game.id).split('/')[0];
  return (guides.find((g) => g.id === game.id) ?? guides.find((g) => g.game === engine))?.id;
}
