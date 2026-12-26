import type { ReactNode } from 'react';

export interface Choice<T extends string | number> {
  value: T;
  /** Tên đầy đủ: trình đọc màn hình đọc, và hiện khi rê chuột. */
  label: string;
  icon: ReactNode;
  /** Chữ nhỏ dưới biểu tượng; bỏ trống khi tên lựa chọn đang chọn đã hiện ở đầu nhóm (`showValue`). */
  caption?: string;
  disabled?: boolean;
}

interface Props<T extends string | number> {
  legend: string;
  /** Tên của nhóm radio, không trùng với nhóm khác trong trang. */
  name: string;
  value: T | null;
  options: readonly Choice<T>[];
  onChange: (v: T) => void;
  /** Hiện tên lựa chọn đang chọn cạnh tên nhóm, để không cần rê chuột mới biết biểu tượng nghĩa là gì. */
  showValue?: boolean;
  /** `soft`: ô đang chọn có nền nhạt để giữ màu của quân; `bar`: hàng gọn trên thanh tiêu đề, giấu tên nhóm. */
  look?: 'soft' | 'bar';
  describedBy?: string;
}

/** Nhóm lựa chọn một trong nhiều, mỗi lựa chọn là một ô biểu tượng (radio thật nên phím mũi tên dùng được). */
export default function IconChoice<T extends string | number>({ legend, name, value, options, onChange, showValue, look, describedBy }: Props<T>) {
  const current = options.find((o) => o.value === value);
  return (
    <fieldset className={`opts${look ? ` is-${look}` : ''}`} aria-describedby={describedBy}>
      <legend className={look === 'bar' ? 'sr-only' : undefined}>
        {legend}
        {showValue && current && <span className="opts-value" aria-hidden="true">{current.label}</span>}
      </legend>
      <div className="opts-row">
        {options.map((o) => (
          <label key={o.value} className="opt" title={o.label}>
            <input type="radio" name={name} aria-label={o.label} checked={o.value === value} disabled={o.disabled} onChange={() => onChange(o.value)} />
            <span className="opt-face" aria-hidden="true">
              {o.icon}
              {o.caption && <span className="opt-caption">{o.caption}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
