/**
 * Hiển thị Cờ vua, Cờ tướng, Shatranj và Makruk từ State của engine (ADR 0011). Mọi nước đều có `from` và `to` là chỉ số ô nên giao diện
 * chỉ lọc nước hợp lệ theo `from` rồi `to`; phong cấp là nhiều nước cùng `from`, `to`, khác `into`. Cách đi, chiếu, nhập
 * thành, bắt qua đường đều do engine quyết định; file này chỉ gọi tên và so State.
 */
import type { Locale } from '../i18n';
import type { Move } from './EngineClient';
import { cellText } from './mnk';
import type { GameId } from './specs';
import type { Snapshot } from './WasmEngine';

export const CHESS_LIKE_IDS = ['chess', 'xiangqi', 'shatranj', 'makruk'] as const satisfies readonly GameId[];
export type ChessLikeId = (typeof CHESS_LIKE_IDS)[number];
export function isChessLike(g: GameId): g is ChessLikeId {
  return (CHESS_LIKE_IDS as readonly GameId[]).includes(g);
}

const NAMES: Record<ChessLikeId, Record<string, readonly [vi: string, en: string]>> = {
  chess: { king: ['vua', 'king'], queen: ['hậu', 'queen'], rook: ['xe', 'rook'], bishop: ['tượng', 'bishop'], knight: ['mã', 'knight'], pawn: ['tốt', 'pawn'] },
  xiangqi: {
    general: ['tướng', 'general'], advisor: ['sĩ', 'advisor'], elephant: ['tượng', 'elephant'], horse: ['mã', 'horse'],
    chariot: ['xe', 'chariot'], cannon: ['pháo', 'cannon'], soldier: ['tốt', 'soldier'],
  },
  shatranj: { king: ['vua', 'king'], firz: ['tướng phụ', 'counsellor'], rook: ['xe', 'rook'], alfil: ['tượng', 'elephant'], knight: ['mã', 'knight'], pawn: ['tốt', 'pawn'] },
  makruk: { king: ['vua', 'king'], met: ['met', 'met'], rook: ['xe', 'boat'], khon: ['khon', 'khon'], knight: ['mã', 'horse'], pawn: ['tốt', 'pawn'] },
};

export function pieceName(game: ChessLikeId, piece: string, locale: Locale = 'vi'): string {
  return NAMES[game][piece]?.[locale === 'en' ? 1 : 0] ?? piece;
}

/** Chữ Hán trên quân Cờ tướng: [Đỏ, Đen]. */
export const XIANGQI_CHAR: Record<string, readonly [string, string]> = {
  general: ['帥', '將'], advisor: ['仕', '士'], elephant: ['相', '象'], horse: ['傌', '馬'],
  chariot: ['俥', '車'], cannon: ['炮', '砲'], soldier: ['兵', '卒'],
};

/** Đối số `into` của nước phong cấp trong `games/chess/spec.json`. */
export const PROMOTE_INTO = ['queen', 'rook', 'bishop', 'knight'] as const;

/** Tên ô: bàn 8×8 ghi "e4" (ô 0 là a8), Cờ tướng ghi "hàng 10, cột 5". */
export function squareText(game: ChessLikeId, cell: number, locale: Locale = 'vi'): string {
  return game !== 'xiangqi' ? `${'abcdefgh'[cell % 8]}${8 - Math.floor(cell / 8)}` : cellText(cell, 9, locale);
}

/** Quân đi được → (ô đến → các nước; nhiều hơn một khi phải chọn quân phong cấp). */
export type ChessLikeTargets = Map<number, Map<number, Move[]>>;

export function chessLikeTargets(legal: readonly Move[]): ChessLikeTargets {
  const out: ChessLikeTargets = new Map();
  for (const m of legal) {
    const { from, to } = movePath(m);
    const dest = out.get(from) ?? new Map<number, Move[]>();
    dest.set(to, [...(dest.get(to) ?? []), m]);
    out.set(from, dest);
  }
  return out;
}

export function movePath(move: Move): { from: number; to: number } {
  return { from: Number(move.args['from']), to: Number(move.args['to']) };
}

/** Quân bị bắt ở nước vừa đi và ô nó đứng (bắt qua đường: khác ô đến), hoặc null. */
export function takenPiece(before: Snapshot, after: Snapshot): { cell: number; piece: string; owner: number } | null {
  const mover = before.current_player;
  const cell = before.board.cells.findIndex((c, i) => c !== null && c.owner !== mover && after.board.cells[i]?.owner !== c.owner);
  return cell < 0 ? null : { cell, ...before.board.cells[cell]! };
}

export function pieceCount(snap: Snapshot, seat: number): number {
  return snap.board.cells.filter((c) => c?.owner === seat).length;
}

const article = (noun: string) => `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`;

/** Câu mô tả một nước (không chủ ngữ): "đi mã từ g1 tới f3", "đi hậu từ h5 tới f7, ăn tốt, chiếu hết". */
export function describeChessLikeMove(game: ChessLikeId, before: Snapshot, move: Move, after: Snapshot, locale: Locale = 'vi'): string {
  const en = locale === 'en';
  const { from, to } = movePath(move);
  const name = (piece: string) => pieceName(game, piece, locale);
  const [a, b] = [squareText(game, from, locale), squareText(game, to, locale)];
  const parts: string[] = [];
  if (move.action === 'castle') {
    const short = to > from;
    parts.push(en ? `castled ${short ? 'kingside' : 'queenside'} (king from ${a} to ${b})` : `nhập thành ${short ? 'gần' : 'xa'} (vua từ ${a} tới ${b})`);
  } else {
    const piece = name(before.board.cells[from]?.piece ?? '');
    parts.push(en ? `moved the ${piece} from ${a} to ${b}` : `đi ${piece} từ ${a} tới ${b}`);
  }
  const taken = takenPiece(before, after);
  if (taken) {
    const passing = move.action === 'en_passant';
    parts.push(en ? `capturing ${article(name(taken.piece))}${passing ? ' en passant' : ''}` : `ăn ${name(taken.piece)}${passing ? ' qua đường' : ''}`);
  }
  // Shatranj, Makruk: tốt tự phong ngay trong nước `move`.
  if (after.board.cells[to]?.piece !== before.board.cells[from]?.piece && move.action !== 'castle') {
    const into = name(after.board.cells[to]?.piece ?? '');
    parts.push(en ? `promoting to ${article(into)}` : `phong ${into}`);
  }
  const check = (after.royal?.check ?? null) !== null;
  const won = after.terminal && after.winner !== null;
  const stuck = after.royal?.stuck ?? true;
  if (check) parts.push(won && stuck ? (en ? 'checkmate' : 'chiếu hết') : en ? 'check' : 'chiếu');
  else if (won && stuck) parts.push(en ? 'leaving no legal move' : 'đối thủ hết nước đi');
  // Shatranj: thắng khi một bên chỉ còn vua.
  if (won && !stuck) parts.push(after.winner === before.current_player ? (en ? 'baring the king' : 'đối thủ chỉ còn vua') : en ? 'left with a bare king' : 'vẫn chỉ còn vua');
  return parts.join(', ');
}
