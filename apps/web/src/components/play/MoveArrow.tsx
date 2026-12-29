/** Mũi tên từ ô đi tới ô đến của nước vừa rồi, vẽ đè lên bàn (không bắt chuột). */
interface Props {
  from: { x: number; y: number };
  to: { x: number; y: number };
}

const HEAD = 11;

export default function MoveArrow({ from, to }: Props) {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  if (len < 1) return null;
  const [ux, uy] = [(to.x - from.x) / len, (to.y - from.y) / len];
  // Dừng trước tâm ô đến để không che quân.
  const tip = { x: to.x - ux * len * 0.18, y: to.y - uy * len * 0.18 };
  const base = { x: tip.x - ux * HEAD, y: tip.y - uy * HEAD };
  return (
    <g className="move-arrow" aria-hidden="true">
      <path className="move-arrow-line" d={`M${from.x} ${from.y}L${base.x} ${base.y}`} />
      <path className="move-arrow-head" d={`M${tip.x} ${tip.y}L${base.x - uy * HEAD * 0.7} ${base.y + ux * HEAD * 0.7}L${base.x + uy * HEAD * 0.7} ${base.y - ux * HEAD * 0.7}Z`} />
    </g>
  );
}
