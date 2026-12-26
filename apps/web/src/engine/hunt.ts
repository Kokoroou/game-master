/**
 * Alquerque, Fanorona, Cáo và ngỗng, Cờ hổ và dê, Tafl (ADR 0016): đổi `dir` thành điểm đến để bấm được trên bàn, đọc
 * State và viết câu mô tả. Nước nào hợp lệ, ăn những quân nào, khi nào thắng đều do engine quyết định.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import { cellText } from './mnk';
import type { GameId } from './specs';
import type { Snapshot } from './WasmEngine';

export const HUNT_GAME_IDS = ['alquerque', 'fanorona', 'fox-and-geese', 'bagh-chal', 'tafl'] as const satisfies readonly GameId[];
export type HuntGameId = (typeof HUNT_GAME_IDS)[number];
export function isHuntGame(g: GameId): g is HuntGameId {
  return (HUNT_GAME_IDS as readonly GameId[]).includes(g);
}

/** Số hàng và số cột; ô = hàng × cols + cột. */
export const HUNT_SIZE: Record<HuntGameId, { rows: number; cols: number }> = {
  alquerque: { rows: 5, cols: 5 },
  fanorona: { rows: 5, cols: 9 },
  'fox-and-geese': { rows: 7, cols: 7 },
  'bagh-chal': { rows: 5, cols: 5 },
  tafl: { rows: 11, cols: 11 },
};

/** Tafl chơi trong ô, bốn game kia chơi trên giao điểm. */
export const onPoints = (game: HuntGameId) => game !== 'tafl';

export const TAFL_THRONE = 60;
export const TAFL_CORNERS: readonly number[] = [0, 10, 110, 120];

/** [hàng, cột] dời đi theo `dir` của spec: nửa đầu là chiều xuôi, nửa sau là chiều ngược. */
const EIGHT = [[0, 1], [1, 0], [1, 1], [1, -1], [0, -1], [-1, 0], [-1, -1], [-1, 1]] as const;
const FOUR = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;
const offset = (game: HuntGameId, dir: number) => (game === 'fox-and-geese' ? FOUR : EIGHT)[dir] ?? ([0, 0] as const);

/** Điểm có trong bàn hay không: bàn Cáo và ngỗng là hình chữ thập trong khung 7×7. */
export function isHuntCell(game: HuntGameId, cell: number): boolean {
  if (game !== 'fox-and-geese') return true;
  const inArm = (x: number) => x >= 2 && x <= 4;
  return inArm(Math.floor(cell / 7)) || inArm(cell % 7);
}

export function huntCells(game: HuntGameId): number[] {
  const { rows, cols } = HUNT_SIZE[game];
  return Array.from({ length: rows * cols }, (_, i) => i).filter((i) => isHuntCell(game, i));
}

/** Đường kẻ giữa các điểm; đường chéo chỉ ở điểm có hàng + cột chẵn (Cáo và ngỗng không có đường chéo). */
export function huntLinks(game: HuntGameId): [number, number][] {
  const { rows, cols } = HUNT_SIZE[game];
  return huntCells(game).flatMap((i) => {
    const [r, c] = [Math.floor(i / cols), i % cols];
    const dirs = game !== 'fox-and-geese' && (r + c) % 2 === 0 ? EIGHT.slice(0, 4) : EIGHT.slice(0, 2);
    return dirs.flatMap(([dr, dc]): [number, number][] => {
      const to = (r + dr) * cols + c + dc;
      return r + dr < rows && c + dc >= 0 && c + dc < cols && isHuntCell(game, to) ? [[i, to]] : [];
    });
  });
}

/** Điểm đi và điểm đến; `null` nếu nước không đưa quân nào đi (đặt quân, dừng ăn). */
export function huntPath(game: HuntGameId, move: Move): { from: number; to: number } | null {
  if (move.args['from'] === undefined) return null;
  const from = Number(move.args['from']);
  if (move.action === 'move') return { from, to: Number(move.args['to']) };
  const [dr, dc] = offset(game, Number(move.args['dir']));
  return { from, to: from + (move.action === 'jump' ? 2 : 1) * (dr * HUNT_SIZE[game].cols + dc) };
}

/** Điểm mà nước vừa đi kết thúc ở đó; `null` với nước dừng ăn. */
export function huntLanding(game: HuntGameId, move: Move): number | null {
  if (move.action === 'place') return Number(move.args['cell']);
  return huntPath(game, move)?.to ?? null;
}

export interface HuntTargets {
  /** Quân đi được → (điểm đến → các nước tới đó; Fanorona có thể có hai: ăn tiến, ăn lùi). */
  moves: Map<number, Map<number, Move[]>>;
  /** Điểm đặt được quân mới. */
  places: Map<number, Move>;
  stop: Move | null;
  /** Mọi nước hợp lệ đều là nước ăn. */
  mustCapture: boolean;
}

const CAPTURES = ['jump', 'approach', 'withdraw'];

export function huntTargets(game: HuntGameId, legal: readonly Move[]): HuntTargets {
  const out: HuntTargets = { moves: new Map(), places: new Map(), stop: null, mustCapture: legal.length > 0 && legal.every((m) => CAPTURES.includes(m.action)) };
  for (const m of legal) {
    if (m.action === 'place') out.places.set(Number(m.args['cell']), m);
    else if (m.action === 'stop') out.stop = m;
    else {
      const p = huntPath(game, m);
      if (!p) continue;
      const dest = out.moves.get(p.from) ?? new Map<number, Move[]>();
      dest.set(p.to, [...(dest.get(p.to) ?? []), m]);
      out.moves.set(p.from, dest);
    }
  }
  return out;
}

/** Quân sẽ bị ăn nếu đi nước này, chỉ để đánh dấu trên bàn. Tafl không báo trước (luật kẹp do engine tính). */
export function huntDoomed(game: HuntGameId, snap: Snapshot, move: Move): number[] {
  const p = huntPath(game, move);
  if (!p || !CAPTURES.includes(move.action)) return [];
  if (move.action === 'jump') return [(p.from + p.to) / 2];
  const { rows, cols } = HUNT_SIZE[game];
  const enemy = 1 - (snap.board.cells[p.from]?.owner ?? 0);
  const [dr, dc] = offset(game, Number(move.args['dir']));
  const sign = move.action === 'approach' ? 1 : -1;
  const start = move.action === 'approach' ? p.to : p.from;
  const out: number[] = [];
  for (let r = Math.floor(start / cols) + sign * dr, c = (start % cols) + sign * dc; r >= 0 && r < rows && c >= 0 && c < cols; r += sign * dr, c += sign * dc) {
    if (snap.board.cells[r * cols + c]?.owner !== enemy) break;
    out.push(r * cols + c);
  }
  return out;
}

/** Quân vừa bị ăn: của đối thủ, có trước nước đi và không còn sau đó. */
export function huntTaken(before: Snapshot, after: Snapshot): number[] {
  return before.board.cells.flatMap((c, i) => (c && c.owner !== before.current_player && !after.board.cells[i] ? [i] : []));
}

export interface HuntView {
  count: [number, number];
  /** Quân đang ăn tiếp, hoặc null. */
  chain: number | null;
  /** Cờ hổ và dê: số dê chờ đặt và số dê đã bị ăn. */
  hand: number;
  eaten: number;
}

export function huntView(snap: Snapshot): HuntView {
  const count = (seat: number) => snap.board.cells.filter((c) => c?.owner === seat).length;
  const g = snap.vars.global;
  const chain = g['chain'] ?? -1;
  return { count: [count(0), count(1)], chain: snap.phase === 'chain' && chain >= 0 ? chain : null, hand: g['hand'] ?? 0, eaten: g['captured'] ?? 0 };
}

/** Điểm kế tiếp theo hướng mũi tên, bỏ qua chỗ không thuộc bàn; `null` nếu hết bàn. */
export function huntNext(game: HuntGameId, cell: number, dr: number, dc: number): number | null {
  const { rows, cols } = HUNT_SIZE[game];
  const r = Math.floor(cell / cols) + dr;
  const c = (cell % cols) + dc;
  if (r < 0 || r >= rows || c < 0 || c >= cols) return null;
  const next = r * cols + c;
  return isHuntCell(game, next) ? next : null;
}

/** Câu mô tả một nước (không chủ ngữ): "đi từ hàng 4, cột 5 tới hàng 3, cột 5, ăn tiến 2 quân". */
export function describeHuntMove(game: HuntGameId, before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const at = (c: number) => cellText(c, HUNT_SIZE[game].cols, locale);
  if (move.action === 'stop') return en ? 'stopped capturing' : 'dừng ăn';
  if (move.action === 'place') return en ? `placed a goat at ${at(Number(move.args['cell']))}` : `đặt dê ở ${at(Number(move.args['cell']))}`;
  const { from, to } = huntPath(game, move)!;
  const jump = move.action === 'jump';
  const text = en ? `${jump ? 'jumped' : 'moved'} from ${at(from)} to ${at(to)}` : `${jump ? 'nhảy' : 'đi'} từ ${at(from)} tới ${at(to)}`;
  const n = huntTaken(before, after).length;
  if (!n) return text;
  const [vi, by] = { approach: ['ăn tiến', ' by approach'], withdraw: ['ăn lùi', ' by withdrawal'] }[move.action] ?? ['ăn', ''];
  return en ? `${text}, capturing ${n} ${n === 1 ? 'piece' : 'pieces'}${by}` : `${text}, ${vi} ${n} quân`;
}
