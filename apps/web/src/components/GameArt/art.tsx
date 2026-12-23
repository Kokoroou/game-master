// Hình đại diện cho mọi game của trang: id là slug trang Hướng dẫn (`caro`, `phom`…). Game engine (`mnk`…) dùng chung
// hình qua `GAME_SLUG`. Tất cả tự vẽ, không dùng ảnh phát hành hay logo của game nào.
import type { ReactNode } from 'react';
import type { GameId } from '../../engine/specs';
import { GAME_THUMB } from '../../lib/gameThumbs';
import type { Thumb } from '../../lib/lineageDetails';
import MiniBoard, { boardSize, type BoardSpec } from './MiniBoard';
import { Card, Die, Domino, Fan, Flower, Sowing, SuitMark, Tile } from './parts';

export type Art = { thumb: Thumb } | { draw: () => ReactNode };

/** Đặt một bàn thu nhỏ vào giữa khung 72×72. */
const board = (b: BoardSpec): Art => ({
  draw: () => {
    const { width, height } = boardSize(b);
    const k = 62 / Math.max(width, height);
    return (
      <g transform={`translate(${(72 - width * k) / 2} ${(72 - height * k) / 2}) scale(${k})`}>
        <MiniBoard b={b} />
      </g>
    );
  },
});
const draw = (node: ReactNode): Art => ({ draw: () => node });
const fan = (...cards: string[]) => draw(<Fan cards={cards} y={20} />);
const engine = (id: GameId): Art => ({ thumb: GAME_THUMB[id] });

const hex = (x: number, y: number, r: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return `${i ? 'L' : 'M'}${(x + r * Math.cos(a)).toFixed(2)} ${(y + r * Math.sin(a)).toFixed(2)}`;
  }).join('') + 'z';

/** Điểm của bàn sao sáu cánh (121 điểm), tâm (0, 0), khoảng cách 1; `arm` 0..5 hoặc -1 (lục giác giữa). */
export function starPoints(): { x: number; y: number; arm: number }[] {
  const out: { x: number; y: number; arm: number }[] = [];
  for (let q = -8; q <= 8; q++)
    for (let r = -8; r <= 8; r++) {
      const s = -q - r;
      const up = q >= -4 && r >= -4 && s >= -4;
      const down = q <= 4 && r <= 4 && s <= 4;
      if (!up && !down) continue;
      const arm = q > 4 ? 0 : r < -4 ? 1 : s > 4 ? 2 : q < -4 ? 3 : r > 4 ? 4 : s < -4 ? 5 : -1;
      out.push({ x: q + r / 2, y: (r * Math.sqrt(3)) / 2, arm });
    }
  return out;
}

export const ART: Record<string, Art> = {
  caro: engine('mnk'),
  'tha-4-quan': engine('mnk-gravity'),
  ludo: engine('ludo'),
  'mua-vu': engine('harvest'),
  kalah: engine('kalah'),
  'o-an-quan': engine('o-an-quan'),
  'noi-diem-tao-o': engine('dots-and-boxes'),
  'co-mill': engine('nine-mens-morris'),
  'co-lat': engine('reversi'),
  'co-dam': engine('draughts'),
  'co-ganh': engine('co-ganh'),
  oware: engine('oware'),
  'dot-pha': engine('breakthrough'),
  'cao-va-cho-san': engine('fox-and-hounds'),
  'co-vua': engine('chess'),
  'co-tuong': engine('xiangqi'),

  backgammon: { thumb: { kind: 'glyph', glyph: 'backgammon' } },
  go: { thumb: { kind: 'glyph', glyph: 'go' } },
  shogi: { thumb: { kind: 'glyph', glyph: 'shogi' } },
  pachisi: { thumb: { kind: 'race', seats: 4, pieces: 4, mark: 'cowrie' } },
  'ludo-classic': { thumb: { kind: 'race', seats: 4, pieces: 4, mark: 'one-home' } },

  alquerque: board({ w: 5, h: 5, mode: 'points', diag: 'alt', pieces: ['bbbbb', 'bbbbb', 'bb.ww', 'wwwww', 'wwwww'] }),
  'bagh-chal': board({ w: 5, h: 5, mode: 'points', diag: 'alt', pieces: ['r...r', '..w..', '.w.w.', '..w..', 'r...r'] }),
  fanorona: board({ w: 9, h: 5, mode: 'points', diag: 'alt', pieces: ['bbbbbbbbb', 'bbbbbbbbb', 'bwbw.bwbw', 'wwwwwwwww', 'wwwwwwwww'] }),
  'fox-and-geese': board({ w: 7, h: 7, mode: 'points', pieces: ['  www  ', '  www  ', 'wwwwwww', '...f...', '.......', '  ...  ', '  ...  '] }),
  tafl: board({
    w: 11, h: 11, mode: 'cells', marks: [[0, 0], [10, 0], [0, 10], [10, 10]],
    pieces: ['...bbbbb...', '.....b.....', '...........', 'b....w....b', 'b...www...b', 'bb.wwkww.bb', 'b...www...b', 'b....w....b', '...........', '.....b.....', '...bbbbb...'],
  }),
  halma: board({
    w: 8, h: 8, mode: 'cells', arrows: [[2, 5, 4, 3]],
    pieces: ['.....uuu', '......uu', '.......u', '........', '...w....', 'r.r.....', 'rr......', 'rrr.....'],
  }),
  'international-draughts': board({
    w: 10, h: 10, mode: 'cells', checker: true,
    pieces: ['.b.b.b.b.b', 'b.b.b.b.b.', '.b.b.b.b.b', 'b.b.b.b.b.', '..........', '..........', '.w.w.w.w.w', 'w.w.w.w.w.', '.w.w.w.w.w', 'w.w.w.w.w.'],
  }),
  janggi: board({
    w: 9, h: 10, mode: 'points', palaces: true,
    chars: [[4, 1, '漢', 'r'], [4, 8, '楚', 'b'], [1, 2, '包', 'r'], [7, 2, '包', 'r'], [1, 7, '包', 'b'], [7, 7, '包', 'b'], [0, 0, '車', 'r'], [8, 0, '車', 'r'], [0, 9, '車', 'b'], [8, 9, '車', 'b']],
  }),
  makruk: board({
    w: 8, h: 8, mode: 'cells', checker: true,
    pieces: ['........', '........', 'bbbbbbbb', '........', '........', 'wwwwwwww', '........', '........'],
    men: [[0, 7, 'rook', 'white'], [1, 7, 'knight', 'white'], [2, 7, 'bishop', 'white'], [3, 7, 'king', 'white'], [4, 7, 'queen', 'white'], [7, 0, 'rook', 'black'], [4, 0, 'king', 'black'], [3, 0, 'queen', 'black']],
  }),
  shatranj: board({
    w: 4, h: 4, mode: 'cells', checker: true, dots: [[0, 1], [2, 1]],
    men: [[1, 2, 'queen', 'white'], [3, 3, 'king', 'white'], [2, 0, 'bishop', 'black'], [0, 3, 'rook', 'white']],
  }),
  chess960: board({
    w: 4, h: 4, mode: 'cells', checker: true, arrows: [[0, 2, 3, 2], [3, 1, 0, 1]],
    men: [[0, 3, 'bishop', 'white'], [1, 3, 'king', 'white'], [2, 3, 'knight', 'white'], [3, 3, 'rook', 'white'], [1, 0, 'queen', 'black'], [2, 0, 'bishop', 'black']],
  }),
  jungle: board({
    w: 7, h: 9, mode: 'cells', water: [[1, 3], [2, 3], [4, 3], [5, 3], [1, 4], [2, 4], [4, 4], [5, 4], [1, 5], [2, 5], [4, 5], [5, 5]],
    marks: [[3, 0], [3, 8]], dots: [[2, 0], [4, 0], [3, 1], [2, 8], [4, 8], [3, 7]],
    pieces: ['.......', '.......', 'u.....u', '.......', '.......', '.......', 'r.....r', '.......', '.......'],
  }),
  luzhanqi: board({
    w: 5, h: 6, mode: 'points', marks: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
    pieces: ['??K??', '?.?.?', '??.??', '?.?.?', '.....', '.....'],
  }),
  renju: board({ w: 7, h: 7, mode: 'points', crosses: [[3, 3]], pieces: ['.......', '...b...', '...b...', '.bb..w.', '...w...', '..w....', '.......'] }),
  'co-up': board({
    w: 5, h: 4, mode: 'points',
    pieces: ['??.??', '.....', '.?.?.', '?...?'],
    chars: [[2, 0, '帥', 'r']],
  }),

  'chinese-checkers': draw(
    <g transform="translate(36 36) scale(4.4)">
      {starPoints().map((p, i) => (
        <circle key={i} className={p.arm === 1 ? 'gd-fill-p2' : p.arm === 4 ? 'gd-fill-p1' : p.arm >= 0 ? 'gd-fill-grid' : 'gd-hole'} cx={p.x} cy={p.y} r="0.38" />
      ))}
    </g>,
  ),
  hex: draw(
    <g>
      {Array.from({ length: 25 }, (_, i) => {
        const c = i % 5;
        const r = Math.floor(i / 5);
        const on = [2, 7, 11, 16, 21].includes(i);
        const off = [6, 8, 12, 13].includes(i);
        return <path key={i} className={on ? 'gd-fill-p1' : off ? 'gd-fill-p2' : 'gd-pit'} d={hex(11 + c * 9 + r * 4.5, 19 + r * 7.8, 5.2)} />;
      })}
    </g>,
  ),
  congkak: draw(<Sowing n={7} seeds={2} stores />),
  nim: draw(
    <g>
      {[3, 5, 7].map((n, r) => Array.from({ length: n }, (_, i) => <ellipse key={`${r}-${i}`} className={r === 1 ? 'gd-fill-p2' : r ? 'gd-fill-p3' : 'gd-fill-p1'} cx={36 + (i - (n - 1) / 2) * 8.6} cy={20 + r * 16} rx="3.8" ry="5.6" />))}
    </g>,
  ),
  dominoes: draw(
    <g>
      <Domino x={9} y={18} a={6} b={4} />
      <Domino x={36} y={27} a={4} b={2} rot={90} />
    </g>,
  ),
  mahjong: draw(
    <g>
      <Tile x={8} y={22} face="dots" />
      <Tile x={27} y={22} face="bars" />
      <Tile x={46} y={22}>
        <text className="gd-rank gd-red" x="8.5" y="18" textAnchor="middle" fontSize="13">中</text>
      </Tile>
    </g>,
  ),
  'riichi-mahjong': draw(
    <g>
      <Tile x={8} y={14} face="bars" />
      <Tile x={27} y={14}>
        <text className="gd-rank" x="8.5" y="18" textAnchor="middle" fontSize="13">東</text>
      </Tile>
      <Tile x={46} y={14} face="dots" />
      <rect className="gd-card" x="12" y="52" width="48" height="7" rx="3.5" />
      <circle className="gd-fill-p1" cx="36" cy="55.5" r="2.2" />
    </g>,
  ),
  'liars-dice': draw(
    <g>
      <path className="gd-wood" d="M10 58l6-36q11-7 22 0l6 36z" />
      <ellipse className="gd-line" cx="27" cy="22" rx="11" ry="3" />
      <Die x={42} y={40} n={5} size={17} />
      <Die x={50} y={20} n={3} size={15} />
      <text className="gd-rank" x="27" y="45" textAnchor="middle" fontSize="16">?</text>
    </g>,
  ),
  yunnori: draw(
    <g>
      {[0, 1, 2, 3].map((i) => (
        <g key={i} transform={`translate(${12 + i * 13} 12) rotate(${[-8, 5, -3, 10][i]} 4 24)`}>
          <rect className="gd-wood" width="9" height="48" rx="4.5" />
          {i !== 2 && [12, 24, 36].map((y) => <path key={y} className="gd-stroke-ink" d={`M2.5 ${y - 2.5}l4 5m0-5l-4 5`} />)}
        </g>
      ))}
    </g>,
  ),
  'royal-game-of-ur': draw(
    <g>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((c) =>
        [0, 1, 2].map((r) => {
          if (r !== 1 && (c === 4 || c === 5)) return null;
          const star = (c === 0 || c === 6) && r !== 1 ? true : c === 3 && r === 1;
          return (
            <g key={`${c}-${r}`}>
              <rect className={star ? 'gd-mark' : 'gd-card'} x={4 + c * 8} y={24 + r * 8} width="8" height="8" />
              {star && <circle className="gd-fill-p4" cx={8 + c * 8} cy={28 + r * 8} r="2" />}
            </g>
          );
        }),
      )}
      <path className="gd-fill-p2" d="M20 66l7-12 7 12z" />
      <path className="gd-fill-p1" d="M40 66l7-12 7 12z" />
    </g>,
  ),
  'game-of-the-goose': draw(
    <g>
      <path className="gd-track" d="M36 36h8v8H28V28h24v24H20V20h40v40H12V12h40" />
      <circle className="gd-fill-p4" cx="36" cy="36" r="4" />
      <path className="gd-goose" d="M10 62q2-8 10-7q1-8 5-8q4 0 3 4h-3q0 4 0 6q6 8-4 11q-9 1-11-6z" />
    </g>,
  ),
  'snakes-and-ladders': draw(
    <g>
      {Array.from({ length: 36 }, (_, i) => (
        <rect key={i} className={(i + Math.floor(i / 6)) % 2 ? 'gd-cell gd-dark' : 'gd-cell'} x={6 + (i % 6) * 10} y={6 + Math.floor(i / 6) * 10} width="10" height="10" />
      ))}
      <path className="gd-stroke-p4" d="M14 62l12-38M24 64l12-38M17 53l10 3M20 44l10 3M23 35l10 3" />
      <path className="gd-snake" d="M56 12c-18 2 4 16-8 24s-2 20 8 24" />
      <circle className="gd-fill-p3" cx="56" cy="12" r="4" />
    </g>,
  ),

  belote: fan('Js', '9s', 'As'),
  'big-two': fan('3d', 'Ks', '2s'),
  blackjack: draw(
    <g>
      <Card c="As" x={13} y={14} rot={-8} w={24} />
      <Card c="Kh" x={34} y={14} rot={8} w={24} />
      <text className="gd-rank gd-badge" x="36" y="64" textAnchor="middle" fontSize="13">21</text>
    </g>,
  ),
  canasta: draw(
    <g>
      {['7s', '7h', '7d', '7c', '7s', '7h', '7d'].map((c, i) => <Card key={i} c={c} x={5 + i * 7} y={21} />)}
    </g>,
  ),
  'contract-bridge': draw(
    <g>
      <Card c="As" x={27} y={3} w={18} />
      <Card c="Kh" x={4} y={24} w={18} />
      <Card c="Qd" x={50} y={24} w={18} />
      <Card c="Jc" x={27} y={44} w={18} />
    </g>,
  ),
  'crazy-eights': draw(
    <g>
      <Card c="8h" x={24} y={12} w={24} />
      {(['s', 'h', 'c', 'd'] as const).map((s, i) => <SuitMark key={s} s={s} x={[11, 61, 11, 61][i]!} y={[22, 22, 50, 50][i]!} size={11} />)}
    </g>,
  ),
  cribbage: draw(
    <g>
      <Card c="5h" x={14} y={6} />
      <Card c="Js" x={36} y={6} />
      <rect className="gd-wood" x="6" y="43" width="60" height="22" rx="5" />
      {Array.from({ length: 10 }, (_, i) => [50, 58].map((cy) => <circle key={`${i}-${cy}`} className={(cy === 50 && i === 6) || (cy === 58 && i === 4) ? (cy === 50 ? 'gd-fill-p1' : 'gd-fill-p2') : 'gd-pit'} cx={11 + i * 5.6} cy={cy} r="2" />))}
    </g>,
  ),
  'dou-dizhu': draw(
    <g>
      <Fan cards={['2s', '2h', '2d']} y={26} />
      <path className="gd-fill-p4" d="M22 19l-1-13 8 6 7-9 7 9 8-6-1 13z" />
    </g>,
  ),
  durak: draw(
    <g>
      <Card c="9h" x={18} y={18} w={24} />
      <Card c="Kh" x={28} y={20} rot={24} w={24} />
      <path className="gd-stroke-p1" d="M8 62h24m-8-6l8 6-8 6" />
    </g>,
  ),
  'gin-rummy': draw(
    <g>
      <Card c="4c" x={6} y={10} w={19} />
      <Card c="5c" x={20} y={10} w={19} />
      <Card c="6c" x={34} y={10} w={19} />
      <path className="gd-line" d="M6 44h47" />
      <Card c="Kd" x={46} y={36} rot={10} w={19} />
      <text className="gd-rank gd-badge" x="22" y="62" textAnchor="middle" fontSize="12">gin</text>
    </g>,
  ),
  'go-stop': draw(
    <g>
      <Flower x={6} y={20} kind="ribbon" />
      <Flower x={27} y={14} kind="bloom" />
      <Flower x={48} y={20} kind="moon" />
      <text className="gd-rank gd-badge" x="36" y="62" textAnchor="middle" fontSize="11">Go?</text>
    </g>,
  ),
  'koi-koi': draw(
    <g>
      <Flower x={14} y={21} kind="moon" />
      <Flower x={39} y={21} kind="leaf" />
      <path className="gd-stroke-p4" d="M20 14q16-10 32 0m-32 46q16 10 32 0" />
    </g>,
  ),
  hearts: draw(
    <g>
      <Card c="Qs" x={12} y={16} rot={-10} w={24} />
      <SuitMark s="h" x={50} y={28} size={22} />
      <SuitMark s="h" x={56} y={52} size={13} />
    </g>,
  ),
  spades: draw(
    <g>
      <SuitMark s="s" x={36} y={32} size={42} />
      <text className="gd-rank" x="36" y="64" textAnchor="middle" fontSize="11">0–13</text>
    </g>,
  ),
  'mau-binh': draw(
    <g>
      {[5, 5, 3].map((n, r) => Array.from({ length: n }, (_, i) => <Card key={`${r}-${i}`} c="?" w={11} x={36 - (n * 12) / 2 + i * 12} y={8 + r * 19} />))}
    </g>,
  ),
  phom: draw(
    <g>
      <Card c="5h" x={6} y={20} />
      <Card c="6h" x={19} y={20} />
      <Card c="7h" x={32} y={20} />
      <Card c="?" x={47} y={28} rot={12} w={18} />
    </g>,
  ),
  president: draw(
    <g>
      <Fan cards={['As', 'Ah']} y={29} />
      <path className="gd-fill-p4" d="M24 22l-3-14 9 7 6-10 6 10 9-7-3 14z" />
      <rect className="gd-fill-p4" x="24" y="24" width="24" height="3" rx="1.5" />
    </g>,
  ),
  rummy: fan('9s', '9h', '9d'),
  scopa: draw(
    <g>
      <Card c="7d" x={12} y={14} rot={-6} w={24} />
      {[[47, 22], [58, 36], [46, 50]].map(([x, y]) => (
        <g key={y}>
          <circle className="gd-fill-p4" cx={x} cy={y} r="8" />
          <circle className="gd-coin-ring" cx={x} cy={y} r="4.5" />
        </g>
      ))}
    </g>,
  ),
  skat: fan('Jc', 'Js', 'Jh', 'Jd'),
  whist: draw(
    <g>
      <Card c="5s" x={25} y={3} w={20} />
      <Card c="Qs" x={4} y={22} w={20} />
      <Card c="Ah" x={46} y={22} w={20} />
      <Card c="7s" x={25} y={41} w={20} />
    </g>,
  ),
  'texas-holdem': draw(
    <g>
      {['Ah', 'Kh', 'Qh'].map((c, i) => <Card key={c} c={c} x={9 + i * 19} y={5} w={17} />)}
      <Card c="?" x={17} y={40} rot={-8} w={19} />
      <Card c="?" x={36} y={40} rot={8} w={19} />
    </g>,
  ),
  'tien-len': draw(
    <g>
      <Card c="2h" x={14} y={18} rot={-10} w={24} />
      <Card c="2d" x={32} y={18} rot={10} w={24} />
    </g>,
  ),
  'tam-cuc': draw(
    <g>
      {([['將', 'b', 9], ['士', 'r', 28], ['象', 'b', 47]] as const).map(([t, s, x]) => (
        <g key={t}>
          <rect className="gd-card" x={x} y="9" width="16" height="54" rx="3" />
          <circle className={`gd-disc gd-piece-${s}`} cx={x + 8} cy="36" r="6.8" />
          <text className={`gd-char gd-char-${s}`} x={x + 8} y="36" textAnchor="middle" dominantBaseline="central">{t}</text>
        </g>
      ))}
    </g>,
  ),
};

/** Trang Hướng dẫn của từng game engine. */
export const ENGINE_SLUG: Record<GameId, string> = {
  mnk: 'caro',
  'mnk-gravity': 'tha-4-quan',
  ludo: 'ludo',
  harvest: 'mua-vu',
  kalah: 'kalah',
  'o-an-quan': 'o-an-quan',
  'dots-and-boxes': 'noi-diem-tao-o',
  'nine-mens-morris': 'co-mill',
  reversi: 'co-lat',
  draughts: 'co-dam',
  'co-ganh': 'co-ganh',
  oware: 'oware',
  breakthrough: 'dot-pha',
  'fox-and-hounds': 'cao-va-cho-san',
  chess: 'co-vua',
  xiangqi: 'co-tuong',
};

/** Id trang Hướng dẫn hoặc id game của engine → khoá trong `ART`; `undefined` nếu chưa có hình. */
export function artSlug(id: string): string | undefined {
  const slug = (ENGINE_SLUG as Record<string, string>)[id] ?? id;
  return Object.hasOwn(ART, slug) ? slug : undefined;
}
