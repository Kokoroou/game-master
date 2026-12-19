/** Mặt xúc xắc vẽ bằng SVG (chỉ minh hoạ; kết quả luôn có chữ đi kèm). */
const PIPS: Record<number, [number, number][]> = {
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [3, 1], [1, 3], [3, 3]],
  5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]],
  6: [[1, 1], [3, 1], [1, 2], [3, 2], [1, 3], [3, 3]],
};

export default function Dice({ face, rolling, seat }: { face: number | null; rolling: boolean; seat: number | null }) {
  return (
    <svg
      className={`die${rolling ? ' is-rolling' : ''}`}
      width="48"
      height="48"
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
      style={seat !== null ? { ['--seat' as string]: `var(--p${seat + 1})` } : undefined}
    >
      <rect className="die-body" x="3" y="3" width="42" height="42" rx="9" />
      {face !== null && (PIPS[face] ?? []).map(([x, y], i) => <circle key={`${face}-${i}`} className="die-pip" cx={x * 11 + 2} cy={y * 11 + 2} r="4" />)}
      {face === null && <path className="die-empty" d="M18 24h12" />}
    </svg>
  );
}
