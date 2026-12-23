// Các mảnh vẽ cho hình đại diện (khung 72×72): lá bài, quân domino/mạt chược, xúc xắc, hố rải hạt. Nét tự vẽ.
import type { ReactNode } from 'react';

export type Suit = 's' | 'h' | 'd' | 'c';

/** Bốn chất bài trong khung 10×10, tâm (0, 0). */
const SUIT: Record<Suit, string> = {
  s: 'M0-5C2-2 5-1 5 2a2.4 2.4 0 0 1-4.2 1.6L2 5h-4l1.2-1.4A2.4 2.4 0 0 1-5 2c0-3 3-4 5-7z',
  h: 'M0 5C-2 2.5-5 1-5-1.8a2.6 2.6 0 0 1 5-1a2.6 2.6 0 0 1 5 1C5 1 2 2.5 0 5z',
  d: 'M0-5L4 0L0 5L-4 0z',
  c: 'M0-5a2.4 2.4 0 0 1 1.9 3.9a2.4 2.4 0 1 1-1.3 3.4L2 5h-4l1.4-2.7a2.4 2.4 0 1 1-1.3-3.4A2.4 2.4 0 0 1 0-5z',
};

export const isRed = (s: Suit) => s === 'h' || s === 'd';

export function SuitMark({ s, x, y, size }: { s: Suit; x: number; y: number; size: number }) {
  return <path className={isRed(s) ? 'gd-suit gd-red' : 'gd-suit'} d={SUIT[s]} transform={`translate(${x} ${y}) scale(${size / 10})`} />;
}

/** `'As'`, `'10h'`, `'?'` (úp). */
export function Card({ c, x, y, rot = 0, w = 22 }: { c: string; x: number; y: number; rot?: number; w?: number }) {
  const h = w * 1.42;
  const t = `translate(${x} ${y})${rot ? ` rotate(${rot} ${w / 2} ${h})` : ''}`;
  if (c === '?')
    return (
      <g transform={t}>
        <rect className="gd-card-back" width={w} height={h} rx="3" />
        <path className="gd-card-weave" d={`M4 4L${w - 4} ${h - 4}M${w - 4} 4L4 ${h - 4}`} />
      </g>
    );
  const s = c.slice(-1) as Suit;
  const rank = c.slice(0, -1);
  return (
    <g transform={t}>
      <rect className="gd-card" width={w} height={h} rx="3" />
      <text className={isRed(s) ? 'gd-rank gd-red' : 'gd-rank'} x={3} y={10} fontSize={w * 0.4}>
        {rank}
      </text>
      <SuitMark s={s} x={w / 2 + 2} y={h * 0.66} size={w * 0.5} />
    </g>
  );
}

/** Xoè quạt 2 tới 5 lá. */
export function Fan({ cards, y = 17 }: { cards: readonly string[]; y?: number }) {
  const n = cards.length;
  const step = n > 3 ? 11 : 15;
  const x0 = 36 - ((n - 1) * step + 22) / 2;
  return (
    <>
      {cards.map((c, i) => (
        <Card key={i} c={c} x={x0 + i * step} y={y + Math.abs(i - (n - 1) / 2) * 2} rot={(i - (n - 1) / 2) * 8} />
      ))}
    </>
  );
}

/** Lá bài hoa: khung đứng với hoa, trăng hoặc dải giấy. */
export function Flower({ x, y, kind }: { x: number; y: number; kind: 'moon' | 'bloom' | 'ribbon' | 'leaf' }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect className="gd-flower" width="19" height="31" rx="2.5" />
      {kind === 'moon' && (
        <>
          <circle className="gd-fill-p4" cx="9.5" cy="10" r="5.5" />
          <path className="gd-fill-ink" d="M1 31v-9q5-6 9 0q4-7 8 0v9z" />
        </>
      )}
      {kind === 'bloom' &&
        [[7, 9], [13, 16], [6, 22]].map(([cx, cy]) => (
          <g key={cy} transform={`translate(${cx} ${cy})`}>
            {[0, 72, 144, 216, 288].map((a) => <circle key={a} className="gd-fill-p1" cy="-2.4" r="2" transform={`rotate(${a})`} />)}
            <circle className="gd-fill-p4" r="1.4" />
          </g>
        ))}
      {kind === 'ribbon' && (
        <>
          <path className="gd-stroke-p3" d="M4 4q8 8 2 16t4 8" />
          <path className="gd-fill-p2" d="M7 8l7 2v14l-3.5-3L7 22z" />
        </>
      )}
      {kind === 'leaf' && <path className="gd-stroke-p3" d="M9.5 28V8M9.5 14q-7-1-6-8q7 1 6 8M9.5 21q7-1 6-8q-7 1-6 8" />}
    </g>
  );
}

/** Mặt xúc xắc 1 tới 6. */
export function Die({ x, y, n, size = 22 }: { x: number; y: number; n: number; size?: number }) {
  const P: Record<number, [number, number][]> = {
    1: [[2, 2]],
    2: [[1, 1], [3, 3]],
    3: [[1, 1], [2, 2], [3, 3]],
    4: [[1, 1], [3, 1], [1, 3], [3, 3]],
    5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
    6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]],
  };
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect className="gd-card" width={size} height={size} rx={size / 5} />
      {P[n]!.map(([px, py], i) => <circle key={i} className="gd-fill-ink" cx={(px * size) / 4} cy={(py * size) / 4} r={size / 13} />)}
    </g>
  );
}

/** Quân domino nằm dọc. */
export function Domino({ x, y, a, b, rot = 0 }: { x: number; y: number; a: number; b: number; rot?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot} 9 18)`}>
      <Die x={0} y={0} n={a} size={18} />
      <Die x={0} y={18} n={b} size={18} />
      <rect className="gd-none" width="18" height="36" rx="4" />
    </g>
  );
}

/** Quân mạt chược: chấm, gậy hoặc một chữ. */
export function Tile({ x, y, face, children }: { x: number; y: number; face?: 'dots' | 'bars'; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect className="gd-tile-side" x="1.5" y="2" width="17" height="26" rx="3" />
      <rect className="gd-card" width="17" height="26" rx="3" />
      {face === 'dots' && [[5, 7], [12, 13], [5, 19]].map(([cx, cy], i) => <circle key={i} className={i === 1 ? 'gd-fill-p1' : 'gd-fill-p2'} cx={cx} cy={cy} r="3" />)}
      {face === 'bars' && [4, 8.5, 13].map((cx) => <rect key={cx} className="gd-fill-p3" x={cx - 1.2} y="5" width="2.4" height="16" rx="1.2" />)}
      {children}
    </g>
  );
}

/** Bàn rải hạt: hai hàng `n` hố; `stores`: hai kho bầu dục hoặc hai ô quan nửa tròn. */
export function Sowing({ n, seeds, stores, quan }: { n: number; seeds: number; stores: boolean; quan?: boolean }) {
  const step = 44 / n;
  const x0 = 14 + step / 2;
  return (
    <g>
      <rect className="gd-wood" x="3" y="19" width="66" height="34" rx={quan ? 17 : 10} />
      {stores && [8.5, 63.5].map((cx) => <ellipse key={cx} className="gd-pit" cx={cx} cy="36" rx="4" ry="12" />)}
      {quan && <path className="gd-line" d="M14 20v32M58 20v32" />}
      {Array.from({ length: n }, (_, i) =>
        [28, 44].map((cy) => (
          <g key={`${i}-${cy}`}>
            <circle className="gd-pit" cx={x0 + i * step} cy={cy} r={step * 0.44} />
            {Array.from({ length: seeds }, (_, k) => (
              <circle key={k} className={cy === 28 ? 'gd-fill-p2' : 'gd-fill-p1'} cx={x0 + i * step + ((k % 2) - 0.5) * step * 0.34} cy={cy + (Math.floor(k / 2) - (seeds > 2 ? 0.5 : 0)) * step * 0.34} r={step * 0.13} />
            ))}
          </g>
        )),
      )}
    </g>
  );
}
