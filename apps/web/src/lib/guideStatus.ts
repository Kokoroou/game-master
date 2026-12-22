// Trạng thái của một game trong Hướng dẫn, suy từ dữ liệu repo (không ghi tay trong frontmatter):
// `web` chơi được trên web, `spec` đã có Rule Spec nhưng chưa có bàn chơi, `rules` mới chỉ có luật.
import lineage from '../../../../games/lineage.json';
import { baseId } from './gameList';

export type GuideStatus = 'web' | 'spec' | 'rules';

const SPEC_NODES = new Set((lineage.nodes as { id: string; spec?: string }[]).filter((n) => n.spec).map((n) => n.id));

export function guideStatus(e: { id: string; data: { status?: string; game?: string } }): GuideStatus {
  if ((e.data.status ?? 'available') === 'available' && e.data.game) return 'web';
  return SPEC_NODES.has(e.data.game ?? baseId(e.id)) ? 'spec' : 'rules';
}
