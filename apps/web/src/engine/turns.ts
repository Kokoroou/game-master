/** Gom nước đi thành lượt và viết câu mô tả cho danh sách nước và thông báo `aria-live`. */
import type { Locale } from '../i18n';
import type { SeatKind } from './bots';
import type { GameState } from './EngineClient';
import { describeChessLikeMove, isChessLike } from './chessLike';
import { compactMove, compactTurnText } from './compactNotation';
import { describeDotsMove } from './dots';
import { describeDraughtsMove } from './draughts';
import { describeHarvestMove } from './harvest';
import { describeHuntMove, isHuntGame } from './hunt';
import { describeCongkakMove, describeKalahMove } from './kalah';
import { capitalize, colorName, describeLudoMove, joinTurnParts } from './ludo';
import { cellText, dropText, MARK } from './mnk';
import { describeMorrisMove } from './morris';
import { describeNimMove } from './nim';
import { describeOAnQuanMove } from './oAnQuan';
import { describeOwareMove } from './oware';
import { describeRaceMove, isRaceGame } from './race';
import { describeReversiMove } from './reversi';
import { sideName, sideOf } from './sides';
import { effectiveParams, isGridGame, type GameId } from './specs';
import { describeStepMove, isStepGame } from './steps';
import { snapshotOf } from './WasmEngine';

export interface Turn {
  seat: number;
  /** Lượt gồm các nước làm `states[start]` thành `states[end]`. */
  start: number;
  end: number;
  /** Câu không chủ ngữ, ví dụ "gieo được 6, ra ngựa số 1". */
  text: string;
  /** Ký hiệu gọn của cả lượt, ví dụ "Nf3", "11-15". */
  short: string;
}

export function symbolOf(gameId: GameId, seat: number, locale: Locale = 'vi'): string {
  const side = sideOf(gameId, seat);
  if (side) return sideName(side, locale);
  return isGridGame(gameId) ? (MARK[seat] ?? '?') : colorName(seat, locale);
}

/**
 * "Bạn (X)", "Bot (O)", "Người chơi đỏ", "Bot xanh lá"… (viết thường chữ đầu nếu là "bot"/"người").
 * `neutral`: người xem không ngồi trong ván (trang quản trị), nên không bao giờ gọi là "bạn".
 */
export function whoName(gameId: GameId, seat: number, seats: readonly SeatKind[], locale: Locale = 'vi', neutral = false): string {
  const humans = neutral ? 2 : seats.filter((k) => k === 'human').length;
  const sym = symbolOf(gameId, seat, locale);
  if (locale === 'en') {
    if (seats[seat] === 'human') return humans === 1 ? `you (${sym})` : isGridGame(gameId) ? `player ${sym}` : `${sym} player`;
    return isGridGame(gameId) ? `bot (${sym})` : `${sym} bot`;
  }
  if (seats[seat] === 'human') return humans === 1 ? `bạn (${sym})` : `người chơi ${sym}`;
  return isGridGame(gameId) ? `bot (${sym})` : `bot ${sym}`;
}

/** Người được nhắc là chính người chơi ("bạn"/"you") hay không. */
export function isYou(seat: number, seats: readonly SeatKind[]): boolean {
  return seats[seat] === 'human' && seats.filter((k) => k === 'human').length === 1;
}

function describe(gameId: GameId, states: readonly GameState[], i: number, locale: Locale): string {
  const before = snapshotOf(states[i - 1]!);
  const after = snapshotOf(states[i]!);
  const move = states[i]!.moves[i - 1]!;
  if (gameId === 'mnk') {
    const where = cellText(Number(move.args['cell']), before.board.cols, locale);
    return locale === 'en' ? `placed at ${where}` : `đặt quân ở ${where}`;
  }
  if (gameId === 'mnk-gravity') return dropText(Number(move.args['cell']), before.board.cols, locale);
  if (gameId === 'harvest') return describeHarvestMove(before, move, after, locale);
  if (gameId === 'kalah') return describeKalahMove(before, move, after, locale);
  if (gameId === 'congkak') return describeCongkakMove(before, move, after, locale);
  if (gameId === 'nim') return describeNimMove(move, after, locale);
  if (isRaceGame(gameId)) return describeRaceMove(gameId, before, move, after, locale);
  if (gameId === 'o-an-quan') return describeOAnQuanMove(before, move, after, locale);
  if (gameId === 'nine-mens-morris') return describeMorrisMove(move, after, locale);
  if (gameId === 'reversi') return describeReversiMove(before, move, after, locale);
  if (gameId === 'draughts') return describeDraughtsMove(before, move, after, locale);
  if (gameId === 'oware') return describeOwareMove(before, move, after, locale);
  if (isChessLike(gameId)) return describeChessLikeMove(gameId, before, move, after, locale);
  if (isStepGame(gameId)) return describeStepMove(gameId, before, move, after, locale);
  if (isHuntGame(gameId)) return describeHuntMove(gameId, before, move, after, locale);
  if (gameId === 'dots-and-boxes') {
    const p = effectiveParams('dots-and-boxes', states[i]!.params);
    return describeDotsMove(before, move, after, p['rows']!, p['cols']!, locale);
  }
  return describeLudoMove(before, move, after, locale);
}

function shortOf(gameId: GameId, states: readonly GameState[], i: number, locale: Locale): string {
  const dots = gameId === 'dots-and-boxes' ? effectiveParams('dots-and-boxes', states[i]!.params) : null;
  const size = dots ? { rows: dots['rows']!, cols: dots['cols']! } : undefined;
  return compactMove(gameId, snapshotOf(states[i - 1]!), states[i]!.moves[i - 1]!, snapshotOf(states[i]!), locale, size);
}

function seatBefore(states: readonly GameState[], i: number): number {
  return Math.max(0, snapshotOf(states[i - 1]!).current_player ?? 0);
}

/**
 * Lượt của cả ván. Tăng dần: truyền `prev` (lượt đã tính cho tiền tố của `states`) để chỉ tính lại lượt cuối.
 */
export function buildTurns(gameId: GameId, states: readonly GameState[], prev: readonly Turn[] = [], locale: Locale = 'vi'): Turn[] {
  const keep = prev.filter((t) => t.end < states.length).slice(0, -1);
  let i = keep.length ? keep[keep.length - 1]!.end + 1 : 1;
  const out = keep.slice();
  while (i < states.length) {
    const seat = seatBefore(states, i);
    const start = i - 1;
    const parts = [];
    const short = [];
    while (i < states.length && seatBefore(states, i) === seat) {
      parts.push({ move: states[i]!.moves[i - 1]!, text: describe(gameId, states, i, locale) });
      short.push({ move: states[i]!.moves[i - 1]!, text: shortOf(gameId, states, i, locale) });
      i++;
    }
    out.push({ seat, start, end: i - 1, text: joinTurnParts(parts), short: compactTurnText(gameId, short) });
  }
  return out;
}

export function turnSentence(gameId: GameId, turn: Turn, seats: readonly SeatKind[], locale: Locale = 'vi', neutral = false): string {
  return `${capitalize(whoName(gameId, turn.seat, seats, locale, neutral))} ${turn.text}.`;
}
