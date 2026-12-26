import type { VizColor } from './Donut';

interface Props {
  value: number;
  max: number;
  label: string;
  /** Lời đọc giá trị (vd "18 trên 20 credit"); mặc định "value/max". */
  valueText?: string;
  color?: VizColor;
}

/** Thanh mức ngang: đã dùng bao nhiêu trên một giới hạn. */
export default function Meter({ value, max, label, valueText, color = 'accent' }: Props) {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <span
      className={`meter viz-c-${color}`}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(Math.max(value, 0), max)}
      aria-valuetext={valueText ?? `${value}/${max}`}
      title={valueText}
    >
      <span style={{ width: `${share * 100}%` }} />
    </span>
  );
}

/** Vạch mức (Dễ / Vừa / Khó) kiểu cột sóng, theo màu chữ hiện tại. `level` từ 0 (không có) tới `of`. */
export function LevelBars({ level, of = 3, label }: { level: number; of?: number; label?: string }) {
  const w = of * 8 - 2;
  return (
    <svg className="level-bars" width={w} height="16" viewBox={`0 0 ${w} 16`} focusable="false" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {label && <title>{label}</title>}
      {Array.from({ length: of }, (_, i) => {
        const h = 6 + (10 * i) / Math.max(1, of - 1);
        return <rect key={i} x={i * 8} y={16 - h} width="6" height={h} rx="1.5" fill="currentColor" opacity={i < level ? 1 : 0.3} />;
      })}
    </svg>
  );
}
