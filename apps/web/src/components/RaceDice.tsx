import type { RaceGameId } from '../engine/race';
import Dice from './Dice';

/** Xúc xắc của ba game đua; kết quả luôn có chữ đi kèm. Ur: bốn khối tứ diện, khối ra 1 có đỉnh tô đậm. */
export default function RaceDice({ game, faces, rolling, seat }: { game: RaceGameId; faces: readonly (number | null)[]; rolling: boolean; seat: number | null }) {
  if (game !== 'royal-game-of-ur') return faces.map((face, i) => <Dice key={i} face={face} rolling={rolling && face === null} seat={seat} />);
  const roll = faces[0] ?? null;
  return (
    <svg
      className={`die ur-dice${rolling ? ' is-rolling' : ''}`}
      width="112"
      height="32"
      viewBox="0 0 112 32"
      aria-hidden="true"
      focusable="false"
      style={seat !== null ? { ['--seat' as string]: `var(--p${seat + 1})` } : undefined}
    >
      {[0, 1, 2, 3].map((i) => (
        <g key={i} transform={`translate(${i * 28 + 14} 0)`}>
          <path className="ur-die" d="M0 3L12.5 28H-12.5Z" />
          {roll !== null && i < roll && <path className="ur-die-tip" d="M0 3L6 15H-6Z" />}
        </g>
      ))}
    </svg>
  );
}
