/** Quân Cờ vua (nét tự vẽ, khung 40×40 tâm (0, 0)) và quân Cờ tướng (đĩa khắc chữ Hán). Tên quân nằm ở nhãn của ô. */
import { XIANGQI_CHAR, type ChessLikeId } from '../../engine/chessLike';
import type { Side } from '../../engine/sides';
import Disc from './Disc';

/** `body`: hình đặc; `line`: nét chi tiết; `dots`: chấm tròn [x, y, r] có viền. */
const SHAPE: Record<string, { body: string; line?: string; dots?: readonly (readonly [number, number, number])[]; eye?: readonly [number, number, number] }> = {
  pawn: { body: 'M-10 17v-4q0-3 3-4q4-5 4-11h-3v-3h3.2a6 6 0 1 1 5.6 0h3.2v3h-3q0 6 4 11q3 1 3 4v4z', line: 'M-7 9H7' },
  rook: { body: 'M-12 17v-4l3-3v-14l-3-3v-9h5v4h4.5v-4h5v4h4.5v-4h5v9l-3 3v14l3 3v4z', line: 'M-9 -4H9M-9 10H9' },
  bishop: {
    dots: [[0, -16.5, 2.4]],
    body: 'M-12 17v-3q6-1 8-4h-2v-3h2q-4-4-4-9q0-7 8-13q8 6 8 13q0 5-4 9h2v3h-2q2 3 8 4v3z',
    line: 'M0 -9v8M-3.5 -5.5h7M-4 7H4M-4 10H4',
  },
  queen: {
    body: 'M-11 17V13L-9 8L-15 -9L-7.5 -1L-7.5 -13L-2.5 -2L0 -15L2.5 -2L7.5 -13L7.5 -1L15 -9L9 8L11 13V17Z',
    line: 'M-9 8H9M-11 13H11',
    dots: [[-15, -10, 2.2], [-7.5, -14, 2.2], [0, -16, 2.2], [7.5, -14, 2.2], [15, -10, 2.2]],
  },
  king: {
    body: 'M-1.6 -4V-11H-5V-14H-1.6V-18H1.6V-14H5V-11H1.6V-4ZM-11 17V13L-9 8C-17 3 -16 -7 -8 -7Q-2.5 -7 0 -2Q2.5 -7 8 -7C16 -7 17 3 9 8L11 13V17Z',
    line: 'M0 -2V8M-9 8H9M-11 13H11',
  },
  knight: {
    body: 'M-10 17C-10 9 -3 8 -2 0Q-5 3 -8.5 3L-11 6Q-15 6 -16 1L-10.5 -8Q-10 -12 -7 -14L-7.5 -19L-3 -15.5Q7 -15 10.5 -4Q13 4 12 17Z',
    line: 'M-1 -11Q6 -8 7 4M-10 13H12',
    eye: [-6.5, -8.5, 1.5],
  },
};

export default function Chessman({ game, piece, side, cx, cy, r }: { game: ChessLikeId; piece: string; side: Side; cx: number; cy: number; r: number }) {
  if (game === 'xiangqi') {
    return (
      <g aria-hidden="true">
        <Disc side={side} cx={cx} cy={cy} r={r} />
        <text className={`xq-char xq-char-${side}`} x={cx} y={cy} fontSize={r * 1.12} dominantBaseline="central" textAnchor="middle" lang="zh-Hant">
          {XIANGQI_CHAR[piece]?.[side === 'red' ? 0 : 1]}
        </text>
      </g>
    );
  }
  const s = SHAPE[piece];
  if (!s) return null;
  return (
    <g className={`cm cm-${side}`} transform={`translate(${cx} ${cy}) scale(${r / 20})`} aria-hidden="true">
      <path d={s.body} />
      {s.dots?.map(([x, y, d]) => <circle key={`${x}`} cx={x} cy={y} r={d} />)}
      {s.line && <path className="cm-line" d={s.line} />}
      {s.eye && <circle className="cm-dot" cx={s.eye[0]} cy={s.eye[1]} r={s.eye[2]} />}
    </g>
  );
}
