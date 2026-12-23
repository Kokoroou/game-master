import { describe, expect, it } from 'vitest';
import catalog from '../../../../games/catalog.json';
import { GAME_IDS } from '../engine/specs';
import { layoutLineage, loadLineage } from './lineage';
import { withCatalog, type CatalogGame } from './lineageCatalog';
import { loadLineageView } from './lineageDetails';

const games = catalog.games as CatalogGame[];
const { lineage } = loadLineage();
const full = withCatalog(lineage, games);

describe('phả hệ kèm danh mục', () => {
  it('mọi game của catalog có một nút, game đã có spec không bị nhân đôi', () => {
    const ids = full.nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of games) expect(ids).toContain(g.node ?? g.id);
  });

  it('quan hệ của catalog thành cạnh giữa các nút', () => {
    expect(full.edges).toContainEqual(expect.objectContaining({ from: 'renju', to: 'mnk/gomoku-freestyle', kind: 'variant_of' }));
    expect(full.edges.filter((e) => e.from === 'rummikub').map((e) => e.to).sort()).toEqual(['mahjong', 'rummy']);
  });

  it('bản tiếng Anh dịch đủ ghi chú và tên, bố cục dựng được', () => {
    const view = loadLineageView(full, [], [...GAME_IDS], 'en');
    // Tên chưa có bản dịch chỉ được phép đến từ tiêu đề trang hướng dẫn (test này không nạp trang nào).
    for (const s of view.fallback) expect(s).toBe('');
    for (const [key, e] of Object.entries(view.edges)) expect(e.note ?? '', key).not.toMatch(/[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđơư]/i);
    expect(view.nodes['renju']!.play).toBeUndefined();
    const layout = layoutLineage(full, { columns: 2 });
    expect(layout.blocks.flatMap((b) => b.nodes)).toHaveLength(full.nodes.length);
  });
});
