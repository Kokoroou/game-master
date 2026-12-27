import type { ReactNode } from 'react';
import type { Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminBots } from '../i18n/adminBots';
import type { Algorithm, BotRow } from '../lib/botRatings';
import { LevelBars } from './ui/Meter';

const LEVEL = { easy: 1, medium: 2, hard: 3 } as const;
export const ALGORITHM_MAJOR = { random: 0, mcts: 1, guided: 2, theory: 3, greedy: 4, alphabeta: 5 } as const;

/** Hình của thuật toán (tròn, lục giác, thoi, vuông, tam giác, ngũ giác) với số thế hệ ở giữa. */
export function AlgorithmShape({ algorithm, major, size = 28 }: { algorithm: Algorithm; major: string | number; size?: number }) {
  return (
    <svg className="bot-shape" width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" focusable="false">
      {algorithm === 'random' && <circle cx="18" cy="18" r="16" />}
      {algorithm === 'mcts' && <path d="M18 2l14 8v16l-14 8-14-8V10z" />}
      {algorithm === 'guided' && <path d="M18 1l17 17-17 17L1 18z" />}
      {algorithm === 'theory' && <path d="M4 4h28v28H4z" />}
      {algorithm === 'greedy' && <path d="M18 1l17 32H1z" />}
      {algorithm === 'alphabeta' && <path d="M18 1l17 13-6.500 20h-21L1 14z" />}
      <text x="18" y="23" textAnchor="middle">{major}</text>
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
        {(['random', 'mcts', 'guided', 'theory', 'greedy', 'alphabeta'] as const).map((a) => (
          <li key={a}><AlgorithmShape algorithm={a} major={ALGORITHM_MAJOR[a]} size={24} />{t.algorithms[a]}</li>
        ))}
      </ul>
      <span>{adminBots[locale].markKey}</span>
      {children}
    </div>
  );
}
