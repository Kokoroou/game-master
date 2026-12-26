/**
 * Hiển thị Nim (`games/nim`) từ State của engine: mảng `heaps` là số viên còn lại của từng đống. Luật (lấy được bao
 * nhiêu, ai thắng) do engine quyết định; file này chỉ đọc số viên và gọi tên nước đi.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import type { Snapshot } from './WasmEngine';

export function nimHeaps(snap: Snapshot): readonly number[] {
  return snap.vars.arrays?.['heaps'] ?? [];
}

/** Số viên lúc đầu của từng đống theo tham số `heap1`, `heap2`… */
export function nimStart(params: Record<string, number>): number[] {
  const out: number[] = [];
  for (let i = 1; `heap${i}` in params; i++) out.push(params[`heap${i}`]!);
  return out;
}

export const nimKey = (heap: number, count: number) => `${heap}:${count}`;

/** Nước `take` hợp lệ theo khoá `nimKey(đống, số viên lấy)`. */
export function nimTargets(legal: readonly Move[]): Map<string, Move> {
  return new Map(legal.filter((m) => m.action === 'take').map((m) => [nimKey(Number(m.args['heap']), Number(m.args['count'])), m]));
}

/** "lấy 2 viên ở đống 3, còn 5 viên" (không chủ ngữ). */
export function describeNimMove(move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const heap = Number(move.args['heap']);
  const count = Number(move.args['count']);
  const left = nimHeaps(after)[heap] ?? 0;
  if (locale === 'en') return `took ${count} from heap ${heap + 1}, ${left ? `${left} left` : 'emptying it'}`;
  return `lấy ${count} viên ở đống ${heap + 1}, ${left ? `còn ${left} viên` : 'hết đống'}`;
}
