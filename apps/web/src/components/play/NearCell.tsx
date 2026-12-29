/** Khung chọn nhỏ đặt ngay dưới (hoặc trên, nếu sát mép màn hình) một ô của bàn cờ. Cha phải là `.near-host`. */
import { useLayoutEffect, useRef, type HTMLAttributes } from 'react';

interface Props extends HTMLAttributes<HTMLDivElement> {
  /** Phần tử ô cần bám theo. */
  anchor: () => Element | null | undefined;
}

const GAP = 6;

export default function NearCell({ anchor, className = '', children, ...rest }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      const host = el?.parentElement;
      const cell = anchor();
      if (!el || !host || !cell) return;
      const h = host.getBoundingClientRect();
      const c = cell.getBoundingClientRect();
      const left = c.left + c.width / 2 - h.left - el.offsetWidth / 2;
      el.style.left = `${Math.max(0, Math.min(left, h.width - el.offsetWidth))}px`;
      const fitsBelow = c.bottom + GAP + el.offsetHeight <= window.innerHeight;
      el.style.top = `${fitsBelow ? c.bottom - h.top + GAP : c.top - h.top - el.offsetHeight - GAP}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  });
  return (
    <div ref={ref} className={`near-cell ${className}`} {...rest}>
      {children}
    </div>
  );
}
