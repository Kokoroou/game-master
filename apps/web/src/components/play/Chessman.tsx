/** Quân Cờ vua, Shatranj, Makruk (nét tự vẽ, khung 40×40 tâm (0, 0)) và quân Cờ tướng (đĩa khắc chữ Hán). Tên quân nằm ở nhãn của ô. */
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
  // Shatranj: tướng phụ đội khăn, tượng là đầu voi có vòi và ngà.
  firz: {
    body: 'M-10 17v-4l3-3Q-4 4 -4.5 0H-7V-3H-5.5Q-9 -7 -6 -11Q-3 -14.5 0 -15Q3 -14.5 6 -11Q9 -7 5.5 -3H7V0H4.5Q4 4 7 10l3 3v4z',
    line: 'M-5.5 -3H5.5M-7 10H7M-5.5 -7.5Q0 -11.5 5.5 -7.5',
    dots: [[0, -16.5, 2]],
  },
  alfil: {
    body: 'M-9 17v-4l3-3Q-7 6 -8 3Q-10 8 -13 8.5Q-16 8.5 -16 5.5L-13.5 5.5Q-12 5 -12 -1Q-12 -14 0 -14.5Q12 -14 12 -2Q11.5 5 7 10l3 3v4z',
    line: 'M-6 10H7M1 -9Q9.5 -8 8 0Q5 5 1.5 1Q-1.5 -4 1 -9M-8 3L-4.5 4.5',
    eye: [-6, -5, 1.5],
  },
  // Makruk: quân hình tháp, cao dần từ met, khon tới vua; tốt là đĩa thấp.
  'makruk:king': {
    body: 'M-11 17v-4l3-3V6H-9V3h3V-1H-7V-4h3Q-3.5 -9 -1 -13L0 -19L1 -13Q3.5 -9 4 -4H7V-1H6V3H9V6H8v4l3 3v4z',
    line: 'M-8 10H8M-8 6H8M-6 -1H6',
  },
  khon: {
    body: 'M-11 17v-4l3-3Q-8.5 1 -4 -4L0 -13L4 -4Q8.5 1 8 10l3 3v4z',
    line: 'M-8 10H8M-7.5 5H7.5M-4 -4H4',
  },
  met: { body: 'M-9 17v-4l2.5-3Q-6.5 4 -3 1L0 -6L3 1Q6.5 4 6.5 10l2.5 3v4z', line: 'M-6.5 10H6.5M-3 1H3' },
  'makruk:pawn': { body: 'M-10 17v-4Q-10 5 0 4Q10 5 10 13v4z', line: 'M-10 13H10M-4 8.5Q0 7 4 8.5' },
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
  const s = SHAPE[`${game}:${piece}`] ?? SHAPE[piece];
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
