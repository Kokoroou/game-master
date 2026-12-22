/**
 * Thả quân theo cột (biến thể `mnk-gravity`): người chơi bấm vào cột, giao diện chọn nước `place` hợp lệ trong cột
 * đó. Danh sách nước hợp lệ luôn lấy từ engine; ở đây chỉ gom theo cột, không tự suy ô quân rơi xuống.
 */
import type { Move } from './EngineClient';

/** Cột → ô đích (nước `place` hợp lệ trong cột). Cột không có nước hợp lệ thì không có trong map. */
export function dropTargets(legal: readonly Move[], cols: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const m of legal) {
    if (m.action !== 'place') continue;
    const cell = Number(m.args['cell']);
    if (!Number.isInteger(cell) || cell < 0) continue;
    const col = cell % cols;
    // Engine chỉ cho một ô mỗi cột với luật trọng lực; nếu có nhiều (luật khác) thì lấy ô thấp nhất.
    const prev = out.get(col);
    if (prev === undefined || cell > prev) out.set(col, cell);
  }
  return out;
}

/** Ô đích khi bấm vào ô `cell` bất kỳ của bàn (cùng cột), hoặc null nếu cột đó đã đầy. */
export function dropCellFor(cell: number, cols: number, targets: ReadonlyMap<number, number>): number | null {
  return targets.get(cell % cols) ?? null;
}

/** Cột (tính từ 0) của một ô. */
export function columnOf(cell: number, cols: number): number {
  return cell % cols;
}
