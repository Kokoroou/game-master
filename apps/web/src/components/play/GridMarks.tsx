/** Số hàng và số cột ở lề trên và lề trái của bàn vuông, khớp cách gọi ô trong lịch sử ("hàng 3, cột 4"). */
export default function GridMarks({ n, size, pad }: { n: number; size: number; pad: number }) {
  return (
    <g className="pc-coords" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <g key={i}>
          <text x={pad + (i + 0.5) * size} y={pad / 2} dominantBaseline="central" textAnchor="middle">{i + 1}</text>
          <text x={pad / 2} y={pad + (i + 0.5) * size} dominantBaseline="central" textAnchor="middle">{i + 1}</text>
        </g>
      ))}
    </g>
  );
}
