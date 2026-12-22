/**
 * Cụm hạt vẽ bằng chấm mực theo vòng xoắn hướng dương (góc vàng): số hạt nào cũng xếp gọn trong một hố tròn mà không
 * chồng lên nhau. Chỉ là hình minh hoạ: con số luôn được ghi bằng chữ bên cạnh (và trong nhãn ARIA).
 */

/** Số chấm vẽ tối đa trong một hố; nhiều hơn thì chỉ đọc con số. */
export const MAX_DRAWN = 30;

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** Toạ độ (tương đối với tâm) của `n` hạt trong vòng bán kính `radius`. */
export function seedLayout(n: number, radius: number, seedR: number): { x: number; y: number }[] {
  const k = Math.min(n, MAX_DRAWN);
  if (k <= 0) return [];
  if (k === 1) return [{ x: 0, y: 0 }];
  const step = Math.min(seedR * 2.3, (radius - seedR) / Math.sqrt(k - 0.5));
  return Array.from({ length: k }, (_, i) => {
    const r = step * Math.sqrt(i + 0.5);
    const a = i * GOLDEN;
    return { x: r * Math.cos(a), y: r * Math.sin(a) };
  });
}

export default function Seeds({ n, cx, cy, radius, seedR, className = 'seed' }: { n: number; cx: number; cy: number; radius: number; seedR: number; className?: string }) {
  return (
    <g className="seeds" aria-hidden="true">
      {seedLayout(n, radius, seedR).map((p, i) => (
        <circle key={i} className={className} cx={cx + p.x} cy={cy + p.y} r={seedR} />
      ))}
    </g>
  );
}
