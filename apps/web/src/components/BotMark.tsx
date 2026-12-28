import type { ReactNode } from 'react';
import type { Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminBots } from '../i18n/adminBots';
import type { Algorithm, BotRow } from '../lib/botRatings';
import { LevelBars } from './ui/Meter';

const LEVEL = { easy: 1, medium: 2, hard: 3 } as const;
export const ALGORITHM_MAJOR = { random: 0, theory: 1, greedy: 2, alphabeta: 3, mcts: 4, guided: 5 } as const;

/** Hình theo số dòng bot: tròn, bán nguyệt, quạt tròn, đa giác 3 đến 6 cạnh, rồi các dáng riêng. `y` là đường chân của số. */
const SHAPES = [
  { d: 'M2 18a16 16 0 1 0 32 0a16 16 0 1 0-32 0z', y: 23 },
  { d: 'M0 28a18 18 0 0 1 36 0z', y: 25 },
  { d: 'M18 34L.2 8.6a31 31 0 0 1 35.6 0z', y: 19 },
  { d: 'M18 1l17 32H1z', y: 28 },
  { d: 'M4 4h28v28H4z', y: 23 },
  { d: 'M18 1.5l17 12.4L28.5 34h-21L1 13.9z', y: 24 },
  { d: 'M18 2l14 8v16l-14 8-14-8V10z', y: 23 },
  // Từ 7 trở đi đa giác nhiều cạnh trông như hình tròn, nên mỗi số một dáng riêng, ruột đủ rộng cho hai chữ số.
  { d: 'M3 3h30v17c0 7-7 12-15 14.5C10 32 3 27 3 20z', y: 22 }, // 7: khiên
  { d: 'M11 1h14l10 10v14L25 35H11L1 25V11z', y: 23 }, // 8: bát giác
  { d: 'M9 1h18v8h8v18h-8v8H9v-8H1V9h8z', y: 23 }, // 9: chữ thập
  { d: 'M1 1q17 9 34 0-9 17 0 34-17-9-34 0 9-17 0-34z', y: 23 }, // 10: vuông cạnh lõm
  { d: 'M1 5h23l11 13-11 13H1z', y: 23 }, // 11: mũi tên
  { d: 'M18.0 0.0L22.3 4.7L28.6 3.4L29.3 9.8L35.1 12.4L32.0 18.0L35.1 23.6L29.3 26.2L28.6 32.6L22.3 31.3L18.0 36.0L13.7 31.3L7.4 32.6L6.7 26.2L0.9 23.6L4.0 18.0L0.9 12.4L6.7 9.8L7.4 3.4L13.7 4.7z', y: 23 }, // 12: sao mười cánh
  { d: 'M9 9a9 9 0 0 1 18 0 9 9 0 0 1 0 18 9 9 0 0 1-18 0 9 9 0 0 1 0-18z', y: 23 }, // 13: bốn cánh
  { d: 'M9 3h27l-9 30H0z', y: 23 }, // 14: bình hành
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
        {(['random', 'theory', 'greedy', 'alphabeta', 'mcts', 'guided'] as const).map((a) => (
          <li key={a}><AlgorithmShape algorithm={a} major={ALGORITHM_MAJOR[a]} size={24} />{t.algorithms[a]}</li>
        ))}
      </ul>
      <span>{adminBots[locale].markKey}</span>
      {children}
    </div>
  );
}
