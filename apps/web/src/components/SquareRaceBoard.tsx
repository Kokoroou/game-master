/**
 * Bàn Rắn và thang (10×10 ngoằn ngoèo) và Trò con ngỗng (xoắn ốc 63 ô). Không có gì để chọn nên bàn chỉ để xem; quân
 * chưa vào bàn đứng ở dải bên dưới.
 */
import { gooseTag, GOOSE_COLS, GOOSE_RC, GOOSE_ROWS, LADDERS, movedPiece, racePiece, SNAKES, snakesRC, waitOf, type GooseTag } from '../engine/race';
import { capitalize } from '../engine/ludo';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';
import { SeatSymbol } from './LudoBoard';

interface Props {
  game: 'snakes-and-ladders' | 'game-of-the-goose';
  snap: Snapshot;
  prev: Snapshot | null;
  locale?: Locale;
}

const S = 60;

/** Hình của ô đặc biệt trong khung 24×24, tự vẽ. */
const GOOSE_ICON: Record<GooseTag, string> = {
  goose: 'M3 15q1-4 7-3q3 0 5-1q1-1 0-4q0-4 3-4q3 0 3 3l2 1-4 1q0 3 1 5q1 7-7 8q-8 0-10-6zM11 21v2M15 20v2',
  bridge: 'M2 17q10-14 20 0M2 21q10-14 20 0M7 11v5M12 9v5M17 11v5',
  inn: 'M4 21V11L12 4l8 7v10zM10 21v-6h4v6',
  // Nhà tù; giếng có hình riêng (`WELL_ICON`).
  trap: 'M4 4h16v17H4zM8 4v17M12 4v17M16 4v17M4 12h16',
  maze: 'M4 20V4h16v16H8V8h8v8h-4v-4',
  skull: 'M6 15q-3-11 6-11t6 11l-2 1v4H8v-4zM9 11h1M14 11h1M11 20v-2M13 20v-2',
};

const WELL_ICON = 'M4 14v6q8 4 16 0v-6M4 14q8-4 16 0q-8 4-16 0M5 13V6l7-4 7 4v7M12 5v9';

/** Thân rắn uốn quanh đoạn thẳng từ đầu tới đuôi. */
function snakePath(x1: number, y1: number, x2: number, y2: number): string {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const waves = Math.max(2, Math.round(len / 90)) * 2;
  const [nx, ny] = [-(y2 - y1) / len, (x2 - x1) / len];
  let d = `M${x1} ${y1}`;
  for (let i = 0; i < waves; i++) {
    const at = (t: number, off: number) => `${(x1 + (x2 - x1) * t + nx * off).toFixed(1)} ${(y1 + (y2 - y1) * t + ny * off).toFixed(1)}`;
    d += `Q${at((i + 0.5) / waves, i % 2 ? -18 : 18)} ${at((i + 1) / waves, 0)}`;
  }
  return d;
}

export default function SquareRaceBoard({ game, snap, prev, locale = 'vi' }: Props) {
  const L = play[locale];
  const goose = game === 'game-of-the-goose';
  const [rows, cols, count] = goose ? [GOOSE_ROWS, GOOSE_COLS, 63] : [10, 10, 100];
  const rc = (cell: number) => (goose ? GOOSE_RC[cell]! : snakesRC(cell));
  const center = (cell: number) => {
    const [r, c] = rc(cell);
    return { x: (c + 0.5) * S, y: (r + 0.5) * S };
  };
  const pieces = snap.pieces ?? [];
  const last = movedPiece(prev, snap);
  const place = (owner: number, progress: number) => {
    if (progress < 0) return { x: (0.5 + owner) * S, y: (rows + 0.6) * S, r: S * 0.3 };
    const here = pieces.filter((p) => p.progress === progress);
    const i = here.findIndex((p) => p.owner === owner);
    const c = center(progress);
    if (here.length === 1) return { x: c.x, y: c.y, r: S * 0.3 };
    return { x: c.x + ((i % 2) - 0.5) * S * 0.44, y: c.y + (Math.floor(i / 2) - (here.length > 2 ? 0.5 : 0)) * S * 0.44, r: S * 0.2 };
  };

  return (
    <div className="board-wrap sow-wrap">
      <svg className={`board race-board${goose ? ' is-goose' : ''}`} viewBox={`-4 -4 ${cols * S + 8} ${(rows + 1.1) * S + 8}`} role="group" aria-label={goose ? L.gooseBoard : L.snakesBoard}>
        <rect className="board-paper" x={0} y={0} width={cols * S} height={rows * S} />
        <g aria-hidden="true">
          {Array.from({ length: count }, (_, cell) => {
            const [r, c] = rc(cell);
            const tag = goose ? gooseTag(cell) : null;
            const goal = cell === count - 1;
            return (
              <g key={cell}>
                <rect className={`race-cell${goal ? ' is-goal' : tag ? ` is-${tag === 'goose' ? 'goose' : 'special'}` : (r + c) % 2 ? ' is-dark' : ''}`} x={c * S} y={r * S} width={S} height={S} />
                <text className="race-number" x={c * S + 5} y={r * S + 15}>{cell + 1}</text>
                {tag && <path className="race-icon" d={cell === 30 ? WELL_ICON : GOOSE_ICON[tag]} transform={`translate(${c * S + 18} ${r * S + 17}) scale(1.45)`} />}
                {goal && <path className="race-flag" d="M0 14V-14L18-7L0 0" transform={`translate(${(c + 0.4) * S} ${(r + 0.6) * S})`} />}
              </g>
            );
          })}
          {/* Vách của đường xoắn ốc: kẻ đậm giữa hai ô kề nhau mà không liền số. */}
          {goose &&
            GOOSE_RC.flatMap(([r, c], cell) =>
              ([[0, 1], [1, 0]] as const).flatMap(([dr, dc]) => {
                const other = GOOSE_RC.findIndex(([a, b]) => a === r + dr && b === c + dc);
                if (other < 0 || Math.abs(other - cell) === 1) return [];
                return [<path key={`${cell}-${dr}`} className="race-wall" d={dc ? `M${(c + 1) * S} ${r * S}v${S}` : `M${c * S} ${(r + 1) * S}h${S}`} />];
              }),
            )}
          {!goose &&
            LADDERS.map(([a, b]) => {
              const [p, q] = [center(a), center(b)];
              const len = Math.hypot(q.x - p.x, q.y - p.y);
              const angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
              const rungs = Math.floor(len / 18);
              return (
                <path
                  key={a}
                  className="race-ladder"
                  transform={`translate(${p.x} ${p.y}) rotate(${angle})`}
                  d={`M0-8H${len}M0 8H${len}${Array.from({ length: rungs }, (_, i) => `M${((i + 0.5) * len) / rungs}-8v16`).join('')}`}
                />
              );
            })}
          {!goose &&
            SNAKES.map(([a, b]) => {
              const [p, q] = [center(a), center(b)];
              return (
                <g key={a}>
                  <path className="race-snake" d={snakePath(p.x, p.y, q.x, q.y)} />
                  <circle className="race-snake-head" cx={p.x} cy={p.y} r={10} />
                  <path className="race-snake-eyes" d={`M${p.x - 3.5} ${p.y - 2}v.1M${p.x + 3.5} ${p.y - 2}v.1`} />
                </g>
              );
            })}
          <rect className="board-frame" x={0} y={0} width={cols * S} height={rows * S} />
          {pieces.some((p) => p.progress < 0) && (
            <text className="race-off" x={(snap.players + 0.2) * S} y={(rows + 0.6) * S} dominantBaseline="central">{L.raceOff}</text>
          )}
        </g>
        {pieces.map((p) => {
          const at = place(p.owner, p.progress);
          const wait = goose ? waitOf(snap, p.owner) : 0;
          const label = [capitalize(racePiece(p.owner, null, locale)), (p.progress < 0 ? L.raceOff : L.raceSquare(p.progress + 1)).toLowerCase(), wait > 0 ? L.raceWait(wait) : ''].filter(Boolean).join(', ');
          return (
            <g key={p.owner} className={`piece${last?.owner === p.owner ? ' is-last' : ''}`} role="img" aria-label={label} style={{ ['--seat' as string]: `var(--p${p.owner + 1})` }}>
              <circle className="piece-body" cx={at.x} cy={at.y} r={at.r} />
              <SeatSymbol seat={p.owner} cx={at.x} cy={at.y} r={at.r * 0.5} className="piece-symbol" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
