/**
 * "Có đang bị chiếu không" và "hết nước chưa" cho Cờ vua, Cờ tướng. State không ghi hai điều này (ADR 0011), nên giao
 * diện hỏi chính engine: nạp thêm một spec phụ giữ nguyên bàn, quân và cách đi của game, chỉ thay các hành động bằng một
 * câu hỏi dùng primitive `attacked`. Không có luật nào viết lại bằng TypeScript.
 */
import type { Snapshot } from './WasmEngine';

/** Quân phải giữ của từng game (tên trong spec). */
export const ROYAL: Readonly<Record<string, string>> = { chess: 'king', xiangqi: 'general', shatranj: 'king', makruk: 'king' };

export interface RoyalStatus {
  /** Ô của vua (tướng) đang bị chiếu của bên tới lượt (hoặc bên vừa thua), hoặc null. */
  check: number | null;
  /** Bên đó không còn nước hợp lệ nào. */
  stuck: boolean;
}

/** Spec phụ: nước hợp lệ duy nhất là `checked {cell}`, có khi vua của bên tới lượt bị đối thủ tấn công. */
export function checkProbeSpec(specJson: string, piece: string): string {
  const spec = JSON.parse(specJson) as Record<string, unknown>;
  return JSON.stringify({
    ...spec,
    actions: [
      {
        id: 'checked',
        description: 'Vua của bên tới lượt đang bị tấn công',
        args: [{ name: 'cell', domain: 'cell' }],
        precondition: [
          { cell_owner: { cell: { arg: 'cell' }, player: 'current' } },
          { cell_piece: { cell: { arg: 'cell' }, piece } },
          { attacked: { cell: { arg: 'cell' }, by: 'last_mover' } },
        ],
        effects: ['end_turn'],
      },
    ],
    turn: { order: 'round_robin', phases: [{ id: 'main', actions: ['checked'] }] },
    termination: { rules: [{ when: { repetition: 3 }, outcome: 'draw' }] },
  });
}

/** State để hỏi: ván đã xong thì mở lại ở lượt của bên không vừa đi; `specHash` là mã băm của spec sẽ đọc State. */
export function reopenedState(stateJson: string, specHash: string): string {
  const s = JSON.parse(stateJson) as Snapshot;
  const current = s.current_player ?? 1 - (s.last_mover ?? 1);
  return JSON.stringify({ ...s, spec_hash: specHash, current_player: current, terminal: false, winner: null, returns: null });
}
