/**
 * Hiển thị cờ cá ngựa từ State của engine (ADR 0004): hình học bàn 15×15 và câu mô tả nước đi.
 * Chỉ để vẽ và đọc cho người chơi; luật (đi được đâu, đá quân, thắng) do engine quyết định.
 *
 * Đánh số ô của spec: vòng chung 0..51 theo chiều kim đồng hồ, ghế s ra quân ở ô 13s; cột về đích của ghế s là
 * ô 52+6s..57+6s (ô cuối là đích). Progress của ngựa: -1 chuồng, 0..50 trên vòng, 51..56 cột về đích, 56 đích.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import type { PieceSnapshot, Snapshot } from './WasmEngine';

export const RING = 52;
export const GOAL = 56;
export const GRID = 15;

export const COLOR_NAMES = ['đỏ', 'xanh dương', 'xanh lá', 'vàng'] as const;
export const COLOR_NAMES_EN = ['red', 'blue', 'green', 'yellow'] as const;
export const SYMBOL_NAMES = ['tròn', 'vuông', 'tam giác', 'thoi'] as const;

export function colorName(seat: number, locale: Locale = 'vi'): string {
  if (locale === 'en') return COLOR_NAMES_EN[seat] ?? `seat ${seat + 1}`;
  return COLOR_NAMES[seat] ?? `ghế ${seat + 1}`;
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

type RC = readonly [number, number];

/** Toạ độ (hàng, cột) của 52 ô vòng chung, bắt đầu từ ô xuất quân của ghế 0 (góc trên trái), theo chiều kim đồng hồ. */
export const RING_RC: readonly RC[] = (() => {
  const out: RC[] = [];
  const run = (r: number, c: number, dr: number, dc: number, n: number) => {
    for (let i = 0; i < n; i++) out.push([r + dr * i, c + dc * i]);
  };
  run(6, 1, 0, 1, 5); // hàng 6 sang phải
  run(5, 6, -1, 0, 6); // cột 6 đi lên
  run(0, 7, 0, 1, 1);
  run(0, 8, 1, 0, 6); // cột 8 đi xuống
  run(6, 9, 0, 1, 6); // hàng 6 sang phải
  run(7, 14, 0, 1, 1);
  run(8, 14, 0, -1, 6); // hàng 8 sang trái
  run(9, 8, 1, 0, 6); // cột 8 đi xuống
  run(14, 7, 0, 1, 1);
  run(14, 6, -1, 0, 6); // cột 6 đi lên
  run(8, 5, 0, -1, 6); // hàng 8 sang trái
  run(7, 0, 0, 1, 1);
  run(6, 0, 0, 1, 1);
  return out;
})();

/** Hướng từ mép bàn vào tâm theo cột về đích của từng ghế. */
const HOME_DIR: readonly RC[] = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];
const HOME_START: readonly RC[] = [
  [7, 1],
  [1, 7],
  [7, 13],
  [13, 7],
];

/** Toạ độ của một ô bàn (0..75). */
export function cellRC(cell: number): RC {
  if (cell < RING) return RING_RC[cell]!;
  const seat = Math.floor((cell - RING) / 6);
  const step = (cell - RING) % 6;
  const [r, c] = HOME_START[seat]!;
  const [dr, dc] = HOME_DIR[seat]!;
  return [r + dr * step, c + dc * step];
}

/** Ô của ngựa ghế `seat` ở `progress` (null nếu trong chuồng). */
export function trackCell(seat: number, progress: number): number | null {
  if (progress < 0) return null;
  if (progress <= 50) return (13 * seat + progress) % RING;
  return RING + 6 * seat + (progress - 51);
}

/** Góc chuồng (hàng, cột trên cùng bên trái của khối 6×6) của từng ghế. */
export const YARD_ORIGIN: readonly RC[] = [
  [0, 0],
  [0, 9],
  [9, 9],
  [9, 0],
];

/** Toạ độ (tính bằng ô, có phần lẻ) của chỗ đứng thứ `index` trong chuồng. */
export function yardSpot(seat: number, index: number): readonly [number, number] {
  const [r, c] = YARD_ORIGIN[seat]!;
  const dr = index < 2 ? 1.5 : 3.5;
  const dc = index % 2 === 0 ? 1.5 : 3.5;
  return [r + dr, c + dc];
}

/** Ô an toàn và ô xuất quân (theo tag của spec). */
export const SAFE_CELLS: readonly number[] = [0, 8, 13, 21, 26, 34, 39, 47];
export const START_CELLS: readonly number[] = [0, 13, 26, 39];

/** "trong chuồng", "ô 14", "đường về đích, bước 3", "đích" (en: "in the yard", "square 14"...). */
export function placeText(progress: number, locale: Locale = 'vi'): string {
  if (locale === 'en') {
    if (progress < 0) return 'in the yard';
    if (progress <= 50) return `square ${progress + 1}`;
    if (progress < GOAL) return `home column, step ${progress - 50}`;
    return 'home';
  }
  if (progress < 0) return 'trong chuồng';
  if (progress <= 50) return `ô ${progress + 1}`;
  if (progress < GOAL) return `đường về đích, bước ${progress - 50}`;
  return 'đích';
}

/** "ngựa đỏ số 2" / "red piece 2" (viết thường; `pieceName` viết hoa chữ đầu). */
export function pieceRef(seat: number, index: number, locale: Locale = 'vi'): string {
  return locale === 'en' ? `${colorName(seat, locale)} piece ${index + 1}` : `ngựa ${colorName(seat)} số ${index + 1}`;
}

export function pieceName(seat: number, index: number, locale: Locale = 'vi'): string {
  return capitalize(pieceRef(seat, index, locale));
}

function pieceOf(snap: Snapshot, owner: number, index: number): PieceSnapshot | undefined {
  return snap.pieces?.find((p) => p.owner === owner && p.index === index);
}

/** Các ngựa bị đá về chuồng giữa hai state. */
export function capturedBetween(before: Snapshot, after: Snapshot): PieceSnapshot[] {
  return (before.pieces ?? []).filter((p) => p.progress >= 0 && (pieceOf(after, p.owner, p.index)?.progress ?? 0) === -1);
}

/** Số ngựa đã về đích của từng ghế. */
export function finishedCounts(snap: Snapshot): number[] {
  const out = new Array<number>(snap.players).fill(0);
  for (const p of snap.pieces ?? []) if (p.finished) out[p.owner]! += 1;
  return out;
}

export function piecesPerPlayer(snap: Snapshot): number {
  return Math.round((snap.pieces?.length ?? 0) / Math.max(1, snap.players));
}

/** Mặt xúc xắc của nước `chance` (xúc xắc d6 của spec: kết quả i là mặt i+1). */
export function dieFace(move: Move): number | null {
  return move.action === 'chance' ? Number(move.args['outcome']) + 1 : null;
}

/**
 * Mô tả một nước (không chủ ngữ), ví dụ "gieo được 6", "ra ngựa số 1, đá ngựa xanh lá số 2 về chuồng".
 * `roll` trả chuỗi rỗng (kết quả nằm ở nước `chance` ngay sau).
 */
export function describeLudoMove(before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const seat = before.current_player ?? 0;
  const captured = capturedBetween(before, after)
    .map((p) => (en ? `sent ${pieceRef(p.owner, p.index, locale)} back to the yard` : `đá ${pieceRef(p.owner, p.index)} về chuồng`))
    .join(', ');
  const withCapture = (s: string) => (captured ? `${s}, ${captured}` : s);
  switch (move.action) {
    case 'roll':
      return '';
    case 'chance': {
      const face = dieFace(move);
      const lost = !after.terminal && after.current_player !== seat && after.phase === 'start';
      if (en) return lost ? `rolled ${face}, too many sixes in a row so the turn is lost` : `rolled ${face}`;
      return lost ? `gieo được ${face}, gieo 6 quá số lần cho phép nên mất lượt` : `gieo được ${face}`;
    }
    case 'enter': {
      const n = Number(move.args['piece']) + 1;
      return withCapture(en ? `brought out piece ${n}` : `ra ngựa số ${n}`);
    }
    case 'move': {
      const i = Number(move.args['piece']);
      const from = pieceOf(before, seat, i)?.progress ?? -1;
      const to = pieceOf(after, seat, i)?.progress ?? -1;
      return withCapture(
        en
          ? `moved piece ${i + 1} from ${placeText(from, locale)} to ${placeText(to, locale)}`
          : `đi ngựa số ${i + 1} từ ${placeText(from)} tới ${placeText(to)}`,
      );
    }
    case 'pass':
      return en ? 'could not move, turn passed' : 'không đi được, bỏ lượt';
    default:
      return move.action;
  }
}

/** Ghép các mô tả của một lượt: mỗi lần gieo mở một vế mới, ngăn bằng dấu chấm phẩy. */
export function joinTurnParts(parts: readonly { move: Move; text: string }[]): string {
  const segments: string[] = [];
  for (const { move, text } of parts) {
    if (!text) continue;
    if (move.action === 'chance' || segments.length === 0) segments.push(text);
    else segments[segments.length - 1] += `, ${text}`;
  }
  return segments.join('; ');
}
