import type { ReactNode } from 'react';

/** Màu theo nghĩa (thắng/hoà/thua, trạng thái) hoặc theo thứ tự chuỗi 1–7; giá trị nằm ở tokens.css. */
export type VizColor = 'win' | 'draw' | 'loss' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | 'accent' | 'ok' | 'warn' | 'danger';

export interface Segment {
  value: number;
  color: VizColor;
  /** Tên và số của phần này, hiện khi rê chuột (vd "Thắng 46%"). */
  label?: string;
}

interface Props {
  segments: readonly Segment[];
  /** Câu đọc thay cho hình: phải nói đủ số liệu, vì màu không tự nói được. */
  label: string;
  /** Giá trị ứng với cả vòng. Mặc định là tổng các phần; đặt lớn hơn để phần còn lại hiện là rãnh trống. */
  max?: number;
  size?: number;
  thickness?: number;
  /** Nửa vòng (đồng hồ đo). */
  half?: boolean;
  /** Chữ ở giữa. */
  children?: ReactNode;
}

const GAP = 2; // khe giữa hai phần, px

export default function Donut({ segments, label, max, size = 88, thickness = size / 5.5, half, children }: Props) {
  const r = (size - thickness) / 2;
  const c = size / 2;
  const length = Math.PI * r * (half ? 1 : 2);
  const parts = segments.filter((s) => s.value > 0);
  const sum = parts.reduce((a, s) => a + s.value, 0);
  const total = Math.max(max ?? sum, sum);
  const arc = `M${c - r} ${c}A${r} ${r} 0 0 1 ${c + r} ${c}`;
  const d = half ? arc : `${arc}A${r} ${r} 0 0 1 ${c - r} ${c}`;
  let start = 0;
  return (
    <span className={half ? 'donut donut-half' : 'donut'} style={{ width: size, height: half ? c : size }}>
      <svg width={size} height={half ? c : size} viewBox={`0 0 ${size} ${half ? c : size}`} role="img" aria-label={label} fill="none" strokeWidth={thickness}>
        {/* Đường vẽ bắt đầu ở bên trái; vòng đủ thì xoay để bắt đầu từ đỉnh. */}
        <g transform={half ? undefined : `rotate(90 ${c} ${c})`}>
          <path className="donut-track" d={d} />
          {parts.map((s, i) => {
            const len = (s.value / total) * length;
            const at = start;
            start += len;
            const gap = parts.length > 1 ? GAP : 0;
            return (
              <path key={i} className={`donut-seg viz-c-${s.color}`} d={d} strokeDasharray={`${Math.max(len - gap, 0.5)} ${length * 2}`} strokeDashoffset={-at}>
                {s.label && <title>{s.label}</title>}
              </path>
            );
          })}
        </g>
      </svg>
      {children != null && <span className="donut-center" aria-hidden="true">{children}</span>}
    </span>
  );
}

/** Chú thích màu; bắt buộc khi hình có từ hai màu trở lên. */
export function Legend({ items }: { items: readonly { label: ReactNode; color: VizColor }[] }) {
  return (
    <ul className="legend">
      {items.map((x) => (
        <li key={x.color}><span className={`legend-key viz-c-${x.color}`} aria-hidden="true" />{x.label}</li>
      ))}
    </ul>
  );
}
