// Tóm tắt bằng biểu tượng của một game: đổi các giá trị trung tính trong frontmatter thành nhãn theo ngôn ngữ.
import { DEFAULT_LOCALE, fmt, type Locale } from '../i18n';
import { guide } from '../i18n/guide';

export type BalanceLevel = 'fair' | 'slight-first' | 'first-advantage' | 'unknown';
/** Nguồn của một nhận định: `measured` đo bằng engine, `published` kết quả đã công bố, `estimate` ước lượng thô. */
export type Basis = 'measured' | 'published' | 'estimate';
export type Scale = 1 | 2 | 3 | 4 | 5;

export interface GameMeta {
  players: { min: number; max: number };
  /** Số phút một ván người với người, ước lượng. */
  duration: { min: number; max: number };
  balance: BalanceLevel;
  balanceBasis: Basis;
  /** 1 = thuần kỹ năng, 5 = chủ yếu may rủi. */
  luck: Scale;
  /** 1 = rất dễ học, 5 = phức tạp. */
  complexity: Scale;
  age: number;
}

export type ChipKey = 'players' | 'duration' | 'balance' | 'luck' | 'complexity' | 'age';

export interface Chip {
  key: ChipKey;
  label: string;
  value: string;
  /** Chú thích nhỏ: "ước lượng", "đo bằng engine"... */
  note?: string;
  /** Mức 1..5 để vẽ thanh nhỏ (chỉ thêm tín hiệu thị giác; giá trị đã có chữ). */
  level?: number;
}

export function summaryChips(meta: GameMeta, locale: Locale = DEFAULT_LOCALE): Chip[] {
  const L = guide[locale];
  const basis = { measured: L.basisMeasured, published: L.basisPublished, estimate: L.basisEstimate }[meta.balanceBasis];
  const { players: p, duration: d } = meta;
  return [
    {
      key: 'players',
      label: L.chipPlayers,
      value: p.min === p.max ? fmt(L.playersValue, { n: p.min }) : fmt(L.playersRange, { min: p.min, max: p.max }),
    },
    {
      key: 'duration',
      label: L.chipDuration,
      value: fmt(L.durationValue, { min: d.min, max: d.max }),
      note: L.estimate,
    },
    { key: 'balance', label: L.chipBalance, value: L.balance[meta.balance], note: basis },
    { key: 'luck', label: L.chipLuck, value: L.luck[meta.luck], level: meta.luck },
    { key: 'complexity', label: L.chipComplexity, value: L.complexity[meta.complexity], level: meta.complexity },
    { key: 'age', label: L.chipAge, value: fmt(L.ageValue, { n: meta.age }), note: L.estimate },
  ];
}
