/**
 * Hiển thị Cờ Mill (`games/nine-mens-morris`) từ State của engine. Bàn là đồ thị 24 điểm (ADR 0009); đường kẻ lấy từ
 * `board.graph.directions` của spec, ở đây chỉ thêm toạ độ vẽ của từng điểm. Điểm nào đặt được, quân nào đi hay bị bắt,
 * nước nào thành cối đều do engine quyết định (nước hợp lệ từ `legalMoves`, cối đọc từ pha `remove`).
 */
import spec from '../../../../games/nine-mens-morris/spec.json';
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import type { Snapshot } from './WasmEngine';

export const MORRIS_POINTS = 24;
/** Lưới vẽ 7×7: hàng và cột từ 0 đến 6. */
export const MORRIS_SPAN = 6;

/** (hàng, cột) của 24 điểm, đánh số từ trái sang phải, trên xuống dưới. */
export const MORRIS_RC: readonly (readonly [number, number])[] = [
  [0, 0], [0, 3], [0, 6],
  [1, 1], [1, 3], [1, 5],
  [2, 2], [2, 3], [2, 4],
  [3, 0], [3, 1], [3, 2], [3, 4], [3, 5], [3, 6],
  [4, 2], [4, 3], [4, 4],
  [5, 1], [5, 3], [5, 5],
  [6, 0], [6, 3], [6, 6],
];

/** Các đoạn nối hai điểm kề nhau, theo từng hướng của spec. */
const DIRECTION_LINKS: readonly (readonly (readonly number[])[])[] = spec.components.board.graph.directions.map((d) => d.links);
export const MORRIS_LINKS: readonly (readonly number[])[] = DIRECTION_LINKS.flat();

/** Các đường thẳng ba điểm (đi dọc hết các đoạn nối của một hướng). */
export const MORRIS_LINES: readonly (readonly number[])[] = DIRECTION_LINKS.flatMap((links) => {
  const next = new Map(links.map((l) => [l[0]!, l[1]!]));
  const ends = new Set(next.values());
  return [...next.keys()]
    .filter((a) => !ends.has(a))
    .map((a) => {
      const line = [a];
      for (let b = next.get(a); b !== undefined; b = next.get(b)) line.push(b);
      return line;
    });
});

export interface MorrisView {
  /** Chủ của từng điểm: ghế, hoặc -1 nếu trống. */
  owners: readonly number[];
  /** Quân còn trong tay (chưa đặt) của từng ghế. */
  hand: [number, number];
  /** Quân trên bàn của từng ghế. */
  onBoard: [number, number];
  /** Người vừa thành cối đang phải bắt một quân. */
  removing: boolean;
}

export function morrisView(snap: Snapshot): MorrisView {
  const owners = snap.board.cells.map((c) => c?.owner ?? -1);
  const hand = snap.vars.per_player['hand'];
  const count = (seat: number) => owners.filter((o) => o === seat).length;
  return { owners, hand: [hand?.[0] ?? 0, hand?.[1] ?? 0], onBoard: [count(0), count(1)], removing: snap.phase === 'remove' && !snap.terminal };
}

/** Các đường vừa thành cối: chỉ khi engine đã sang pha `remove`, là đường qua điểm vừa đi mà cả ba quân cùng chủ. */
export function newMills(snap: Snapshot): number[][] {
  const at = snap.last_cell;
  if (snap.phase !== 'remove' || at === null) return [];
  const { owners } = morrisView(snap);
  return MORRIS_LINES.filter((l) => l.includes(at) && l.every((c) => owners[c] === owners[at])).map((l) => [...l]);
}

export interface MorrisTargets {
  /** Đặt quân: điểm → nước đi. */
  place: Map<number, Move>;
  /** Đi quân: điểm đang đứng → (điểm tới → nước đi). */
  move: Map<number, Map<number, Move>>;
  /** Bắt quân: điểm → nước đi. */
  remove: Map<number, Move>;
}

export function morrisTargets(legal: readonly Move[]): MorrisTargets {
  const out: MorrisTargets = { place: new Map(), move: new Map(), remove: new Map() };
  for (const m of legal) {
    if (m.action === 'place' || m.action === 'remove') out[m.action].set(Number(m.args['cell']), m);
    else if (m.action === 'move') {
      const from = Number(m.args['from']);
      const to = out.move.get(from) ?? new Map<number, Move>();
      to.set(Number(m.args['to']), m);
      out.move.set(from, to);
    }
  }
  return out;
}

/** Điểm kế tiếp trên cùng hàng hoặc cùng cột theo hướng mũi tên; null nếu hết bàn. */
export function morrisStep(cell: number, dr: number, dc: number): number | null {
  const [r, c] = MORRIS_RC[cell]!;
  let best: number | null = null;
  let dist = Infinity;
  MORRIS_RC.forEach(([r2, c2], i) => {
    if (dr === 0 ? r2 !== r : c2 !== c) return;
    const d = (r2 - r) * dr + (c2 - c) * dc;
    if (d > 0 && d < dist) {
      dist = d;
      best = i;
    }
  });
  return best;
}

const RING = { vi: ['', 'vòng trong', 'vòng giữa', 'vòng ngoài'], en: ['', 'inner', 'middle', 'outer'] };

/** Tên điểm theo vị trí nhìn thấy: "góc trên trái vòng ngoài", "giữa cạnh phải vòng trong". */
export function pointText(cell: number, locale: Locale = 'vi'): string {
  const [r, c] = MORRIS_RC[cell]!;
  const ring = RING[locale][Math.max(Math.abs(r - 3), Math.abs(c - 3))]!;
  if (locale === 'en') {
    if (r !== 3 && c !== 3) return `${ring} ${r < 3 ? 'top' : 'bottom'} ${c < 3 ? 'left' : 'right'} corner`;
    return `${ring} ${c === 3 ? (r < 3 ? 'top' : 'bottom') : c < 3 ? 'left' : 'right'} midpoint`;
  }
  if (r !== 3 && c !== 3) return `góc ${r < 3 ? 'trên' : 'dưới'} ${c < 3 ? 'trái' : 'phải'} ${ring}`;
  return `giữa cạnh ${c === 3 ? (r < 3 ? 'trên' : 'dưới') : c < 3 ? 'trái' : 'phải'} ${ring}`;
}

/** Câu mô tả một nước (không chủ ngữ): "đặt quân ở góc trên trái vòng ngoài, xếp được cối". */
export function describeMorrisMove(move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const at = (key: string) => pointText(Number(move.args[key]), locale);
  if (move.action === 'remove') return en ? `removed the piece on the ${at('cell')}` : `bắt quân ở ${at('cell')}`;
  let text: string;
  if (move.action === 'place') text = en ? `placed on the ${at('cell')}` : `đặt quân ở ${at('cell')}`;
  else text = en ? `moved from the ${at('from')} to the ${at('to')}` : `đi quân từ ${at('from')} sang ${at('to')}`;
  if (after.phase === 'remove') text += en ? ', making a mill' : ', xếp được cối';
  return text;
}
