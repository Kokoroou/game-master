// Hình đại diện tự vẽ cho từng game trong sơ đồ phả hệ: bàn lưới caro, bàn chữ thập cá ngựa, ô ruộng và xúc xắc.
// Vẽ từ mô tả `Thumb` (sinh từ spec lúc build), không dùng ảnh phát hành hay logo của game nào.
import type { ReactNode } from 'react';
import { HEAD } from '../play/Disc';
import type { GlyphId, Thumb, ThumbMark } from '../../lib/lineageDetails';

const S = 72; // cạnh viewBox
const PAD = 8;

interface Props {
  thumb: Thumb;
  size?: number;
  /** Chữ trên nhãn của biến thể misère ("thua"/"lose"), theo ngôn ngữ trang. */
  loseText?: string;
}

export default function LineageThumb({ thumb, size = S, loseText = 'thua' }: Props) {
  const family = thumb.kind !== 'none' && thumb.family;
  return (
    <svg
      className={`th${family ? ' th-family' : ''}`}
      width={size}
      height={size}
      viewBox={`0 0 ${S} ${S}`}
      aria-hidden="true"
      focusable="false"
    >
      {family && (
        <>
          <rect className="th-stack" x="7" y="1" width="62" height="62" rx="7" />
          <rect className="th-stack" x="4.5" y="3.5" width="62" height="62" rx="7" />
        </>
      )}
      <rect className="th-paper" x={family ? 2 : 1} y={family ? 6 : 1} width={family ? 64 : 70} height={family ? 64 : 70} rx="7" />
      <g transform={family ? 'translate(2 6) scale(0.889)' : undefined}>{body(thumb, loseText)}</g>
    </svg>
  );
}

function body(t: Thumb, loseText: string): ReactNode {
  switch (t.kind) {
    case 'grid':
      return <GridThumb rows={t.rows} cols={t.cols} line={t.line} mark={t.mark} loseText={loseText} />;
    case 'race':
      return <RaceThumb seats={t.seats} pieces={t.pieces} mark={t.mark} />;
    case 'dice':
      return <DiceThumb badge={t.badge} mark={t.mark} />;
    case 'glyph':
      return <Glyph id={t.glyph} />;
    default:
      return <text className="th-text" x={S / 2} y={S / 2 + 4} textAnchor="middle">?</text>;
  }
}

/** Nhãn nhỏ dạng viên thuốc ở góc dưới phải. */
function Pill({ text, x = S - 4, y = S - 4, accent = false }: { text: string; x?: number; y?: number; accent?: boolean }) {
  const w = 6 + text.length * 5.6;
  return (
    <g>
      <rect className={accent ? 'th-pill th-pill-accent' : 'th-pill'} x={x - w} y={y - 11} width={w} height={11} rx="5.5" />
      <text className={accent ? 'th-pill-text th-pill-text-accent' : 'th-pill-text'} x={x - w / 2} y={y - 2.6} textAnchor="middle">
        {text}
      </text>
    </g>
  );
}

// ---------- Caro: bàn lưới ----------

function GridThumb({
  rows,
  cols,
  line,
  mark,
  loseText,
}: {
  rows: number;
  cols: number;
  line: number;
  mark?: ThumbMark | undefined;
  loseText: string;
}) {
  // Bàn lớn chỉ vẽ một cửa sổ tối đa 7×7 ô (lưới kéo ra mép để gợi bàn còn tiếp), kèm nhãn cỡ bàn.
  const vr = Math.min(rows, 7);
  const vc = Math.min(cols, 7);
  const clipped = vr < rows || vc < cols;
  const area = S - 2 * PAD;
  const cs = area / Math.max(vr, vc);
  const w = vc * cs;
  const h = vr * cs;
  const x0 = (S - w) / 2;
  const y0 = (S - h) / 2 - (clipped ? 3 : 0);
  const L = Math.max(1, Math.min(line, vr, vc));
  const lines: ReactNode[] = [];
  for (let r = 0; r <= vr; r++) {
    const edge = r === 0 || r === vr;
    if (edge && clipped) continue;
    lines.push(<line key={`h${r}`} className="th-grid" x1={clipped ? 3 : x0} x2={clipped ? S - 3 : x0 + w} y1={y0 + r * cs} y2={y0 + r * cs} />);
  }
  for (let c = 0; c <= vc; c++) {
    const edge = c === 0 || c === vc;
    if (edge && clipped) continue;
    lines.push(<line key={`v${c}`} className="th-grid" y1={clipped ? 3 : y0} y2={clipped ? S - 3 : y0 + h} x1={x0 + c * cs} x2={x0 + c * cs} />);
  }
  const cx = (c: number) => x0 + (c + 0.5) * cs;
  const cy = (r: number) => y0 + (r + 0.5) * cs;
  const rad = cs * 0.3;
  const X = (r: number, c: number, cls = 'th-x') => (
    <path key={`x${r}-${c}`} className={cls} d={`M${cx(c) - rad} ${cy(r) - rad}L${cx(c) + rad} ${cy(r) + rad}M${cx(c) + rad} ${cy(r) - rad}L${cx(c) - rad} ${cy(r) + rad}`} />
  );
  const O = (r: number, c: number) => <circle key={`o${r}-${c}`} className="th-o" cx={cx(c)} cy={cy(r)} r={rad} />;

  const stones: ReactNode[] = [];
  let win: [number, number, number, number] | undefined; // r1 c1 r2 c2
  let extra: ReactNode = null;
  if (mark === 'gravity') {
    const b = vr - 1;
    const c0 = Math.floor((vc - L) / 2);
    for (let i = 0; i < L; i++) stones.push(X(b, c0 + i));
    for (let i = 0; i < L - 1; i++) stones.push(O(b - 1, c0 + i));
    if (vr > 2) stones.push(X(b - 2, c0));
    win = [b, c0, b, c0 + L - 1];
    const ax = S / 2;
    extra = <path className="th-mark-stroke" d={`M${ax} 6V${y0 + cs * 1.6}M${ax - 4} ${y0 + cs * 1.6 - 4}L${ax} ${y0 + cs * 1.6}L${ax + 4} ${y0 + cs * 1.6 - 4}`} />;
  } else if (mark === 'center') {
    const r = Math.floor(vr / 2);
    const c = Math.floor(vc / 2);
    extra = <rect className="th-mark-cell" x={x0 + c * cs + 0.75} y={y0 + r * cs + 0.75} width={cs - 1.5} height={cs - 1.5} rx="1.5" />;
    stones.push(X(r, c));
  } else {
    const r0 = Math.floor((vr - L) / 2);
    const c0 = Math.floor((vc - L) / 2);
    if (mark === 'nodiag') {
      const r = Math.floor(vr / 2);
      for (let i = 0; i < L; i++) stones.push(X(r, c0 + i));
      win = [r, c0, r, c0 + L - 1];
      for (let i = 0; i < Math.min(L, vr - 1); i++) if (r0 + i !== r) stones.push(O(r0 + i, c0 + i));
      extra = (
        <line className="th-strike" x1={cx(c0) - cs * 0.4} y1={cy(r0) - cs * 0.4} x2={cx(c0 + L - 1) + cs * 0.4} y2={cy(r0 + L - 1) + cs * 0.4} />
      );
    } else {
      for (let i = 0; i < L; i++) stones.push(X(r0 + i, c0 + i, mark === 'misere' ? 'th-x th-x-lose' : 'th-x'));
      for (let i = 0; i < L - 1; i++) if (r0 + i + 1 < vr) stones.push(O(r0 + i + 1, c0 + i));
      win = [r0, c0, r0 + L - 1, c0 + L - 1];
      if (mark === 'exact' && c0 + L < vc && r0 + L < vr) stones.push(O(r0 + L, c0 + L));
    }
  }
  return (
    <g>
      {lines}
      {clipped ? null : <rect className="th-grid-frame" x={x0} y={y0} width={w} height={h} />}
      {extra}
      {win && mark !== 'misere' && (
        <line className="th-win" x1={cx(win[1])} y1={cy(win[0])} x2={cx(win[3])} y2={cy(win[2])} />
      )}
      {stones}
      {clipped && <Pill text={`${rows}×${cols}`} />}
      {mark === 'exact' && <Pill text={`=${line}`} accent x={S - 4} y={15} />}
      {mark === 'misere' && <Pill text={loseText} accent x={S - 4} y={15} />}
    </g>
  );
}

// ---------- Cá ngựa: bàn chữ thập ----------

const SEAT_CLASS = ['th-p1', 'th-p3', 'th-p4', 'th-p2']; // trên trái, trên phải, dưới phải, dưới trái (theo chiều kim đồng hồ)

function RaceThumb({ seats, pieces, mark }: { seats: number; pieces: number; mark?: ThumbMark | undefined }) {
  const u = (S - 2 * 4) / 15; // bàn 15×15 ô
  const o = 4;
  const at = (n: number) => o + n * u;
  const cowrie = mark === 'cowrie';
  const yards: [number, number][] = [
    [0, 0],
    [9, 0],
    [9, 9],
    [0, 9],
  ];
  const homes: string[] = [
    // cột về đích của từng màu (5 ô, từ mép vào tâm)
    `M${at(1)} ${at(7)}h${5 * u}v${u}h${-5 * u}z`,
    `M${at(7)} ${at(1)}h${u}v${5 * u}h${-u}z`,
    `M${at(9)} ${at(7)}h${5 * u}v${u}h${-5 * u}z`,
    `M${at(7)} ${at(9)}h${u}v${5 * u}h${-u}z`,
  ];
  const homeSeat = [0, 1, 2, 3]; // trái, trên, phải, dưới → màu của chuồng cùng phía theo chiều kim đồng hồ
  const pieceSpots = [
    [2, 2],
    [4, 2],
    [2, 4],
    [4, 4],
  ];
  return (
    <g>
      {/* Hai dải chữ thập */}
      <rect className="th-track" x={at(0)} y={at(6)} width={15 * u} height={3 * u} />
      <rect className="th-track" x={at(6)} y={at(0)} width={3 * u} height={15 * u} />
      {[...Array(16)].map((_, i) => (
        <g key={i}>
          <line className="th-track-line" x1={at(i)} x2={at(i)} y1={at(6)} y2={at(9)} />
          <line className="th-track-line" y1={at(i)} y2={at(i)} x1={at(6)} x2={at(9)} />
        </g>
      ))}
      <line className="th-track-line" x1={at(0)} x2={at(15)} y1={at(7)} y2={at(7)} />
      <line className="th-track-line" x1={at(0)} x2={at(15)} y1={at(8)} y2={at(8)} />
      <line className="th-track-line" y1={at(0)} y2={at(15)} x1={at(7)} x2={at(7)} />
      <line className="th-track-line" y1={at(0)} y2={at(15)} x1={at(8)} x2={at(8)} />
      {!cowrie && homes.map((d, i) => <path key={i} className={(homeSeat[i]! < seats ? SEAT_CLASS[(i + 0) % 4] : 'th-off') + ' th-home'} d={d} />)}
      {/* Chuồng ở bốn góc */}
      {!cowrie &&
        yards.map(([gx, gy], i) => {
          const active = i < seats;
          return (
            <g key={i}>
              <rect className={active ? SEAT_CLASS[i] : 'th-off'} x={at(gx) + 0.5} y={at(gy) + 0.5} width={6 * u - 1} height={6 * u - 1} rx="2.5" />
              <rect className="th-yard" x={at(gx + 1)} y={at(gy + 1)} width={4 * u} height={4 * u} rx="2" />
              {active &&
                pieceSpots.slice(0, Math.max(0, Math.min(4, pieces))).map(([px, py], j) => (
                  <circle key={j} className={`${SEAT_CLASS[i]} th-piece`} cx={at(gx + px! - 0.5) + u / 2} cy={at(gy + py! - 0.5) + u / 2} r={u * 0.62} />
                ))}
            </g>
          );
        })}
      {/* Tâm: bốn tam giác */}
      {[0, 1, 2, 3].map((i) => {
        const c = at(7.5);
        const pts = [
          [at(6), at(6), at(6), at(9)],
          [at(6), at(6), at(9), at(6)],
          [at(9), at(6), at(9), at(9)],
          [at(6), at(9), at(9), at(9)],
        ][i]!;
        return <path key={i} className={cowrie ? 'th-center' : SEAT_CLASS[i]} d={`M${pts[0]} ${pts[1]}L${pts[2]} ${pts[3]}L${c} ${c}z`} />;
      })}
      {cowrie && (
        <g>
          {[
            [at(2.4), at(2.6), -20],
            [at(4.2), at(3.6), 25],
            [at(2.6), at(4.6), 70],
          ].map(([x, y, rot], i) => (
            <g key={i} transform={`rotate(${rot} ${x} ${y})`}>
              <ellipse className="th-shell" cx={x} cy={y} rx={u * 1.05} ry={u * 0.7} />
              <line className="th-shell-slit" x1={x! - u * 0.6} x2={x! + u * 0.6} y1={y} y2={y} />
            </g>
          ))}
          <rect className="th-cloth" x={at(10)} y={at(10)} width={4 * u} height={4 * u} rx="2" />
        </g>
      )}
      {mark === 'one-home' && <Star cx={at(7.5)} cy={at(7.5)} r={u * 1.6} />}
      {mark === 'no-capture' && <Shield x={S - 15} y={S - 17} />}
      {mark === 'retreat' && <BackArrow x={S - 16} y={S - 16} />}
    </g>
  );
}

function Star({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return <polygon className="th-star" points={pts.join(' ')} />;
}

function Shield({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <path className="th-badge" d={`M${x} ${y}l7-3 7 3v5c0 5-3.5 8-7 9.5c-3.5-1.5-7-4.5-7-9.5z`} />
      <path className="th-badge-mark" d={`M${x + 3.5} ${y + 6}l3 3 4.5-5`} />
    </g>
  );
}

function BackArrow({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle className="th-badge" cx={x + 6} cy={y + 6} r="8" />
      <path className="th-badge-mark" d={`M${x + 10} ${y + 9}c0-4-2-6-6-6h-1M${x + 6} ${y}l-3 3 3 3`} />
    </g>
  );
}

// ---------- Mùa vụ: ruộng, rừng, ao và xúc xắc ----------

function DiceThumb({ badge, mark }: { badge?: number | undefined; mark?: ThumbMark | undefined }) {
  const t = 26; // cạnh một ô
  const g = 4;
  const x0 = (S - 2 * t - g) / 2;
  const y0 = (S - 2 * t - g) / 2;
  const die = { x: x0 + t + g, y: y0 + t + g };
  // Mặt xúc xắc: không bão thì mặt 6 thành mùa cá (vẽ 6 chấm); mặc định vẽ 5.
  const pips = mark === 'calm' ? 6 : 5;
  const pipPos: Record<number, [number, number][]> = {
    5: [
      [0.27, 0.27],
      [0.73, 0.27],
      [0.5, 0.5],
      [0.27, 0.73],
      [0.73, 0.73],
    ],
    6: [
      [0.3, 0.25],
      [0.7, 0.25],
      [0.3, 0.5],
      [0.7, 0.5],
      [0.3, 0.75],
      [0.7, 0.75],
    ],
  };
  return (
    <g>
      {/* Ruộng lúa */}
      <rect className="th-field" x={x0} y={y0} width={t} height={t} rx="4" />
      {[0, 1, 2].map((i) => (
        <path key={i} className="th-rice" d={`M${x0 + 6 + i * 7} ${y0 + t - 5}v-12m0 4l-3-3m3 3l3-3`} />
      ))}
      {/* Rừng */}
      <rect className="th-forest" x={x0 + t + g} y={y0} width={t} height={t} rx="4" />
      {[
        [x0 + t + g + 8, y0 + 18],
        [x0 + t + g + 18, y0 + 14],
      ].map(([x, y], i) => (
        <path key={i} className="th-tree" d={`M${x} ${y! - 10}l6 10h-12z`} />
      ))}
      {/* Ao */}
      <rect className="th-pond" x={x0} y={y0 + t + g} width={t} height={t} rx="4" />
      {[0, 1].map((i) => (
        <path key={i} className="th-wave" d={`M${x0 + 4} ${y0 + t + g + 10 + i * 7}q4-3 8 0t8 0`} />
      ))}
      {/* Xúc xắc */}
      <rect className="th-die" x={die.x + 1} y={die.y + 1} width={t - 2} height={t - 2} rx="5" />
      {pipPos[pips]!.map(([px, py], i) => (
        <circle key={i} className="th-pip" cx={die.x + 1 + px * (t - 2)} cy={die.y + 1 + py * (t - 2)} r="2.1" />
      ))}
      {mark === 'calm' && <Sun cx={S - 10} cy={10} />}
      {mark === 'catchup' && <Fish x={S - 20} y={4} />}
      {badge !== undefined && <Pill text={`${badge}★`} x={x0 + t + 2} y={y0 + 12} />}
    </g>
  );
}

function Sun({ cx, cy }: { cx: number; cy: number }) {
  return (
    <g>
      <circle className="th-badge" cx={cx} cy={cy} r="8" />
      <circle className="th-sun" cx={cx} cy={cy} r="3" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const a = (i * Math.PI) / 4;
        return <line key={i} className="th-sun-ray" x1={cx + 4.4 * Math.cos(a)} y1={cy + 4.4 * Math.sin(a)} x2={cx + 6 * Math.cos(a)} y2={cy + 6 * Math.sin(a)} />;
      })}
    </g>
  );
}

function Fish({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect className="th-badge" x={x - 2} y={y} width="19" height="13" rx="6.5" />
      <path className="th-fish" d={`M${x + 2} ${y + 6.5}q4-5 9 0q-5 5-9 0zM${x + 11} ${y + 6.5}l4-3v6z`} />
      <path className="th-badge-mark" d={`M${x - 0.5} ${y + 6.5}h3M${x + 1} ${y + 5}v3`} />
    </g>
  );
}

// ---------- Họ game chưa có bộ luật: hình vẽ đơn giản tự vẽ ----------

/** Lưới đường kẻ n×n ô trong hình vuông bắt đầu ở (x, x), cạnh mỗi ô `c`. */
const gridLines = (n: number, x: number, c: number) =>
  Array.from({ length: n + 1 }, (_, i) => `M${x} ${x + i * c}h${n * c}M${x + i * c} ${x}v${n * c}`).join('');

/** Bàn ca-rô: ô sẫm xen kẽ. */
const checker = (n: number, x: number, c: number) =>
  Array.from({ length: n * n }, (_, i) => [i % n, Math.floor(i / n)] as const)
    .filter(([col, row]) => (col + row) % 2 === 1)
    .map(([col, row]) => <rect key={`${col}-${row}`} className="th-fill-grid" x={x + col * c} y={x + row * c} width={c} height={c} />);

const disc = (x: number, y: number, r: number, cls: string, key?: string) => <circle key={key ?? `${x}-${y}`} className={cls} cx={x} cy={y} r={r} />;

/** Hàng hố đá của họ mancala. */
function Pits({ n, stores }: { n: number; stores: 'ovals' | 'half' }) {
  const x0 = 16;
  const step = 40 / (n - 1);
  return (
    <g>
      <rect className="th-fill-soft" x="5" y="20" width="62" height="32" rx={stores === 'half' ? 16 : 6} />
      {stores === 'ovals' ? (
        <>
          <ellipse className="th-fill-paper" cx="10.5" cy="36" rx="3.5" ry="11" />
          <ellipse className="th-fill-paper" cx="61.5" cy="36" rx="3.5" ry="11" />
        </>
      ) : (
        <path className="th-line-bold" d="M16 21v30M56 21v30M16 36h40" />
      )}
      {Array.from({ length: n }, (_, i) => (
        <g key={i}>
          {[29, 43].map((y) => (
            <g key={y}>
              {stores === 'ovals' && <circle className="th-fill-paper" cx={x0 + i * step} cy={y} r={step * 0.42} />}
              {disc(x0 + i * step - 1.5, y - 1, 1.6, 'th-fill-1', 'a')}
              {disc(x0 + i * step + 1.8, y + 1.5, 1.6, 'th-fill-2', 'b')}
            </g>
          ))}
        </g>
      ))}
    </g>
  );
}

function Glyph({ id }: { id: GlyphId }) {
  switch (id) {
    case 'reversi':
      return (
        <g>
          <path className="th-line" d={gridLines(4, 8, 14)} />
          {disc(29, 29, 5.5, 'th-fill-paper')}
          {disc(43, 43, 5.5, 'th-fill-paper')}
          {disc(43, 29, 5.5, 'th-fill-ink')}
          {disc(29, 43, 5.5, 'th-fill-ink')}
        </g>
      );
    case 'dots-and-boxes':
      return (
        <g>
          <rect className="th-fill-soft" x="14" y="14" width="22" height="22" />
          <path className="th-line-bold" d="M14 14h44M14 14v22h22V14M36 36v22M58 36v22" />
          {[14, 36, 58].flatMap((x) => [14, 36, 58].map((y) => disc(x, y, 2.6, 'th-fill-ink')))}
        </g>
      );
    case 'mancala':
      return <Pits n={4} stores="ovals" />;
    case 'kalah':
      return <Pits n={6} stores="ovals" />;
    case 'o-an-quan':
      return <Pits n={5} stores="half" />;
    case 'oware':
      // Hai hàng hố, hạt ăn được để riêng ngoài bàn.
      return (
        <g>
          <rect className="th-fill-soft" x="5" y="17" width="62" height="28" rx="14" />
          {[0, 1, 2, 3, 4, 5].flatMap((i) => [25, 37].map((y) => disc(12.5 + i * 9.4, y, 4, 'th-fill-paper')))}
          {[[12.5, 25], [31.3, 25], [40.7, 37], [59.5, 37], [21.9, 37]].map(([x, y]) => disc(x!, y!, 1.7, 'th-fill-ink', `s${x}`))}
          {[24, 29, 34].map((x) => disc(x, 54, 1.9, 'th-fill-1'))}
          {[43, 48].map((x) => disc(x, 54, 1.9, 'th-fill-2'))}
        </g>
      );
    case 'co-ganh':
      return (
        <g>
          <path className="th-line" d="M12 12h48v48H12zM12 24h48M12 36h48M12 48h48M24 12v48M36 12v48M48 12v48M12 12l48 48M60 12L12 60M36 12l24 24-24 24-24-24z" />
          <path className="th-win" d="M24 36H48" />
          {disc(24, 36, 4.6, 'th-fill-paper')}
          {disc(48, 36, 4.6, 'th-fill-paper')}
          {disc(36, 36, 4.6, 'th-fill-ink')}
          {[[12, 12], [36, 12], [60, 12]].map(([x, y]) => disc(x!, y!, 3.6, 'th-fill-ink'))}
          {[[24, 60], [48, 60]].map(([x, y]) => disc(x!, y!, 3.6, 'th-fill-paper'))}
        </g>
      );
    case 'breakthrough':
      return (
        <g>
          {checker(6, 9, 9)}
          <path className="th-line" d="M9 9h54v54H9z" />
          {[13.5, 22.5, 40.5, 49.5, 58.5].map((x) => disc(x, 13.5, 3.4, 'th-fill-ink'))}
          {[13.5, 22.5, 31.5, 49.5, 58.5].map((x) => disc(x, 58.5, 3.4, 'th-fill-paper'))}
          <path className="th-line-bold" d="M36 48V25M30 31l6-6 6 6" />
        </g>
      );
    case 'fox-and-hounds':
      return (
        <g>
          {checker(6, 9, 9)}
          <path className="th-line" d="M9 9h54v54H9z" />
          {[22.5, 40.5, 58.5].map((x) => disc(x, 13.5, 3.6, 'th-fill-ink'))}
          {disc(36, 45, 10, 'th-fill-paper')}
          <path className="th-fill-ink" fillRule="evenodd" d={HEAD.fox} transform="translate(36 45) scale(.56)" />
        </g>
      );
    case 'alquerque':
      return (
        <g>
          <path className="th-line" d="M12 12h48v48H12zM12 24h48M12 36h48M12 48h48M24 12v48M36 12v48M48 12v48M12 12l48 48M60 12L12 60M36 12l24 24-24 24-24-24z" />
          {[[12, 12], [24, 12], [48, 12], [60, 12], [36, 36]].map(([x, y]) => disc(x!, y!, 4, 'th-fill-ink'))}
          {[[12, 60], [36, 60], [48, 60], [60, 60], [24, 48]].map(([x, y]) => disc(x!, y!, 4, 'th-fill-paper'))}
          <path className="th-line-bold" d="M28 44Q30 27 45 25M39 22l6 3-4 5" />
        </g>
      );
    case 'fanorona':
      return (
        <g>
          <path className="th-line" d="M6 20h60v32H6zM6 28h60M6 36h60M6 44h60M14 20v32M22 20v32M30 20v32M36 20v32M42 20v32M50 20v32M58 20v32" />
          {[[50, 36], [58, 36], [66, 36]].map(([x, y]) => disc(x!, y!, 3.6, 'th-fill-ink'))}
          {disc(22, 36, 4.4, 'th-fill-paper')}
          <path className="th-line-bold" d="M28 36h13M36 31l6 5-6 5" />
          {[14, 30, 58].map((x) => disc(x, 20, 3, 'th-fill-ink'))}
          {[14, 42, 50].map((x) => disc(x, 52, 3, 'th-fill-paper'))}
        </g>
      );
    case 'fox-and-geese':
      return (
        <g>
          <path className="th-line" d="M28 12h16M28 20h16M12 28h48M12 36h48M12 44h48M28 52h16M28 60h16M28 12v48M36 12v48M44 12v48M12 28v16M20 28v16M52 28v16M60 28v16" />
          {[28, 36, 44].flatMap((x) => [12, 20].map((y) => disc(x, y, 3.2, 'th-fill-ink')))}
          {[12, 20, 28, 36, 44, 52, 60].map((x) => disc(x, 28, 3.2, 'th-fill-ink'))}
          {disc(36, 45, 9, 'th-fill-paper')}
          <path className="th-fill-ink" fillRule="evenodd" d={HEAD.fox} transform="translate(36 45) scale(.5)" />
        </g>
      );
    case 'bagh-chal':
      return (
        <g>
          <path className="th-line" d="M12 12h48v48H12zM12 24h48M12 36h48M12 48h48M24 12v48M36 12v48M48 12v48M12 12l48 48M60 12L12 60M36 12l24 24-24 24-24-24z" />
          {[[24, 12], [48, 12], [12, 36], [60, 36], [24, 60], [48, 60]].map(([x, y]) => disc(x!, y!, 3.4, 'th-fill-paper'))}
          {disc(36, 36, 11, 'th-fill-paper')}
          <path className="th-fill-ink" fillRule="evenodd" d={HEAD.tiger} transform="translate(36 36) scale(.7)" />
        </g>
      );
    case 'tafl':
      return (
        <g>
          <path className="th-line" d="M9 9h54v54H9zM18 9v54M27 9v54M45 9v54M54 9v54M9 18h54M9 27h54M9 45h54M9 54h54M36 9v54M9 36h54" />
          {[[9, 9], [54, 9], [9, 54], [54, 54]].map(([x, y]) => <rect key={`${x}-${y}`} className="th-fill-grid" x={x} y={y} width="9" height="9" />)}
          {[[31.5, 13.5], [40.5, 13.5], [13.5, 31.5], [13.5, 40.5], [58.5, 31.5], [58.5, 40.5], [31.5, 58.5], [40.5, 58.5]].map(([x, y]) => disc(x!, y!, 3.2, 'th-fill-ink'))}
          {[[36, 22.5], [36, 49.5], [22.5, 36], [49.5, 36]].map(([x, y]) => disc(x!, y!, 3.2, 'th-fill-paper'))}
          {disc(36, 36, 7, 'th-fill-paper')}
          <path className="th-fill-ink" d="M31.5 39.5l-.5-6 2.8 2.2 2.2-3.7 2.2 3.7 2.8-2.2-.5 6z" />
        </g>
      );
    case 'draughts':
      return (
        <g>
          {checker(6, 9, 9)}
          <path className="th-line" d="M9 9h54v54H9z" />
          {[22.5, 40.5, 58.5].map((x) => disc(x, 13.5, 3.6, 'th-fill-ink'))}
          {[13.5, 31.5, 49.5].map((x) => disc(x, 58.5, 3.6, 'th-fill-paper'))}
        </g>
      );
    case 'backgammon':
      return (
        <g>
          <path className="th-line" d="M8 10h56v52H8z M36 10v52" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <g key={i}>
              <path className={i % 2 ? 'th-fill-grid' : 'th-fill-2'} d={`M${9 + i * 9} 10h8l-4 20z`} />
              <path className={i % 2 ? 'th-fill-2' : 'th-fill-grid'} d={`M${9 + i * 9} 62h8l-4 -20z`} />
            </g>
          ))}
          {[15, 22].map((y) => disc(13, y, 3.4, 'th-fill-ink'))}
          {[57, 50].map((y) => disc(58, y, 3.4, 'th-fill-paper'))}
        </g>
      );
    case 'battleship':
      return (
        <g>
          <path className="th-line" d={gridLines(6, 9, 9)} />
          <rect className="th-fill-paper" x="19" y="19.5" width="26" height="8" rx="4" />
          <rect className="th-fill-paper" x="46.5" y="37" width="8" height="17" rx="4" />
          <path className="th-line-bold" d="M20 47l5 5m0-5l-5 5" />
          {disc(31.5, 40.5, 2.5, 'th-fill-2')}
          {disc(40.5, 58.5, 2.5, 'th-fill-2')}
        </g>
      );
    case 'catan': {
      const hex = (x: number, y: number) => `M${x} ${y - 13}l11 6.5v13l-11 6.5l-11 -6.5v-13z`;
      return (
        <g>
          <path className="th-field" d={hex(25, 24)} />
          <path className="th-forest" d={hex(47, 24)} />
          <path className="th-pond" d={hex(36, 45)} />
          <path className="th-fill-1" d="M32 33v-6l4-4l4 4v6z" />
        </g>
      );
    }
    case 'carcassonne':
      return (
        <g>
          <path className="th-forest" d="M10 10h26v26H10zM36 36h26v26H36z" />
          <path className="th-field" d="M36 10h26v26H36zM10 36h26v26H10z" />
          <path className="th-line-bold" d="M10 50c16 0 20-10 26-14s10-14 10-26" />
          <path className="th-fill-1" d="M50 57l3-8l-4-2l5-6l5 6l-4 2l3 8l-4-4z" />
        </g>
      );
    case 'stratego':
      return (
        <g>
          <path className="th-fill-2" d="M12 24h20v26q-10 8-20 0z" />
          <path className="th-fill-1" d="M40 24h20v26q-10 8-20 0z" />
          <path className="th-line-bold" d="M22 42V30h7l-2 3l2 3h-7" />
          <text className="th-glyph-text" x="50" y="41" textAnchor="middle">?</text>
        </g>
      );
    case 'cluedo':
      return (
        <g>
          <circle className="th-fill-soft" cx="31" cy="31" r="17" />
          <path className="th-line-bold" d="M43.5 43.5L60 60" />
          <circle className="th-line-bold" cx="31" cy="31" r="17" />
          <path className="th-line-bold" d="M26 26c0-7 11-7 11 0c0 4-5 4-5 8M32 40v.5" />
        </g>
      );
    case 'chaturanga':
      return (
        <g>
          <path className="th-line" d={gridLines(4, 8, 14)} />
          {/* Quân voi (tượng) */}
          <path className="th-fill-ink" d="M21 52V34c0-12 24-14 28-2l3 12q1 5-4 5v-4q2 0 1-2l-4-7v16h-7v-8h-8v8z" />
        </g>
      );
    case 'chess':
      return (
        <g>
          {checker(4, 8, 14)}
          <path className="th-fill-ink" d="M22 58h28v-6H22zM26 50h20l-3-18h4v-12h-5v5h-3v-5h-6v5h-3v-5h-5v12h4z" />
        </g>
      );
    case 'nim':
      return (
        <g>
          {[3, 5, 7].flatMap((n, r) =>
            Array.from({ length: n }, (_, i) => (
              <ellipse key={`${r}-${i}`} className={r === 1 && i > 2 ? 'th-fill-paper' : 'th-fill-ink'} cx={36 + (i - (n - 1) / 2) * 8.6} cy={18 + r * 18} rx="3.6" ry="5.8" />
            )),
          )}
        </g>
      );
    case 'congkak':
      // Thân thuyền, hai kho ở hai đầu, bảy hố mỗi hàng.
      return (
        <g>
          <path className="th-fill-soft" d="M3 32q4-10 12-10h42q8 0 12 10q0 18-14 18H17q-14 0-14-18z" />
          {disc(9.5, 35, 4.6, 'th-fill-paper')}
          {disc(62.5, 35, 4.6, 'th-fill-paper')}
          {[0, 1, 2, 3, 4, 5, 6].flatMap((i) => [30, 42].map((y) => disc(18.6 + i * 5.8, y, 2.5, 'th-fill-paper')))}
          {[0, 2, 3, 6].map((i) => disc(18.6 + i * 5.8, 30, 1.2, 'th-fill-2'))}
          {[1, 2, 5].map((i) => disc(18.6 + i * 5.8, 42, 1.2, 'th-fill-1'))}
          <path className="th-mark-stroke" d="M46 58H28M32 54l-4 4 4 4" />
        </g>
      );
    case 'snakes-and-ladders':
      return (
        <g>
          {checker(6, 9, 9)}
          <path className="th-line" d="M9 9h54v54H9z" />
          <path className="th-line-bold" d="M15 58L28 22M24 61L37 25M17.5 51l9 3M21 41l9 3M24.5 31l9 3" />
          <path className="th-snake" d="M54 16c-16 3 4 16-6 24s2 14 8 18" />
          {disc(54, 16, 4, 'th-fill-1')}
        </g>
      );
    case 'royal-game-of-ur':
      return (
        <g>
          {[0, 1, 2, 3, 4, 5, 6, 7].flatMap((c) =>
            [0, 1, 2].map((r) => {
              if (r !== 1 && (c === 4 || c === 5)) return null;
              const rosette = r === 1 ? c === 3 : c === 0 || c === 6;
              return (
                <g key={`${c}-${r}`}>
                  <rect className={rosette ? 'th-mark-cell' : 'th-fill-paper'} x={4 + c * 8} y={20 + r * 8} width="8" height="8" />
                  {rosette && <path className="th-star-line" d={`M${8 + c * 8} ${21.5 + r * 8}v5M${5.5 + c * 8} ${24 + r * 8}h5`} />}
                </g>
              );
            }),
          )}
          {disc(24, 32, 2.6, 'th-fill-1')}
          {disc(48, 32, 2.6, 'th-fill-2')}
          <path className="th-fill-ink" d="M22 62l6.5-11 6.5 11zM39 62l6.5-11 6.5 11z" />
        </g>
      );
    case 'game-of-the-goose':
      return (
        <g>
          <path className="th-spiral" d="M10 62H62V12H12V50H50V24H24V38H38" />
          <path className="th-fill-paper" d="M22 60q1-8 10-7q5 0 7-2q1-2 0-6q0-7 6-7q5 0 5 5l4 2-6 2q0 4 2 8q2 11-11 11q-14 0-17-6z" />
          {disc(45, 43, 1.1, 'th-fill-ink')}
        </g>
      );
    case 'xiangqi':
      return (
        <g>
          <path className="th-line" d="M9 9h54M9 22h54M9 50h54M9 63h54M9 9v54M63 9v54M22.5 9v13M36 9v13M49.5 9v13M22.5 50v13M36 50v13M49.5 50v13" />
          <circle className="th-fill-paper" cx="36" cy="36" r="17" />
          <circle className="th-line" cx="36" cy="36" r="13.5" />
          <path className="th-line-bold" d="M28 31h16M36 27v19M29 38h14M30 46h12" />
        </g>
      );
    case 'shatranj':
      return (
        <g>
          <path className="th-line" d={gridLines(4, 8, 14)} />
          {/* Tướng phụ đội khăn */}
          <path className="th-fill-ink" d="M22 58h28v-6H22zM27 50h18q-5-6-4-13h4v-4h-3q5-7-1-12l-5-5-5 5q-6 5-1 12h-3v4h4q1 7-4 13z" />
        </g>
      );
    case 'makruk':
      return (
        <g>
          <path className="th-line" d={gridLines(4, 8, 14)} />
          {/* Vua hình tháp */}
          <path className="th-fill-ink" d="M20 58h32v-5H20zM24 51h24v-6H24zM28 43h16v-6H28zM31 35h10q-1-7-4-11l-1-10-1 10q-3 4-4 11z" />
        </g>
      );
    case 'shogi':
      return (
        <g>
          <path className="th-line" d={gridLines(3, 9, 18)} />
          <path className="th-fill-paper" d="M36 12l18 10l5 38H13l5-38z" />
          <path className="th-line-bold" d="M28 31h16M36 27v24M27 40h18M29 51h14" />
        </g>
      );
    case 'nine-mens-morris':
      return (
        <g>
          <path className="th-line" d="M10 10h52v52H10zM19 19h34v34H19zM28 28h16v16H28zM36 10v18M36 44v18M10 36h18M44 36h18" />
          <path className="th-win" d="M10 10H62" />
          {[[10, 10], [36, 10], [62, 10]].map(([x, y]) => disc(x!, y!, 4, 'th-fill-paper'))}
          {[[19, 53], [53, 36], [28, 28]].map(([x, y]) => disc(x!, y!, 4, 'th-fill-ink'))}
        </g>
      );
    case 'go':
      return (
        <g>
          <path className="th-line" d={gridLines(4, 12, 12)} />
          {[[24, 36], [36, 24], [48, 36]].map(([x, y]) => disc(x!, y!, 5.5, 'th-fill-ink'))}
          {[[36, 36], [36, 48], [48, 48]].map(([x, y]) => disc(x!, y!, 5.5, 'th-fill-paper'))}
        </g>
      );
  }
}
