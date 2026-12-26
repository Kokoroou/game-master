interface Props {
  /** Số cột; cũng là số hàng nếu không ghi `rows`. */
  n: number;
  rows?: number;
  size: number;
  pad: number;
  /** Nhãn cột và hàng thứ `i` (từ 0); mặc định là số thứ tự từ 1. */
  colLabel?: (i: number) => string;
  rowLabel?: (i: number) => string;
}

const ordinal = (i: number) => String(i + 1);
export const columnLetter = (i: number) => String.fromCharCode(97 + i);

/** Nhãn cột ở lề trên và nhãn hàng ở lề trái của bàn, khớp cách gọi ô trong lịch sử ("hàng 3, cột 4", "e4"). */
export default function GridMarks({ n, rows = n, size, pad, colLabel = ordinal, rowLabel = ordinal }: Props) {
  return (
    <g className="pc-coords" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <text key={`c${i}`} x={pad + (i + 0.5) * size} y={pad / 2} dominantBaseline="central" textAnchor="middle">{colLabel(i)}</text>
      ))}
      {Array.from({ length: rows }, (_, i) => (
        <text key={`r${i}`} x={pad / 2} y={pad + (i + 0.5) * size} dominantBaseline="central" textAnchor="middle">{rowLabel(i)}</text>
      ))}
    </g>
  );
}
