/**
 * Ba game đua bằng xúc xắc: Rắn và thang, Trò con ngỗng, Trò chơi hoàng gia Ur. Hình học bàn, mặt xúc xắc và câu tả nước
 * đi, đọc từ State của engine; đi tới đâu, có leo thang, bị bắt hay phải nghỉ lượt đều do engine quyết định.
 */
import gooseSpec from '../../../../games/game-of-the-goose/spec.json';
import snakesSpec from '../../../../games/snakes-and-ladders/spec.json';
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import { capturedBetween, colorName } from './ludo';
import type { GameId } from './specs';
import type { PieceSnapshot, Snapshot } from './WasmEngine';

export const RACE_GAME_IDS = ['snakes-and-ladders', 'game-of-the-goose', 'royal-game-of-ur'] as const;
export type RaceGameId = (typeof RACE_GAME_IDS)[number];
export function isRaceGame(g: GameId): g is RaceGameId {
  return (RACE_GAME_IDS as readonly string[]).includes(g);
}

/** Thang [chân, đỉnh] và rắn [đầu, đuôi], ô tính từ 0. */
const links = (name: string) => snakesSpec.components.board.graph.directions.find((d) => d.name === name)!.links as [number, number][];
export const LADDERS = links('thang');
export const SNAKES = links('ran');

/** Ô đặc biệt của Trò con ngỗng, ô tính từ 0. */
export type GooseTag = keyof typeof gooseSpec.components.board.graph.tags;
export function gooseTag(cell: number): GooseTag | null {
  const tags = Object.entries(gooseSpec.components.board.graph.tags) as [GooseTag, number[]][];
  return tags.find(([, cells]) => cells.includes(cell))?.[0] ?? null;
}

type RC = readonly [row: number, col: number];

/** Ô của bàn Rắn và thang: ngoằn ngoèo từ hàng dưới cùng, bắt đầu ở góc trái. */
export function snakesRC(cell: number): RC {
  const up = Math.floor(cell / 10);
  const along = cell % 10;
  return [9 - up, up % 2 === 0 ? along : 9 - along];
}

export const GOOSE_ROWS = 7;
export const GOOSE_COLS = 9;
/** Đường xoắn ốc 63 ô từ góc dưới trái, ngược chiều kim đồng hồ, vào giữa bàn. */
export const GOOSE_RC: readonly RC[] = (() => {
  const out: RC[] = [];
  let [top, left, bottom, right] = [0, 0, GOOSE_ROWS - 1, GOOSE_COLS - 1];
  while (top <= bottom && left <= right) {
    for (let c = left; c <= right; c++) out.push([bottom, c]);
    for (let r = bottom - 1; r >= top; r--) out.push([r, right]);
    if (top < bottom) for (let c = right - 1; c >= left; c--) out.push([top, c]);
    if (left < right) for (let r = top + 1; r < bottom; r++) out.push([r, left]);
    top++;
    left++;
    bottom--;
    right--;
  }
  return out;
})();

/** Đích của quân Ur (sau ô 14). */
export const UR_GOAL = 14;
/** Hoa thị trên đường đi, ô tính từ 0. */
export const UR_ROSETTES: readonly number[] = [3, 7, 13];
/** Ô `progress` (0..13) của ghế trên bàn 3 hàng × 8 cột; ghế 0 ở hàng dưới. */
export function urRC(seat: number, progress: number): RC {
  const own = seat === 0 ? 2 : 0;
  if (progress < 4) return [own, 3 - progress];
  if (progress < 12) return [1, progress - 4];
  return [own, 19 - progress];
}

const DICE: Record<RaceGameId, number> = { 'snakes-and-ladders': 1, 'game-of-the-goose': 2, 'royal-game-of-ur': 1 };

/** Kết quả từng lần gieo của lượt gieo gần nhất; `null` là chưa có. Ur gộp bốn xúc xắc thành một số 0–4. */
export function rollOf(game: RaceGameId, moves: readonly Move[]): (number | null)[] {
  const faces: number[] = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i]!;
    if (m.action === 'roll') break;
    if (m.action === 'chance') faces.unshift(Number(m.args['outcome']) + (game === 'royal-game-of-ur' ? 0 : 1));
  }
  return Array.from({ length: DICE[game] }, (_, i) => faces[i] ?? null);
}

/** Tổng của lượt gieo, `null` khi chưa gieo xong. */
export function rollTotal(faces: readonly (number | null)[]): number | null {
  return faces.every((f) => f !== null) ? faces.reduce<number>((a, b) => a + b!, 0) : null;
}

export function progressOf(snap: Snapshot, owner: number, index = 0): number {
  return snap.pieces?.find((p) => p.owner === owner && p.index === index)?.progress ?? -1;
}

/** Quân mà người vừa đi đã dời ở nước cuối. */
export function movedPiece(prev: Snapshot | null, snap: Snapshot): PieceSnapshot | null {
  if (!prev || prev.current_player === null) return null;
  return snap.pieces?.find((p) => p.owner === prev.current_player && p.progress !== progressOf(prev, p.owner, p.index)) ?? null;
}

/** Số lượt còn phải nghỉ (Trò con ngỗng). */
export function waitOf(snap: Snapshot, seat: number): number {
  return snap.vars.per_player['wait']?.[seat] ?? 0;
}

export const urHomeCount = (snap: Snapshot, seat: number) => (snap.pieces ?? []).filter((p) => p.owner === seat && p.finished).length;

/** Ur: quân đi được → nước đi và ô tới. */
export function urTargets(legal: readonly Move[], snap: Snapshot): Map<number, { move: Move; to: number }> {
  const seat = snap.current_player ?? 0;
  const roll = snap.vars.global['roll'] ?? 0;
  return new Map(
    legal.filter((m) => m.action === 'move').map((move) => {
      const piece = Number(move.args['piece']);
      return [piece, { move, to: progressOf(snap, seat, piece) + roll }];
    }),
  );
}

/** "ngoài bàn", "ô 5", "đích". */
export function urPlace(progress: number, locale: Locale = 'vi'): string {
  if (progress < 0) return locale === 'en' ? 'off the board' : 'ngoài bàn';
  if (progress >= UR_GOAL) return locale === 'en' ? 'home' : 'đích';
  return locale === 'en' ? `square ${progress + 1}` : `ô ${progress + 1}`;
}

export function racePiece(seat: number, index: number | null, locale: Locale = 'vi'): string {
  const n = index === null ? '' : locale === 'en' ? ` ${index + 1}` : ` số ${index + 1}`;
  return locale === 'en' ? `${colorName(seat, locale)} piece${n}` : `quân ${colorName(seat)}${n}`;
}

function snakesText(before: Snapshot, after: Snapshot, face: number, en: boolean): string {
  const seat = before.current_player ?? 0;
  const from = progressOf(before, seat);
  const to = progressOf(after, seat);
  const link = [...LADDERS, ...SNAKES].find(([a, b]) => b === to && a !== from && (a - from === face || a === 198 - from - face));
  const rolled = en ? `rolled ${face}` : `gieo được ${face}`;
  if (to === from) return en ? `${rolled}, too many, stayed on square ${to + 1}` : `${rolled}, dư bước nên đứng yên ở ô ${to + 1}`;
  if (!link) return en ? `${rolled}, moved to square ${to + 1}` : `${rolled}, tới ô ${to + 1}`;
  const up = link[1] > link[0];
  if (en) return `${rolled}, landed on ${link[0] + 1}, ${up ? 'climbed the ladder' : 'slid down the snake'} to ${to + 1}`;
  return `${rolled}, tới ô ${link[0] + 1}, ${up ? 'leo thang lên' : 'rắn kéo xuống'} ô ${to + 1}`;
}

function gooseText(before: Snapshot, after: Snapshot, second: number, en: boolean): string {
  const seat = before.current_player ?? 0;
  const from = progressOf(before, seat) + 1;
  const to = progressOf(after, seat) + 1;
  const first = before.vars.global['d1'] ?? 0;
  const sum = first + second;
  const geese = after.vars.global['geese'] ?? 0;
  const direct = from + sum * (geese + 1);
  const parts = [en ? `rolled ${first} and ${second}` : `gieo được ${first} và ${second}`];
  if (geese > 0) parts.push(en ? `moved on from ${geese === 1 ? 'a goose' : `${geese} geese`}` : `đi tiếp ${geese} lần nhờ ô ngỗng`);
  if (direct > 63) parts.push(en ? 'bounced back from 63' : 'dư bước nên lùi lại từ ô 63');
  if (to === 0) parts.push(en ? 'hit the skull and went back to the start' : 'vào ô đầu lâu, về điểm xuất phát');
  else if (to === 12 && direct === 6) parts.push(en ? 'crossed the bridge to square 12' : 'qua cầu tới ô 12');
  else if (to === 30 && direct !== 30) parts.push(en ? 'got lost in the maze, back to square 30' : 'lạc vào mê cung, lùi về ô 30');
  else parts.push(en ? `moved to square ${to}` : `tới ô ${to}`);
  if (to === 19) parts.push(en ? 'misses 1 turn at the inn' : 'nghỉ 1 lượt ở quán trọ');
  if (to === 31) parts.push(en ? 'stuck in the well' : 'kẹt ở giếng');
  if (to === 52) parts.push(en ? 'stuck in prison' : 'kẹt trong nhà tù');
  for (const p of before.pieces ?? []) {
    const now = progressOf(after, p.owner, p.index) + 1;
    if (p.owner !== seat && now !== p.progress + 1) {
      const where = now === 0 ? (en ? 'the start' : 'điểm xuất phát') : en ? `square ${now}` : `ô ${now}`;
      parts.push(en ? `sent the ${racePiece(p.owner, null, 'en')} to ${where}` : `đẩy ${racePiece(p.owner, null)} về ${where}`);
    }
  }
  return parts.join(', ');
}

/** Hai lần gieo của Trò con ngỗng: lần đầu chưa nói gì, gộp vào câu của lần sau. */
const isFirstDie = (game: RaceGameId, before: Snapshot) => game === 'game-of-the-goose' && before.chance === 'first';

/** Câu tả một nước (không chủ ngữ); chuỗi rỗng khi kết quả nằm ở nước kế tiếp. */
export function describeRaceMove(game: RaceGameId, before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  if (move.action === 'roll') return '';
  if (move.action === 'pass') return en ? 'could not move, turn passed' : 'không đi được, bỏ lượt';
  if (move.action === 'chance') {
    const outcome = Number(move.args['outcome']);
    if (isFirstDie(game, before)) return '';
    if (game === 'game-of-the-goose') return gooseText(before, after, outcome + 1, en);
    if (game === 'snakes-and-ladders') return snakesText(before, after, outcome + 1, en);
    return en ? `rolled ${outcome}` : `gieo được ${outcome}`;
  }
  const seat = before.current_player ?? 0;
  const index = Number(move.args['piece']);
  const from = progressOf(before, seat, index);
  const to = progressOf(after, seat, index);
  const parts = [
    from < 0
      ? en ? `entered piece ${index + 1} on ${urPlace(to, locale)}` : `đưa quân số ${index + 1} vào ${urPlace(to)}`
      : to >= UR_GOAL
        ? en ? `took piece ${index + 1} off the board` : `đưa quân số ${index + 1} về đích`
        : en ? `moved piece ${index + 1} from ${urPlace(from, locale)} to ${urPlace(to, locale)}` : `đi quân số ${index + 1} từ ${urPlace(from)} tới ${urPlace(to)}`,
    ...capturedBetween(before, after).map((p) => (en ? `captured the ${racePiece(p.owner, p.index, 'en')}` : `bắt ${racePiece(p.owner, p.index)}`)),
  ];
  if (UR_ROSETTES.includes(to)) parts.push(en ? 'rosette, rolls again' : 'dừng ở hoa thị nên gieo thêm');
  return parts.join(', ');
}

/** Ký hiệu gọn: "4:14", "5+4:53", "2 0-4x". */
export function compactRace(game: RaceGameId, before: Snapshot, move: Move, after: Snapshot): string {
  const seat = before.current_player ?? 0;
  if (move.action === 'roll') return '';
  if (move.action === 'pass') return '–';
  if (move.action === 'chance') {
    const outcome = Number(move.args['outcome']);
    if (game === 'royal-game-of-ur') return String(outcome);
    if (isFirstDie(game, before)) return '';
    const dice = game === 'game-of-the-goose' ? `${before.vars.global['d1'] ?? 0}+${outcome + 1}` : String(outcome + 1);
    return `${dice}:${progressOf(after, seat) + 1}`;
  }
  const index = Number(move.args['piece']);
  const to = progressOf(after, seat, index);
  const taken = capturedBetween(before, after).length ? 'x' : '';
  return `${progressOf(before, seat, index) + 1}-${to >= UR_GOAL ? 'G' : to + 1}${taken}`;
}
