/**
 * Ký hiệu gọn cho biên bản, theo chuẩn quốc tế của từng game khi có: SAN (Cờ vua), WXF (Cờ tướng), PDN (Cờ đam), toạ
 * độ đại số (Cờ caro, Cờ lật, Cờ Mill). Game không có chuẩn chung thì ghi kiểu toạ độ tương tự. Chỉ để đọc trên màn
 * hình: tệp ván vẫn là GMN1 của engine (ADR 0005). Luật do engine quyết định; file này chỉ gọi tên và so State.
 */
import type { Locale } from '../i18n';
import { isChessLike, movePath, takenPiece } from './chessLike';
import { dotsView, edgeAt, newBoxes } from './dots';
import { draughtsPath } from './draughts';
import { BUILDINGS, RESOURCES, varName } from './harvest';
import type { Move } from './EngineClient';
import { HUNT_SIZE, huntPath, huntTaken, isHuntGame } from './hunt';
import { kalahView, ownerOf, storeIndex } from './kalah';
import { capturedBetween, GOAL } from './ludo';
import { MORRIS_RC } from './morris';
import { screenSide, sowOutcome } from './oAnQuan';
import { compactRace, isRaceGame } from './race';
import { flippedCells } from './reversi';
import type { GameId } from './specs';
import { isStepGame, STEP_SIZE, stepPath } from './steps';
import type { Snapshot } from './WasmEngine';

const letter = (i: number) => String.fromCharCode(97 + i);

/** "c4": cột là chữ, hàng đếm từ trên (khớp nhãn trên bàn). */
const fromTop = (cell: number, cols: number) => `${letter(cell % cols)}${Math.floor(cell / cols) + 1}`;
/** "h8": cột là chữ, hàng đếm từ dưới (Cờ caro, Cờ vua). */
const fromBottom = (cell: number, cols: number, rows: number) => `${letter(cell % cols)}${rows - Math.floor(cell / cols)}`;

/** Quân Shatranj, Makruk ghi theo cùng lối: F = firz, E = alfil, M = met, S = khon. */
const SAN_PIECE: Record<string, string> = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: '', firz: 'F', alfil: 'E', met: 'M', khon: 'S' };

function checkMark(after: Snapshot): string {
  if ((after.royal?.check ?? null) === null) return '';
  return after.terminal && after.winner !== null && after.royal!.stuck ? '#' : '+';
}

function san(before: Snapshot, move: Move, after: Snapshot): string {
  const { from, to } = movePath(move);
  if (move.action === 'castle') return `${to > from ? 'O-O' : 'O-O-O'}${checkMark(after)}`;
  const { cols, rows, cells } = before.board;
  const at = (c: number) => fromBottom(c, cols, rows);
  const piece = cells[from]?.piece ?? '';
  const capture = takenPiece(before, after) !== null;
  let text = SAN_PIECE[piece] ?? '';
  if (piece === 'pawn') {
    if (capture) text += letter(from % cols);
  } else {
    // Quân cùng loại khác cũng tới được ô này: thêm cột, hàng hoặc cả hai.
    const others = (before.legal ?? [])
      .map(movePath)
      .filter((m) => m.to === to && m.from !== from && cells[m.from]?.piece === piece);
    if (others.length) {
      if (others.every((m) => m.from % cols !== from % cols)) text += letter(from % cols);
      else if (others.every((m) => Math.floor(m.from / cols) !== Math.floor(from / cols))) text += at(from).slice(1);
      else text += at(from);
    }
  }
  text += `${capture ? 'x' : ''}${at(to)}`;
  const now = after.board.cells[to]?.piece ?? '';
  if (now !== piece) text += `=${SAN_PIECE[now] ?? ''}`;
  return text + checkMark(after);
}

const WXF_PIECE: Record<string, string> = { general: 'K', advisor: 'A', elephant: 'E', horse: 'H', chariot: 'R', cannon: 'C', soldier: 'P' };

/** WXF: quân, cột (đếm từ phải của bên đi), hướng (+ tiến, - lùi, . ngang), rồi cột đến hoặc số bước. */
function wxf(before: Snapshot, move: Move, after: Snapshot): string {
  const { from, to } = movePath(move);
  const { cols, cells } = before.board;
  const red = before.current_player === 0;
  const file = (c: number) => (red ? cols - (c % cols) : (c % cols) + 1);
  const row = (c: number) => Math.floor(c / cols);
  const ahead = (a: number, b: number) => (red ? row(a) - row(b) : row(b) - row(a));
  const piece = cells[from]?.piece ?? '';
  const name = WXF_PIECE[piece] ?? '?';
  // Nhiều quân cùng loại trên một cột: "+" là quân trước, "-" là quân sau, "=" là quân giữa.
  const column = cells
    .flatMap((c, i) => (c && c.piece === piece && c.owner === before.current_player && i % cols === from % cols ? [i] : []))
    .sort(ahead);
  const rank = column.indexOf(from);
  const who = column.length < 2 ? `${name}${file(from)}` : `${rank === 0 ? '+' : rank === column.length - 1 ? '-' : '='}${name}${file(from)}`;
  const forward = ahead(to, from) < 0;
  const straight = to % cols === from % cols;
  const op = row(to) === row(from) ? '.' : forward ? '+' : '-';
  const dest = op !== '.' && straight ? Math.abs(row(to) - row(from)) : file(to);
  return `${who}${op}${dest}${checkMark(after)}`;
}

/** Số ô 1-32 của PDN: ô sẫm đánh từ trên xuống, nên bên đi trước giữ ô 1-12. */
export const draughtsNumber = (cell: number) => Math.floor(cell / 2) + 1;

function morrisPoint(cell: number): string {
  const [r, c] = MORRIS_RC[cell]!;
  return `${letter(c)}${7 - r}`;
}

function sowName(seat: number, pit: number): string {
  return seat === 0 ? letter(pit).toUpperCase() : letter(pit);
}

function kalah(before: Snapshot, move: Move, after: Snapshot): string {
  const seat = before.current_player === 1 ? 1 : 0;
  const pit = Number(move.args['pit']);
  const name = sowName(seat, pit);
  if (after.terminal) return name;
  const b = kalahView(before);
  const a = kalahView(after);
  const last = a.last;
  if (last < 0 || last === storeIndex(seat, b.pits)) return name;
  const o = ownerOf(last, b.pits);
  const gain = a.stores[seat] - b.stores[seat];
  return o.seat === seat && o.pit >= 0 && (a.board[last] ?? 0) === 0 && gain > 0 ? `${name}x${gain}` : name;
}

function ludoPlace(progress: number): string {
  if (progress <= 50) return String(progress + 1);
  return progress < GOAL ? `h${progress - 50}` : 'G';
}

function ludo(before: Snapshot, move: Move, after: Snapshot): string {
  const seat = before.current_player ?? 0;
  const hit = capturedBetween(before, after).length ? 'x' : '';
  const index = Number(move.args['piece']);
  const progress = (s: Snapshot) => s.pieces?.find((p) => p.owner === seat && p.index === index)?.progress ?? -1;
  switch (move.action) {
    case 'chance': {
      const lost = !after.terminal && after.current_player !== seat && after.phase === 'start';
      return `${Number(move.args['outcome']) + 1}${lost ? ' –' : ''}`;
    }
    case 'enter':
      return `E${index + 1}${hit}`;
    case 'move':
      return `${index + 1}:${ludoPlace(progress(before))}-${ludoPlace(progress(after))}${hit}`;
    case 'pass':
      return '–';
    default:
      return '';
  }
}

function harvest(move: Move, after: Snapshot, locale: Locale): string {
  switch (move.action) {
    case 'chance':
      return String(after.vars.global['roll'] ?? Number(move.args['outcome']) + 1);
    case 'build': {
      const b = BUILDINGS[Number(move.args['kind'])];
      return b ? `+${varName(b, locale)}` : '+?';
    }
    case 'trade': {
      const give = RESOURCES[Number(move.args['give'])];
      const get = RESOURCES[Number(move.args['get'])];
      return give && get ? `${varName(give, locale)}→${varName(get, locale)}` : '→';
    }
    default:
      return '';
  }
}

/** Ký hiệu của một nước; chuỗi rỗng khi nước không cần ghi (tung xúc xắc, kết thúc lượt). */
export function compactMove(game: GameId, before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi', dots?: { rows: number; cols: number }): string {
  const { cols, rows } = before.board;
  const cell = () => Number(move.args['cell']);
  if (isChessLike(game) && game !== 'xiangqi') return san(before, move, after);
  if (game === 'xiangqi') return wxf(before, move, after);
  if (game === 'mnk') return fromBottom(cell(), cols, rows);
  if (game === 'mnk-gravity') return String((cell() % cols) + 1);
  if (game === 'reversi') return move.action === 'pass' ? 'pass' : fromTop(cell(), cols);
  if (game === 'draughts') {
    const { from, to, captured } = draughtsPath(move);
    return `${draughtsNumber(from)}${captured === null ? '-' : 'x'}${draughtsNumber(to)}`;
  }
  if (game === 'nine-mens-morris') {
    if (move.action === 'remove') return `x${morrisPoint(cell())}`;
    if (move.action === 'place') return morrisPoint(cell());
    return `${morrisPoint(Number(move.args['from']))}-${morrisPoint(Number(move.args['to']))}`;
  }
  if (isStepGame(game)) {
    const { from, to } = stepPath(game, move);
    const n = STEP_SIZE[game];
    const taken = game === 'co-ganh' ? flippedCells(before, after).length : before.board.cells[to] ? 1 : 0;
    if (game === 'co-ganh') return `${fromTop(from, n)}-${fromTop(to, n)}${taken ? `x${taken}` : ''}`;
    return `${fromTop(from, n)}${taken ? 'x' : '-'}${fromTop(to, n)}`;
  }
  if (isHuntGame(game)) {
    const { cols: w } = HUNT_SIZE[game];
    if (move.action === 'stop') return '';
    if (move.action === 'place') return fromTop(cell(), w);
    const { from, to } = huntPath(game, move)!;
    if (move.action === 'jump') return `${fromTop(from, w)}x${fromTop(to, w)}`;
    // Fanorona ghi A (ăn tiến) hoặc W (ăn lùi), Tafl ghi x, kèm số quân.
    const n = huntTaken(before, after).length;
    const mark = move.action === 'approach' ? 'A' : move.action === 'withdraw' ? 'W' : 'x';
    return `${fromTop(from, w)}-${fromTop(to, w)}${n ? `${mark}${n}` : ''}`;
  }
  if (isRaceGame(game)) return compactRace(game, before, move, after);
  if (game === 'nim') return `${letter(Number(move.args['heap'])).toUpperCase()}-${Number(move.args['count'])}`;
  if (game === 'kalah' || game === 'congkak') return kalah(before, move, after);
  if (game === 'oware') {
    const seat = before.current_player === 1 ? 1 : 0;
    const gain = after.vars.global['gain'] ?? 0;
    return `${sowName(seat, Number(move.args['pit']))}${gain > 0 ? `x${gain}` : ''}`;
  }
  if (game === 'o-an-quan') {
    const side = screenSide(before.current_player ?? 0, Number(move.args['dir']));
    const got = after.terminal ? null : sowOutcome(before, after);
    const taken = got ? [got.dan > 0 ? String(got.dan) : '', got.quan > 0 ? `${got.quan}Q` : ''].filter(Boolean).join('+') : '';
    return `${cell() + 1}${side === 'left' ? '←' : '→'}${taken ? `x${taken}` : ''}`;
  }
  if (game === 'dots-and-boxes') {
    const { rows: h, cols: w } = dots!;
    const e = edgeAt(Number(move.args['edge']), h, w);
    const dot = (r: number, c: number) => `${letter(c)}${r + 1}`;
    const end = e.orient === 'h' ? dot(e.r, e.c + 1) : dot(e.r + 1, e.c);
    const closed = newBoxes(dotsView(before, h, w).boxes, dotsView(after, h, w).boxes).length;
    return `${dot(e.r, e.c)}-${end}${closed ? `+${closed}` : ''}`;
  }
  if (game === 'harvest') return harvest(move, after, locale);
  return ludo(before, move, after);
}

/** Ghép các nước của một lượt: nhảy liên tiếp và bắt quân sau cối viết liền. */
export function compactTurnText(game: GameId, parts: readonly { move: Move; text: string }[]): string {
  let out = '';
  for (const { move, text } of parts) {
    if (!text) continue;
    if (!out) out = text;
    else if (move.action === 'jump') out += text.slice(text.indexOf('x'));
    else if (game === 'fanorona') out += text.slice(text.indexOf('-'));
    else if (game === 'nine-mens-morris' && move.action === 'remove') out += text;
    else if ((game === 'ludo' || isRaceGame(game)) && move.action === 'chance') out += `, ${text}`;
    else out += ` ${text}`;
  }
  return out;
}
