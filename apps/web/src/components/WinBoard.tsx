import type { CSSProperties } from 'react';

// Minh hoạ cho trang chủ và trang đăng nhập: ván caro 9×9 vừa kết thúc, X nối 5 quân theo đường chéo.
const N = 9;
const S = 40;
/** [hàng, cột, quân], theo thứ tự đặt quân (dùng cho hiệu ứng lần lượt). */
const STORY: [number, number, 'x' | 'o'][] = [
  [2, 2, 'x'], [2, 6, 'o'], [3, 3, 'x'], [3, 5, 'o'], [4, 4, 'x'], [5, 3, 'o'], [5, 5, 'x'], [6, 2, 'o'], [6, 6, 'x'],
];
const at = (n: number) => n * S + S / 2;

/** Có `label` thì là ảnh có tên, không thì chỉ để trang trí. Màu và hiệu ứng theo các lớp bàn cờ trong global.css. */
export default function WinBoard({ label }: { label?: string }) {
  return (
    <svg className="win-board" viewBox={`0 0 ${N * S + 4} ${N * S + 4}`} focusable="false" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <g transform="translate(2 2)">
        <rect className="board-paper" width={N * S} height={N * S} />
        {Array.from({ length: N - 1 }, (_, i) => (
          <path key={i} className="board-cell" d={`M${(i + 1) * S} 0V${N * S}M0 ${(i + 1) * S}H${N * S}`} />
        ))}
        {STORY.map(([r, c, m], i) =>
          m === 'x' ? (
            <path key={i} className="mark mark-x" style={{ '--i': i } as CSSProperties} strokeWidth="4" d={`M${at(c) - 9} ${at(r) - 9}l18 18m0-18l-18 18`} />
          ) : (
            <circle key={i} className="mark mark-o" style={{ '--i': i } as CSSProperties} strokeWidth="4" cx={at(c)} cy={at(r)} r={10} />
          ),
        )}
        <rect className="board-frame" width={N * S} height={N * S} />
        <path className="win-line" pathLength={1} strokeWidth="6" d={`M${at(2)} ${at(2)}L${at(6)} ${at(6)}`} />
      </g>
    </svg>
  );
}
