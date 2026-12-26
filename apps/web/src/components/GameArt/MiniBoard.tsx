// Bàn cờ thu nhỏ vẽ từ dữ liệu: dùng cho hình đại diện game và sơ đồ trong Hướng dẫn. Toàn bộ nét tự vẽ.
import type { ReactNode } from 'react';
import Chessman from '../play/Chessman';
import { HEAD } from '../play/Disc';

export type Pt = readonly [x: number, y: number];

/**
 * `mode: 'cells'`: quân nằm trong ô; `'points'`: quân nằm trên giao điểm. `pieces`: mỗi chuỗi một hàng, mỗi ký tự một
 * cột: `.` trống, ` ` không có điểm/ô (bàn chữ thập), `X`/`O` dấu caro, `b`/`w` quân đen/trắng, `r`/`u` quân đỏ/xanh,
 * `K`/`k` vua đen/trắng, `f` cáo, `h` chó, `g` ngỗng, `d` dê, `t` hổ, `?` quân úp.
 */
export interface BoardSpec {
  w: number;
  h: number;
  mode: 'cells' | 'points';
  /** Tô ô sẫm (ô có (x+y) lẻ). */
  checker?: boolean;
  /** Đường chéo: `alt` = chỉ qua điểm có (x+y) chẵn (cờ gánh, alquerque); `palaces` = hai cung cờ tướng. */
  diag?: 'alt';
  palaces?: boolean;
  /** Khe sông giữa hàng `river - 1` và `river` (bàn điểm). */
  river?: number;
  /** Đường riêng thay cho lưới. */
  lines?: readonly (readonly [number, number, number, number])[];
  pieces?: readonly string[];
  /** Quân chữ: [x, y, chữ, bên]. */
  chars?: readonly (readonly [number, number, string, 'r' | 'b'])[];
  /** Quân cờ vua: [x, y, loại, bên]. */
  men?: readonly (readonly [number, number, string, 'white' | 'black'])[];
  /** Ô tô màu (nước đích, hoa thị…). */
  marks?: readonly Pt[];
  /** Ô tô màu đậm hơn (sông, hang…). */
  water?: readonly Pt[];
  /** Vòng chấm: đích đi được. */
  dots?: readonly Pt[];
  /** Dấu gạch chéo: quân bị ăn / ô cấm. */
  crosses?: readonly Pt[];
  arrows?: readonly (readonly [number, number, number, number])[];
}

const HEADS: Record<string, 'fox' | 'hound' | 'goose' | 'goat' | 'tiger'> = { f: 'fox', h: 'hound', g: 'goose', d: 'goat', t: 'tiger' };

const C = 10; // cạnh một ô

export function boardSize(b: BoardSpec) {
  return { width: b.w * C, height: b.h * C };
}

export default function MiniBoard({ b }: { b: BoardSpec }) {
  const cx = (x: number) => x * C + C / 2;
  const cy = (y: number) => y * C + C / 2;
  const has = (x: number, y: number) => b.pieces?.[y]?.[x] !== ' ';
  const r = C * 0.38;
  const out: ReactNode[] = [];

  if (b.mode === 'cells') {
    for (let y = 0; y < b.h; y++)
      for (let x = 0; x < b.w; x++) {
        if (!has(x, y)) continue;
        out.push(<rect key={`c${x}-${y}`} className={b.checker && (x + y) % 2 === 1 ? 'gd-cell gd-dark' : 'gd-cell'} x={x * C} y={y * C} width={C} height={C} />);
      }
  }
  b.water?.forEach(([x, y]) => out.push(<rect key={`w${x}-${y}`} className="gd-water" x={x * C + 0.5} y={y * C + 0.5} width={C - 1} height={C - 1} rx="1.5" />));
  b.marks?.forEach(([x, y]) => out.push(<rect key={`m${x}-${y}`} className="gd-mark" x={x * C + 0.8} y={y * C + 0.8} width={C - 1.6} height={C - 1.6} rx="2" />));
  if (b.mode === 'points') {
    let d = '';
    if (b.lines) d = b.lines.map(([x1, y1, x2, y2]) => `M${cx(x1)} ${cy(y1)}L${cx(x2)} ${cy(y2)}`).join('');
    else
      for (let y = 0; y < b.h; y++)
        for (let x = 0; x < b.w; x++) {
          if (!has(x, y)) continue;
          const edge = (x === 0 || x === b.w - 1) as boolean;
          if (x + 1 < b.w && has(x + 1, y)) d += `M${cx(x)} ${cy(y)}h${C}`;
          if (y + 1 < b.h && has(x, y + 1) && (b.river !== y + 1 || edge)) d += `M${cx(x)} ${cy(y)}v${C}`;
          if (b.diag && (x + y) % 2 === 0) {
            if (y + 1 < b.h && x + 1 < b.w && has(x + 1, y + 1)) d += `M${cx(x)} ${cy(y)}l${C} ${C}`;
            if (y + 1 < b.h && x > 0 && has(x - 1, y + 1)) d += `M${cx(x)} ${cy(y)}l${-C} ${C}`;
          }
        }
    if (b.palaces)
      for (const top of [0, b.h - 3]) d += `M${cx(3)} ${cy(top)}l${2 * C} ${2 * C}M${cx(5)} ${cy(top)}l${-2 * C} ${2 * C}`;
    out.push(<path key="lines" className="gd-line" d={d} />);
  }
  b.pieces?.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const k = `p${x}-${y}`;
      const X = cx(x);
      const Y = cy(y);
      if (ch === 'X') out.push(<path key={k} className="gd-x" d={`M${X - r * 0.8} ${Y - r * 0.8}l${r * 1.6} ${r * 1.6}m0 ${-r * 1.6}l${-r * 1.6} ${r * 1.6}`} />);
      else if (ch === 'O') out.push(<circle key={k} className="gd-o" cx={X} cy={Y} r={r * 0.85} />);
      else if ('bwruKkfhgdt?'.includes(ch)) {
        const tone = { b: 'black', K: 'black', h: 'black', w: 'white', k: 'white', f: 'white', g: 'black', d: 'white', t: 'black', r: 'p1', u: 'p2', '?': 'back' }[ch as 'b'];
        out.push(<circle key={k} className={`gd-disc gd-${tone}`} cx={X} cy={Y} r={r} />);
        if (ch === 'K' || ch === 'k') out.push(<path key={`${k}c`} className="gd-crown" d={`M${X - 2.2} ${Y + 1.6}l-.3-3.6 1.4 1.2 1.1-2 1.1 2 1.4-1.2-.3 3.6z`} />);
        if (HEADS[ch]) out.push(<path key={`${k}a`} className="gd-crown" fillRule="evenodd" d={HEAD[HEADS[ch]]} transform={`translate(${X} ${Y}) scale(${r / 17})`} />);
        if (ch === '?') out.push(<circle key={`${k}q`} className="gd-back-ring" cx={X} cy={Y} r={r * 0.55} />);
      }
    }),
  );
  b.chars?.forEach(([x, y, t, side]) => {
    out.push(<circle key={`q${x}-${y}`} className={`gd-disc gd-piece-${side}`} cx={cx(x)} cy={cy(y)} r={C * 0.45} />);
    out.push(
      <text key={`t${x}-${y}`} className={`gd-char gd-char-${side}`} x={cx(x)} y={cy(y)} textAnchor="middle" dominantBaseline="central">
        {t}
      </text>,
    );
  });
  b.men?.forEach(([x, y, p, side]) => out.push(<Chessman key={`n${x}-${y}`} game="chess" piece={p} side={side} cx={cx(x)} cy={cy(y)} r={C * 0.46} />));
  b.dots?.forEach(([x, y]) => out.push(<circle key={`d${x}-${y}`} className="gd-dot" cx={cx(x)} cy={cy(y)} r={C * 0.17} />));
  b.crosses?.forEach(([x, y]) => out.push(<path key={`k${x}-${y}`} className="gd-cross" d={`M${cx(x) - 3} ${cy(y) - 3}l6 6m0-6l-6 6`} />));
  b.arrows?.forEach(([x1, y1, x2, y2], i) => {
    const a = Math.atan2(y2 - y1, x2 - x1);
    const ex = cx(x2) - Math.cos(a) * 2;
    const ey = cy(y2) - Math.sin(a) * 2;
    const h = (t: number) => `${ex - 3.6 * Math.cos(a + t)} ${ey - 3.6 * Math.sin(a + t)}`;
    out.push(<path key={`a${i}`} className="gd-arrow" d={`M${cx(x1)} ${cy(y1)}L${ex} ${ey}M${h(0.55)}L${ex} ${ey}L${h(-0.55)}`} />);
  });
  return <g className="gd">{out}</g>;
}
