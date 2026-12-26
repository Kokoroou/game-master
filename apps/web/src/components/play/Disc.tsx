/**
 * Quân đen và quân trắng của các game bàn cờ. Hai bên khác nhau cả về hình: quân đen khắc một vòng tròn, quân trắng có
 * một chấm ở tâm; vua đội vương miện (quân đen giữ vòng khắc, quân trắng thì không). Cáo là quân trắng mang hình đầu cáo
 * tai nhọn, chó săn là quân đen mang hình đầu chó tai cụp; ngỗng, hổ là quân đen, dê là
 * quân trắng, mỗi loài một hình. Quân đỏ (Cờ tướng) có nền sáng, viền và vòng khắc đỏ.
 */
import type { Side } from '../../engine/sides';

/** Vương miện trong khung 20×16, tâm (0, 0). */
const CROWN = 'M-9 7L-10 -5L-4.5 -0.5L0 -8L4.5 -0.5L10 -5L9 7Z';

/** Đầu cáo và đầu chó, cùng cỡ với vương miện; hai mắt là lỗ thủng (`evenodd`). */
export const HEAD: Partial<Record<Side, string>> = {
  fox: 'M-11 -11L-5 -6.5Q0 -8 5 -6.5L11 -11L10 0Q6 4 2 10Q0 12 -2 10Q-6 4 -10 0ZM-6 -1.5L-2 0.5L-5 1.5ZM6 -1.5L2 0.5L5 1.5Z',
  hound: 'M-5 -9Q0 -11 5 -9Q11 -10 12.5 -3Q13 3 10 5Q8 3 7 0Q6.5 6 4 9Q0 12 -4 9Q-6.5 6 -7 0Q-8 3 -10 5Q-13 3 -12.5 -3Q-11 -10 -5 -9ZM-3.5 -4a1.5 1.5 0 1 0 0.01 0ZM3.5 -4a1.5 1.5 0 1 0 0.01 0ZM-2 4h4l-2 2.5Z',
  // Ngỗng nghiêng: cổ cong, mỏ bên phải.
  goose: 'M-9 11Q-5 5 -5 -1Q-6 -10 1 -11Q6 -11.5 7 -7L13 -4.5L6.5 -2.5Q3 -1 3 3Q4 8 9 11ZM2 -7.5a1.4 1.4 0 1 0 0.01 0Z',
  // Dê: hai sừng cong, tai ngang, chòm râu.
  goat: 'M-3 -5Q-4 -12 -10 -11Q-7 -9 -6.5 -4L-13 -2.5L-6.5 0Q-5 5 -2.5 7L0 13L2.5 7Q5 5 6.5 0L13 -2.5L6.5 -4Q7 -9 10 -11Q4 -12 3 -5ZM-3 -1.5a1.3 1.3 0 1 0 0.01 0ZM3 -1.5a1.3 1.3 0 1 0 0.01 0Z',
  // Hổ: tai tròn, vằn trên trán và hai má.
  tiger: 'M-11 -8A3.5 3.5 0 0 1 -5 -10Q0 -11.5 5 -10A3.5 3.5 0 0 1 11 -8Q12.5 -4 11 1Q9 9 0 11Q-9 9 -11 1Q-12.5 -4 -11 -8ZM-0.9 -9.5L0.9 -9.5L0 -4ZM-4.5 -8.5L-2.8 -9L-2.6 -4.5ZM4.5 -8.5L2.8 -9L2.6 -4.5ZM-11 1L-6.5 2.2L-10 4ZM11 1L6.5 2.2L10 4ZM-7 -2.5L-2.5 -1L-6 0.5ZM7 -2.5L2.5 -1L6 0.5ZM-2.5 4H2.5L0 7Z',
};

const TONE: Partial<Record<Side, 'black' | 'white'>> = { fox: 'white', hound: 'black', goose: 'black', goat: 'white', tiger: 'black', attacker: 'black', defender: 'white' };

export default function Disc({ side, cx, cy, r, king = false, className = '' }: { side: Side; cx: number; cy: number; r: number; king?: boolean; className?: string }) {
  const head = HEAD[side];
  const tone = TONE[side] ?? side;
  return (
    <g className={`disc disc-${tone}${className ? ` ${className}` : ''}`} transform={`translate(${cx} ${cy})`} aria-hidden="true">
      <circle className="disc-body" r={r} />
      {(tone === 'black' || tone === 'red') && !head && <circle className="disc-ring" r={r * 0.76} />}
      {head ? <path className="disc-mark" fillRule="evenodd" d={head} transform={`scale(${r / 17})`} /> : king ? <path className="disc-mark" d={CROWN} transform={`scale(${r / 19})`} /> : tone === 'white' && <circle className="disc-mark" r={r * 0.17} />}
    </g>
  );
}

/** Dấu chéo trên quân sắp bị bắt; nền giấy phía sau để dấu nổi trên cả quân đen lẫn quân trắng. */
export function CrossBadge({ x, y }: { x: number; y: number }) {
  return (
    <g className="pc-badge" aria-hidden="true">
      <circle cx={x} cy={y} r="13" />
      <path className="pc-cross" d={`M${x - 6} ${y - 6}l12 12m0 -12l-12 12`} />
    </g>
  );
}

/** Quân nhỏ đặt cạnh tên người chơi. */
export function SideIcon({ side }: { side: Side }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false" className="side-icon">
      <Disc side={side} cx={10} cy={10} r={8.5} />
    </svg>
  );
}
