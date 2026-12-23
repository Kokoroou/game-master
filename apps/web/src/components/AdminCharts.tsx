/**
 * Biểu đồ của trang /admin, viết tay bằng HTML/CSS (không thư viện, hợp CSP). Mỗi mốc nhận tiêu điểm được và có
 * chú thích khi rê chuột; số chính xác luôn còn ở bảng cạnh biểu đồ.
 */
import type { CSSProperties, ReactNode } from 'react';
import { THINK_BUDGET_MS, formatMs } from '../engine/bots';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { adminCharts } from '../i18n/adminCharts';

/** Bảng số liệu gập lại dưới biểu đồ. */
export function TableView({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <details className="admin-howto">
      <summary>{adminCharts[locale].table}</summary>
      {children}
    </details>
  );
}

export function Figure({ title, note, legend, children }: { title: string; note?: string; legend?: ReactNode; children: ReactNode }) {
  return (
    <figure className="viz">
      <figcaption>{title}</figcaption>
      {legend}
      {children}
      {note && <p className="viz-note">{note}</p>}
    </figure>
  );
}

function Legend({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <ul className="viz-legend">
      {items.map(([kind, label]) => (
        <li key={kind}>
          <span className={`viz-key viz-key-${kind}`} aria-hidden="true" />
          {label}
        </li>
      ))}
    </ul>
  );
}

const pos = (percent: number): CSSProperties => ({ left: `${percent}%` });
/** Chú thích của một mốc: cũng là tên đọc được của nó. */
const mark = (text: string) => ({ tabIndex: 0, role: 'img', 'aria-label': text, 'data-tip': text }) as const;

/** Thanh ngang một chuỗi, mỗi dòng một mục. */
export function BarList({ rows, format }: { rows: { key: string; label: string; value: number }[]; format: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="viz-rows viz-rows-wide">
      {rows.map((r) => (
        <li key={r.key} {...mark(`${r.label}: ${format(r.value)}`)}>
          <span className="viz-label">{r.label}</span>
          <span className="viz-track">
            <span className="viz-bar" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="viz-value">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Cột theo ngày, cũ bên trái; đường nét đứt là hạn mức nếu có. */
export function Columns({ locale, title, points, limit }: { locale: Locale; title: string; points: { date: string; value: number }[]; limit?: number }) {
  const t = adminCharts[locale];
  const nf = new Intl.NumberFormat(INTL_TAG[locale]);
  const max = Math.max(1, limit ?? 0, ...points.map((p) => p.value));
  const peak = Math.max(...points.map((p) => p.value));
  const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString(INTL_TAG[locale], { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  return (
    <Figure title={title} note={limit === undefined ? undefined : fmt(t.limit, { n: nf.format(limit) })}>
      <div className="viz-columns">
        {limit !== undefined && <span className="viz-limit" style={{ bottom: `${(limit / max) * 100}%` }} aria-hidden="true" />}
        {points.map((p, i) => (
          <div key={p.date} className="viz-column" {...mark(`${day(p.date)}: ${nf.format(p.value)}`)}>
            <span className="viz-column-bar" style={{ height: `${(p.value / max) * 100}%` }}>
              {/* Chỉ ghi số ở ngày cao nhất và hôm nay. */}
              {p.value > 0 && (p.value === peak || i === points.length - 1) && <span className="viz-cap">{nf.format(p.value)}</span>}
            </span>
          </div>
        ))}
      </div>
      {points.length > 0 && (
        <div className="viz-ends" aria-hidden="true">
          <span>{day(points[0]!.date)}</span>
          <span>{day(points[points.length - 1]!.date)}</span>
        </div>
      )}
    </Figure>
  );
}

export interface WdlRow {
  key: string;
  label: string;
  wins: number;
  draws: number;
  losses: number;
}

const share = (n: number, total: number) => (total === 0 ? 0 : (n / total) * 100);

/** Một thanh 100%: thắng, hoà, thua theo thứ tự cố định. */
export function WdlBar({ wins, draws, losses }: { wins: number; draws: number; losses: number }) {
  const total = wins + draws + losses;
  return (
    <span className="viz-stack" aria-hidden="true">
      {([['win', wins], ['draw', draws], ['loss', losses]] as const).map(
        ([kind, n]) => n > 0 && <span key={kind} className={`viz-seg viz-key-${kind}`} style={{ flexGrow: share(n, total) }} />,
      )}
    </span>
  );
}

export function WdlChart({ locale, title, rows }: { locale: Locale; title: string; rows: WdlRow[] }) {
  const t = adminCharts[locale];
  return (
    <Figure title={title} legend={<Legend items={[['win', t.win], ['draw', t.draw], ['loss', t.loss]]} />}>
      <ul className="viz-rows viz-named">
        {rows.map((r) => {
          const total = r.wins + r.draws + r.losses;
          const score = `${Math.round(share(r.wins + r.draws / 2, total))}%`;
          return (
            <li key={r.key} {...mark(`${r.label}: ${t.win} ${r.wins}, ${t.draw} ${r.draws}, ${t.loss} ${r.losses}`)}>
              <span className="viz-label">{r.label}</span>
              <WdlBar wins={r.wins} draws={r.draws} losses={r.losses} />
              <span className="viz-value">{score}</span>
            </li>
          );
        })}
      </ul>
    </Figure>
  );
}

/** Bước trục tròn số (1, 2, 5 × 10ⁿ) cho khoảng `span`. */
function step(span: number): number {
  const raw = span / 4;
  const base = 10 ** Math.floor(Math.log10(raw));
  return base * ([1, 2, 5, 10].find((m) => m * base >= raw) ?? 10);
}

function Axis({ ticks }: { ticks: { at: number; label: string }[] }) {
  return (
    <div className="viz-axis" aria-hidden="true">
      <span />
      <span className="viz-axis-track">
        {ticks.map((x) => (
          <span key={x.at} style={{ ...pos(x.at), transform: `translateX(-${x.at}%)` }}>
            {x.label}
          </span>
        ))}
      </span>
      <span />
    </div>
  );
}

const Grid = ({ ticks }: { ticks: { at: number }[] }) => (
  <>
    {ticks.map((x) => (
      <span key={x.at} className="viz-grid" style={pos(x.at)} />
    ))}
  </>
);

/** Chấm μ và khoảng μ ± σ; trục không bắt đầu từ 0 vì đây là vị trí, không phải độ dài. */
export function RatingChart({ locale, rows }: { locale: Locale; rows: { key: string; label: string; mu: number; sigma: number; ordinal: number }[] }) {
  const t = adminCharts[locale];
  const low = Math.min(...rows.map((r) => r.mu - r.sigma));
  const high = Math.max(...rows.map((r) => r.mu + r.sigma));
  const s = step(Math.max(1, high - low));
  const from = Math.floor(low / s) * s;
  const to = Math.ceil(high / s) * s;
  const at = (v: number) => ((v - from) / (to - from || 1)) * 100;
  const ticks = Array.from({ length: Math.round((to - from) / s) + 1 }, (_, i) => ({ at: at(from + i * s), label: String(Math.round((from + i * s) * 100) / 100) }));
  return (
    <Figure title={t.rating} note={t.ratingNote}>
      <ul className="viz-rows">
        {rows.map((r) => (
          <li key={r.key} {...mark(`${r.label}: μ ${r.mu.toFixed(1)} ± ${r.sigma.toFixed(1)}, μ − 3σ ${r.ordinal.toFixed(1)}`)}>
            <span className="viz-label">{r.label}</span>
            <span className="viz-track">
              <Grid ticks={ticks} />
              <span className="viz-range" style={{ left: `${at(r.mu - r.sigma)}%`, width: `${at(r.mu + r.sigma) - at(r.mu - r.sigma)}%` }} />
              <span className="viz-dot" style={pos(at(r.mu))} />
            </span>
            <span className="viz-value">{r.mu.toFixed(1)}</span>
          </li>
        ))}
      </ul>
      <Axis ticks={ticks} />
    </Figure>
  );
}

/** Trung vị và p90 trên thang log, kèm vạch ngưỡng thời gian nghĩ của web. */
export function MoveTimeChart({ locale, rows }: { locale: Locale; rows: { key: string; label: string; median: number; p90: number }[] }) {
  const t = adminCharts[locale];
  const seconds = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toLocaleString(INTL_TAG[locale])} s` : `${ms.toLocaleString(INTL_TAG[locale])} ms`);
  const top = Math.max(2 * THINK_BUDGET_MS, ...rows.map((r) => r.p90));
  const lo = Math.log10(0.05);
  const hi = Math.ceil(Math.log10(top));
  const at = (ms: number) => ((Math.log10(Math.max(0.05, ms)) - lo) / (hi - lo)) * 100;
  const ticks = Array.from({ length: hi + 2 }, (_, i) => ({ at: at(10 ** (i - 1)), label: seconds(10 ** (i - 1)) }));
  // Lưới ở mọi bậc 10, chỉ ghi chữ cách một bậc (1 ms, 100 ms, 10 s) để không chồng nhau.
  const labelled = ticks.filter((_, i) => i % 2 === 1);
  const threshold = fmt(t.threshold, { n: seconds(THINK_BUDGET_MS) });
  return (
    <Figure title={t.time} legend={<Legend items={[['median', t.median], ['p90', t.p90], ['threshold', threshold]]} />}>
      <ul className="viz-rows">
        {rows.map((r) => (
          <li key={r.key} {...mark(`${r.label}: ${t.median} ${formatMs(r.median, locale)}, ${t.p90} ${formatMs(r.p90, locale)}`)}>
            <span className="viz-label">{r.label}</span>
            <span className="viz-track">
              <Grid ticks={ticks} />
              <span className="viz-threshold" style={pos(at(THINK_BUDGET_MS))} />
              <span className="viz-range" style={{ left: `${at(r.median)}%`, width: `${at(r.p90) - at(r.median)}%` }} />
              <span className="viz-dot viz-dot-open" style={pos(at(r.p90))} />
              <span className="viz-dot" style={pos(at(r.median))} />
            </span>
            <span className="viz-value">{formatMs(r.median, locale)}</span>
          </li>
        ))}
      </ul>
      <Axis ticks={labelled} />
    </Figure>
  );
}

/** Đường một chuỗi theo thứ tự thời gian (cũ bên trái), cách đều theo lần tải. */
export function LineChart({ title, points }: { title: string; points: { key: string; label: string; value: number }[] }) {
  const values = points.map((p) => p.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const s = step(Math.max(1, high - low));
  const from = Math.floor(low / s) * s;
  const to = Math.max(from + s, Math.ceil(high / s) * s);
  const x = (i: number) => (i / (points.length - 1)) * 100;
  const y = (v: number) => ((v - from) / (to - from)) * 100;
  const last = points[points.length - 1]!;
  return (
    <Figure title={title}>
      <div className="viz-line">
        <span className="viz-line-tick viz-line-top">{to}</span>
        <span className="viz-line-tick viz-line-bottom">{from}</span>
        <div className="viz-line-plot">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={points.map((p, i) => `${x(i)},${100 - y(p.value)}`).join(' ')} />
          </svg>
          {points.map((p, i) => (
            <span key={p.key} className="viz-point" style={{ left: `${x(i)}%`, bottom: `${y(p.value)}%` }} {...mark(`${p.label}: ${p.value.toFixed(1)}`)} />
          ))}
        </div>
        <span className="viz-value">{last.value.toFixed(1)}</span>
      </div>
      <div className="viz-ends viz-ends-line" aria-hidden="true">
        <span>{points[0]!.label}</span>
        <span>{last.label}</span>
      </div>
    </Figure>
  );
}

/** Phần đã dùng trên tổng; trạng thái (gần hết, đã hết) đi kèm ký hiệu, không chỉ bằng màu. */
export function Meter({ value, max, label, quota }: { value: number; max: number; label: string; quota?: boolean }) {
  const ratio = max > 0 ? Math.min(1, value / max) : value > 0 ? 1 : 0;
  const state = !quota ? '' : value >= max ? ' viz-meter-full' : ratio >= 0.8 ? ' viz-meter-near' : '';
  return (
    <span className={`viz-meter${state}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-valuetext={`${value}/${max}`}>
      <span style={{ width: `${ratio * 100}%` }} />
    </span>
  );
}
