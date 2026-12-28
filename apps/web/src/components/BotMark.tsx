import type { ReactNode } from 'react';
import type { Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminBots } from '../i18n/adminBots';
import type { Algorithm, BotRow } from '../lib/botRatings';
import { LevelBars } from './ui/Meter';

const LEVEL = { easy: 1, medium: 2, hard: 3 } as const;
export const ALGORITHM_MAJOR = { random: 0, theory: 1, greedy: 3, alphabeta: 4, retro: 5, expectiminimax: 6, mcts: 9, guided: 11 } as const;

/** Sao `points` cánh, một cánh chỉ lên. Bán kính trong đủ rộng cho hai chữ số; càng nhiều cánh thì khía càng nông. */
function star(points: number) {
  const inner = 11.5 + (points - 7) * 0.35;
  const at = (i: number) => {
    const r = i % 2 ? inner : 18;
    const a = (i * Math.PI) / points;
    return `${(18 + r * Math.sin(a)).toFixed(1)} ${(18 - r * Math.cos(a)).toFixed(1)}`;
  };
  return { d: `M${Array.from({ length: points * 2 }, (_, i) => at(i)).join('L')}z`, y: 23 };
}

/** Hình theo số dòng bot: tròn, bán nguyệt, quạt tròn, đa giác 3 đến 6 cạnh, rồi sao từ 7 cánh. `y` là đường chân của số. */
const SHAPES = [
  { d: 'M2 18a16 16 0 1 0 32 0a16 16 0 1 0-32 0z', y: 23 },
  { d: 'M0 28a18 18 0 0 1 36 0z', y: 25 },
  { d: 'M18 34L.2 8.6a31 31 0 0 1 35.6 0z', y: 19 },
  { d: 'M18 1l17 32H1z', y: 28 },
  { d: 'M4 4h28v28H4z', y: 23 },
  { d: 'M18 1.5l17 12.4L28.5 34h-21L1 13.9z', y: 24 },
  { d: 'M18 2l14 8v16l-14 8-14-8V10z', y: 23 },
  // Từ 7 trở đi đa giác trông như hình tròn, nên dùng sao: số cánh bằng số dòng.
  star(7), star(8), star(9), star(10), star(11), star(12), star(13), star(14),
] as const;

/** Hình của dòng bot với số thế hệ ở giữa. */
export function AlgorithmShape({ algorithm, major, size = 28 }: { algorithm: Algorithm; major: string | number; size?: number }) {
  const shape = SHAPES[ALGORITHM_MAJOR[algorithm]];
  return (
    <svg className="bot-shape" width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" focusable="false">
      <path d={shape.d} />
      <text x="18" y={shape.y} textAnchor="middle">{major}</text>
    </svg>
  );
}

/** 100, 1k, 2.5k. */
export const shortCount = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));

export type MarkedBot = Pick<BotRow, 'name' | 'version' | 'algorithm' | 'iterations' | 'level' | 'slot'>;

interface Props {
  bot: MarkedBot;
  size?: number;
  /** Bỏ vạch mức, dùng ở chỗ hẹp. */
  compact?: boolean;
  /** Tên đọc được; `null` khi chữ bên cạnh đã nói tên bot. */
  label?: string | null;
}

/** Huy hiệu thay cho tên bot: hình = thuật toán, số trong hình = thế hệ, vạch = mức, nhãn đặc = số vòng tìm kiếm. */
export default function BotMark({ bot, size = 28, compact, label = bot.name }: Props) {
  return (
    <span className={`bot-mark ${bot.slot ? `viz-c-${bot.slot} bot-slot` : ''}`} title={label ?? undefined}>
      <AlgorithmShape algorithm={bot.algorithm} major={bot.version.split('.')[0]!} size={size} />
      {!compact && bot.level && <span className="bot-bars"><LevelBars level={LEVEL[bot.level]} /></span>}
      {bot.iterations > 0 && <span className="bot-loops" aria-hidden="true">{shortCount(bot.iterations)}</span>}
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

/** Chú giải của huy hiệu. */
export function BotMarkKey({ locale, children }: { locale: Locale; children?: ReactNode }) {
  const t = account[locale];
  return (
    <div className="bot-key">
      <ul>
        {(['random', 'theory', 'greedy', 'alphabeta', 'retro', 'expectiminimax', 'mcts', 'guided'] as const).map((a) => (
          <li key={a}><AlgorithmShape algorithm={a} major={ALGORITHM_MAJOR[a]} size={24} />{t.algorithms[a]}</li>
        ))}
      </ul>
      <span>{adminBots[locale].markKey}</span>
      {children}
    </div>
  );
}
