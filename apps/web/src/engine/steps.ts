/**
 * Cờ gánh, Đột phá, Cáo và chó săn: ba game mà mọi nước đều là `move {from, dir}`, đưa một quân sang điểm hoặc ô kề
 * bên (ADR 0012). File này đổi hướng thành điểm đến để bấm được trên bàn, đọc State và viết câu mô tả; nước nào hợp lệ,
 * gánh, chẹt, ăn hay thắng đều do engine quyết định.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import { cellText } from './mnk';
import { flippedCells } from './reversi';
import { isDarkSquare } from './draughts';
import type { GameId } from './specs';
import type { Snapshot } from './WasmEngine';

export const STEP_GAME_IDS = ['co-ganh', 'breakthrough', 'fox-and-hounds'] as const satisfies readonly GameId[];
export type StepGameId = (typeof STEP_GAME_IDS)[number];
export function isStepGame(g: GameId): g is StepGameId {
  return (STEP_GAME_IDS as readonly GameId[]).includes(g);
}

/** Số hàng (= số cột) của bàn. */
export const STEP_SIZE: Record<StepGameId, number> = { 'co-ganh': 5, breakthrough: 8, 'fox-and-hounds': 8 };

/** [hàng, cột] dời đi theo `dir` của từng spec. */
const DIRS: Record<StepGameId, readonly (readonly [number, number])[]> = {
  'co-ganh': [[0, 1], [1, 0], [1, 1], [1, -1], [0, -1], [-1, 0], [-1, -1], [-1, 1]],
  breakthrough: [[1, -1], [1, 0], [1, 1], [-1, 1], [-1, 0], [-1, -1]],
  'fox-and-hounds': [[1, 1], [1, -1], [-1, -1], [-1, 1]],
};

/** Ô có trong ván hay không: Cáo và chó săn chỉ dùng ô tối. */
export function isStepCell(game: StepGameId, cell: number): boolean {
  return game !== 'fox-and-hounds' || isDarkSquare(cell);
}

export function stepPath(game: StepGameId, move: Move): { from: number; to: number } {
  const from = Number(move.args['from']);
  const [dr, dc] = DIRS[game][Number(move.args['dir'])] ?? [0, 0];
  return { from, to: from + dr * STEP_SIZE[game] + dc };
}

/** Đoạn thẳng nối các điểm của bàn Cờ gánh; đường chéo chỉ ở điểm có hàng + cột chẵn. */
export const GANH_LINKS: readonly (readonly [number, number])[] = Array.from({ length: 25 }, (_, i) => i).flatMap((i) => {
  const [r, c] = [Math.floor(i / 5), i % 5];
  const next: [number, number][] = (r + c) % 2 === 0 ? [[0, 1], [1, 0], [1, 1], [1, -1]] : [[0, 1], [1, 0]];
  return next.flatMap(([dr, dc]) => (r + dr < 5 && c + dc >= 0 && c + dc < 5 ? [[i, i + dr * 5 + dc] as const] : []));
});

export interface StepView {
  /** Chủ của từng ô: ghế, hoặc -1 nếu trống. */
  owners: readonly number[];
  count: [number, number];
  /** Cờ gánh: các điểm vừa bị mở mà người tới lượt buộc phải đi vào. */
  open: readonly number[];
}

export function stepView(snap: Snapshot): StepView {
  const owners = snap.board.cells.map((c) => c?.owner ?? -1);
  const count = (seat: number) => owners.filter((o) => o === seat).length;
  const open = snap.phase === 'forced' && !snap.terminal ? (snap.vars.arrays?.['open'] ?? []) : [];
  return { owners, count: [count(0), count(1)], open: open.flatMap((v, i) => (v ? [i] : [])) };
}

/** Quân đi được → (điểm đến → nước đi). */
export type StepTargets = Map<number, Map<number, Move>>;

export function stepTargets(game: StepGameId, legal: readonly Move[]): StepTargets {
  const out: StepTargets = new Map();
  for (const m of legal) {
    if (m.action !== 'move') continue;
    const { from, to } = stepPath(game, m);
    const dest = out.get(from) ?? new Map<number, Move>();
    dest.set(to, m);
    out.set(from, dest);
  }
  return out;
}

/** Ô kế tiếp theo hướng mũi tên; bàn chỉ có ô tối thì giữ thứ tự ô trong hàng, như Cờ đam. */
export function stepNext(game: StepGameId, cell: number, dr: number, dc: number): number | null {
  const n = STEP_SIZE[game];
  const dark = game === 'fox-and-hounds';
  const cols = dark ? n / 2 : n;
  const r = Math.floor(cell / n) + dr;
  const k = (dark ? Math.floor((cell % n) / 2) : cell % n) + dc;
  if (r < 0 || r >= n || k < 0 || k >= cols) return null;
  return r * n + (dark ? 2 * k + (r % 2 === 0 ? 1 : 0) : k);
}

/** Cờ gánh: quân đổi màu do gánh (từng cặp đối nhau qua điểm vừa tới) và do chẹt (phần còn lại). */
export function ganhFlips(before: Snapshot, move: Move, after: Snapshot): { carried: number[]; trapped: number[] } {
  const { to } = stepPath('co-ganh', move);
  const flipped = flippedCells(before, after);
  const isCarried = (c: number) =>
    flipped.includes(2 * to - c) && GANH_LINKS.some(([a, b]) => (a === c && b === to) || (a === to && b === c)) && onBoardPair(c, to);
  return { carried: flipped.filter(isCarried), trapped: flipped.filter((c) => !isCarried(c)) };
}

/** Điểm đối xứng của `c` qua `to` còn nằm trên bàn (không cuộn sang hàng khác). */
function onBoardPair(c: number, to: number): boolean {
  const col = 2 * (to % 5) - (c % 5);
  const row = 2 * Math.floor(to / 5) - Math.floor(c / 5);
  return col >= 0 && col < 5 && row >= 0 && row < 5;
}

/** Câu mô tả một nước (không chủ ngữ): "đi từ hàng 2, cột 1 tới hàng 3, cột 2, gánh 2 quân". */
export function describeStepMove(game: StepGameId, before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const { from, to } = stepPath(game, move);
  const [a, b] = [from, to].map((c) => cellText(c, STEP_SIZE[game], locale));
  const parts = [en ? `moved from ${a} to ${b}` : `đi từ ${a} tới ${b}`];
  const word = (n: number) => (en ? `${n} ${n === 1 ? 'piece' : 'pieces'}` : `${n} quân`);
  if (game === 'co-ganh') {
    const { carried, trapped } = ganhFlips(before, move, after);
    if (carried.length) parts.push(en ? `carrying ${word(carried.length)}` : `gánh ${word(carried.length)}`);
    if (trapped.length) parts.push(en ? `trapping ${word(trapped.length)}` : `chẹt ${word(trapped.length)}`);
  } else if (before.board.cells[to]) parts.push(en ? 'capturing a piece' : 'ăn 1 quân');
  return parts.join(', ');
}
