/**
 * Quân đen và quân trắng của Cờ Mill, Cờ lật, Cờ đam. Hai bên khác nhau cả về hình: quân đen khắc một vòng tròn, quân
 * trắng có một chấm ở tâm; vua đội vương miện (quân đen giữ vòng khắc, quân trắng thì không).
 */
import type { Side } from '../../engine/sides';

/** Vương miện trong khung 20×16, tâm (0, 0). */
const CROWN = 'M-9 7L-10 -5L-4.5 -0.5L0 -8L4.5 -0.5L10 -5L9 7Z';

export default function Disc({ side, cx, cy, r, king = false, className = '' }: { side: Side; cx: number; cy: number; r: number; king?: boolean; className?: string }) {
  return (
    <g className={`disc disc-${side}${className ? ` ${className}` : ''}`} transform={`translate(${cx} ${cy})`} aria-hidden="true">
      <circle className="disc-body" r={r} />
      {side === 'black' && <circle className="disc-ring" r={r * 0.76} />}
      {king ? <path className="disc-mark" d={CROWN} transform={`scale(${r / 19})`} /> : side === 'white' && <circle className="disc-mark" r={r * 0.17} />}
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
