/**
 * Biểu đồ năng lực bot của mục Bot trên /admin. Mọi hình chỉ vẽ từ bản `gm ratings` đã tải lên; hình nào thiếu số thì
 * không vẽ. Số chính xác nằm cạnh hình hoặc ở bảng gập bên dưới.
 */
import type { ReactNode } from 'react';
import { formatMs, THINK_BUDGET_MS } from '../engine/bots';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminCharts } from '../i18n/adminCharts';
import { abilities, firstSeatShares, played, scoreOf, timeShare, type BotRow, type ScaleTable, type SeatRecord, type Wdl } from '../lib/botRatings';
import { axisRange, Figure, mark, TableView } from './AdminCharts';
import BotMark, { shortCount, type MarkedBot } from './BotMark';
import Donut, { Legend, type Segment, type VizColor } from './ui/Donut';

const percent = (n: number) => `${Math.round(n * 100)}%`;
const byVersion = (a: BotRow, b: BotRow) => a.version.localeCompare(b.version, 'en', { numeric: true });
const Panel = ({ children, wide }: { children: ReactNode; wide?: boolean }) => <div className={wide ? 'card card-pad bot-panel bot-panel-wide' : 'card card-pad bot-panel'}>{children}</div>;

function WdlLegend({ locale }: { locale: Locale }) {
  const t = adminCharts[locale];
  return <Legend items={[{ color: 'win', label: t.win }, { color: 'draw', label: t.draw }, { color: 'loss', label: t.loss }]} />;
}

/** Vòng thắng / hoà / thua, số ở giữa là tỉ lệ thắng, dưới là số ván. */
function WdlDonut({ locale, record, label, size = 80 }: { locale: Locale; record: Wdl; label: string; size?: number }) {
  const t = adminCharts[locale];
  const n = played(record);
  if (n === 0) return <span className="bot-donut">—</span>;
  const parts = ([['win', record.wins], ['draw', record.draws], ['loss', record.losses]] as const).map(
    ([kind, value]): Segment => ({ color: kind, value, label: `${t[kind]}: ${value} (${percent(value / n)})` }),
  );
  return (
    <span className="bot-donut">
      <Donut segments={parts} size={size} label={`${label}: ${t.win} ${record.wins}, ${t.draw} ${record.draws}, ${t.loss} ${record.losses}`}>
        {percent(record.wins / n)}
      </Donut>
      <span className="bot-num">{`${record.wins} / ${record.draws} / ${record.losses}`}</span>
    </span>
  );
}

const SEATS = ['first', 'second'] as const;
const SeatName = ({ locale, seat }: { locale: Locale; seat: 'first' | 'second' }) => (
  <span className="bot-seat"><span className="bot-seat-no" aria-hidden="true">{seat === 'first' ? 1 : 2}</span>{adminCharts[locale][seat]}</span>
);

/** Mỗi bot một hàng, hai vòng: đi trước và đi sau. */
export function SeatChart({ locale, rows }: { locale: Locale; rows: { bot: MarkedBot; seats: SeatRecord }[] }) {
  const t = adminCharts[locale];
  return (
    <Figure title={t.seats} note={t.seatsNote} legend={<WdlLegend locale={locale} />}>
      <div className="bot-seats">
        <span />
        {SEATS.map((s) => <SeatName key={s} locale={locale} seat={s} />)}
        {rows.map(({ bot, seats }) => (
          <div key={bot.version} className="bot-seats-row">
            <BotMark bot={bot} />
            {SEATS.map((s) => <WdlDonut key={s} locale={locale} record={seats[s]} label={`${bot.name}, ${t[s]}`} />)}
          </div>
        ))}
      </div>
    </Figure>
  );
}

/** Mỗi đối thủ một vòng. */
export function OpponentDonuts({ locale, title, rows }: { locale: Locale; title: string; rows: (Wdl & { key: string; label: string; bot: MarkedBot | undefined })[] }) {
  return (
    <Figure title={title} legend={<WdlLegend locale={locale} />}>
      <ul className="bot-opponents">
        {rows.map((r) => (
          <li key={r.key}>
            <WdlDonut locale={locale} record={r} label={r.label} size={96} />
            {r.bot ? <BotMark bot={r.bot} label={null} /> : <code>{r.label}</code>}
          </li>
        ))}
      </ul>
    </Figure>
  );
}

const CX = 160;
const CY = 122;
const R = 88;

/** Mạng nhện: mỗi bot một hình, nét khác nhau để không chỉ dựa vào màu. */
function AbilityRadar({ locale, table }: { locale: Locale; table: ScaleTable }) {
  const t = adminCharts[locale];
  const data = abilities(table.rows);
  if (!data) return null;
  const { axes, bots } = data;
  const at = (i: number, v: number) => {
    const a = (i / axes.length) * 2 * Math.PI - Math.PI / 2;
    return [CX + Math.cos(a) * R * v, CY + Math.sin(a) * R * v] as const;
  };
  const ring = (v: (i: number) => number) => axes.map((_, i) => at(i, v(i)).map((n) => n.toFixed(1)).join(',')).join(' ');
  const say = (b: (typeof bots)[number]) => `${b.row.name}: ${axes.map((a) => `${t.abilities[a]} ${b.values[a]!.toFixed(2)}`).join(', ')}`;
  return (
    <Panel>
      <Figure title={t.ability} note={t.abilityNote}>
        <svg className="bot-radar" viewBox="0 0 320 244" role="img" aria-label={bots.map(say).join('. ')}>
          {[0.25, 0.5, 0.75, 1].map((v) => <polygon key={v} className="bot-radar-ring" points={ring(() => v)} />)}
          {axes.map((a, i) => {
            const [x, y] = at(i, 1);
            const [tx, ty] = at(i, 1.13);
            const side = Math.abs(tx - CX) < 2 ? 'middle' : tx > CX ? 'start' : 'end';
            // Trục nằm ngang: chữ đặt phía trên đỉnh để không tràn khỏi khung.
            return (
              <g key={a}>
                <line className="bot-radar-ring" x1={CX} y1={CY} x2={x} y2={y} />
                <text x={side === 'middle' ? tx : side === 'start' ? tx - 8 : tx + 8} y={ty + (ty > CY + 20 ? 10 : ty > CY - R ? -2 : 0)} textAnchor={side}>{t.abilities[a]}</text>
              </g>
            );
          })}
          {bots.map((b) => (
            <g key={b.row.key} className={`viz-c-${b.row.slot} bot-line-${b.row.slot}`}>
              <polygon className="bot-radar-shape" points={ring((i) => b.values[axes[i]!]!)} />
              {axes.map((a, i) => {
                const [x, y] = at(i, b.values[a]!);
                return <circle key={a} cx={x} cy={y} r="3.5"><title>{`${b.row.name}, ${t.abilities[a]}: ${b.values[a]!.toFixed(2)}`}</title></circle>;
              })}
            </g>
          ))}
        </svg>
        <ul className="bot-legend">
          {bots.map((b) => (
            <li key={b.row.key}>
              <svg className={`viz-c-${b.row.slot} bot-line-${b.row.slot}`} width="24" height="8" aria-hidden="true"><line className="bot-radar-shape" x1="1" y1="4" x2="23" y2="4" /></svg>
              <BotMark bot={b.row} size={24} />
            </li>
          ))}
        </ul>
      </Figure>
      <TableView locale={locale}>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t.ability}>
          <table className="data-table admin-table admin-compact">
            <thead>
              <tr>
                <th scope="col">{account[locale].colBot}</th>
                {axes.map((a) => <th key={a} scope="col">{t.abilities[a]}</th>)}
              </tr>
            </thead>
            <tbody>
              {bots.map((b) => (
                <tr key={b.row.key}>
                  <th scope="row"><BotMark bot={b.row} size={24} /></th>
                  {axes.map((a) => <td key={a}>{b.values[a]!.toFixed(2)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TableView>
    </Panel>
  );
}

/** μ theo số vòng tìm kiếm (thang log), vạch dọc là ± σ; bot ngẫu nhiên không có số vòng nên là đường nền. */
function SkillByIterations({ locale, table }: { locale: Locale; table: ScaleTable }) {
  const t = adminCharts[locale];
  const rows = table.rows.flatMap((r) => (r.openskill ? [{ ...r, openskill: r.openskill }] : []));
  const searching = rows.filter((r) => r.algorithm === 'mcts' || r.algorithm === 'guided').sort((a, b) => a.iterations - b.iterations);
  if (searching.length === 0) return null;
  const base = rows.find((r) => r.algorithm === 'random');
  const { from, to, ticks } = axisRange(Math.min(...rows.map((r) => r.openskill.mu - r.openskill.sigma)), Math.max(...rows.map((r) => r.openskill.mu + r.openskill.sigma)));
  const y = (v: number) => ((v - from) / (to - from)) * 100;
  const low = Math.log(searching[0]!.iterations);
  const span = Math.log(searching[searching.length - 1]!.iterations) - low;
  // Chừa lề hai bên để điểm đầu và cuối không dính trục.
  const x = (n: number) => (span === 0 ? 50 : 6 + ((Math.log(n) - low) / span) * 88);
  const lines = (['guided', 'mcts'] as const).map((a) => ({ a, points: searching.filter((r) => r.algorithm === a) })).filter((l) => l.points.length > 0);
  return (
    <Panel>
      <Figure title={t.byIterations} note={t.byIterationsNote}>
        <div className="bot-plot">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {ticks.map((v) => <line key={v} className="bot-plot-grid" x1="0" x2="100" y1={100 - y(v)} y2={100 - y(v)} />)}
            {base && <line className="bot-plot-base" x1="0" x2="100" y1={100 - y(base.openskill.mu)} y2={100 - y(base.openskill.mu)} />}
            {lines.map((l) => <polyline key={l.a} className={`bot-plot-${l.a}`} points={l.points.map((r) => `${x(r.iterations)},${100 - y(r.openskill.mu)}`).join(' ')} />)}
          </svg>
          {ticks.map((v) => <span key={v} className="bot-plot-y" style={{ bottom: `${y(v)}%` }} aria-hidden="true">{v}</span>)}
          {[...new Set(searching.map((r) => r.iterations))].map((n) => <span key={n} className="bot-plot-x" style={{ left: `${x(n)}%` }} aria-hidden="true">{shortCount(n)}</span>)}
          {base && <span className="bot-plot-name" style={{ bottom: `${y(base.openskill.mu)}%` }}>{`${account[locale].algorithms.random} ${base.openskill.mu.toFixed(1)}`}</span>}
          {searching.map((r) => {
            const { mu, sigma, ordinal } = r.openskill;
            return (
              <span
                key={r.key}
                className={`viz-point bot-point ${r.slot ? `viz-c-${r.slot}` : ''}`}
                style={{ left: `${x(r.iterations)}%`, bottom: `${y(mu)}%` }}
                {...mark(`${r.name}: μ ${mu.toFixed(1)} ± ${sigma.toFixed(1)}, μ − 3σ ${ordinal.toFixed(1)}`)}
              />
            );
          })}
          {searching.map((r) => (
            <span key={r.key} className="bot-whisker" style={{ left: `${x(r.iterations)}%`, bottom: `${y(r.openskill.mu - r.openskill.sigma)}%`, height: `${y(r.openskill.mu + r.openskill.sigma) - y(r.openskill.mu - r.openskill.sigma)}%` }} aria-hidden="true" />
          ))}
        </div>
        <ul className="legend">
          {lines.map((l) => (
            <li key={l.a}>
              <svg width="24" height="8" aria-hidden="true"><line className={`bot-plot-${l.a}`} x1="1" y1="4" x2="23" y2="4" /></svg>
              {account[locale].algorithms[l.a]}
            </li>
          ))}
        </ul>
      </Figure>
    </Panel>
  );
}

/** Đồng hồ nửa vòng: trung vị thời gian mỗi nước trên thang log. */
function TimeGauges({ locale, table }: { locale: Locale; table: ScaleTable }) {
  const t = adminCharts[locale];
  const rows = table.rows.flatMap((r) => (r.measured ? [{ row: r, ...r.measured }] : [])).sort((a, b) => byVersion(a.row, b.row));
  if (rows.length === 0) return null;
  const budget = `${(THINK_BUDGET_MS / 1000).toLocaleString(INTL_TAG[locale])} s`;
  return (
    <Panel wide>
      <Figure title={t.moveTime} note={fmt(t.moveTimeNote, { n: budget })}>
        <ul className="bot-gauges">
          {rows.map(({ row, median, p90 }) => (
            <li key={row.key}>
              <Donut
                half
                size={104}
                max={1}
                segments={[{ value: timeShare(median), color: (row.slot ?? 'draw') as VizColor }]}
                label={`${row.name}: ${t.median} ${formatMs(median, locale)}, ${t.p90} ${formatMs(p90, locale)}`}
              >
                {formatMs(median, locale)}
              </Donut>
              <span className="bot-num">{`${t.p90} ${formatMs(p90, locale)}`}</span>
              <BotMark bot={row} size={24} />
            </li>
          ))}
        </ul>
      </Figure>
    </Panel>
  );
}

/** Biểu đồ quạt: ghế đi trước thắng, hoà, ghế đi sau thắng, giữa các bot biết tìm kiếm. */
function FirstSeatFan({ locale, table }: { locale: Locale; table: ScaleTable }) {
  const t = adminCharts[locale];
  if (!table.balance) return null;
  const s = firstSeatShares(table.balance);
  const parts = [['win', t.firstWins, s.win], ['draw', t.draw, s.draw], ['loss', t.secondWins, s.loss]] as const;
  return (
    <Panel>
      <Figure title={t.advantage} legend={<Legend items={parts.map(([color, name, v]) => ({ color, label: `${name} ${percent(v)}` }))} />}>
        <div className="bot-fan">
          <Donut half size={200} thickness={44} segments={parts.map(([color, name, value]) => ({ color, value, label: `${name}: ${percent(value)}` }))} label={parts.map(([, name, v]) => `${name} ${percent(v)}`).join(', ')} />
        </div>
        <p className="viz-note">{balanceText(locale, table)}</p>
      </Figure>
    </Panel>
  );
}

export function balanceText(locale: Locale, table: ScaleTable): string {
  const t = account[locale];
  const b = table.balance!;
  return fmt(t.balanceLine, {
    score: (b.first_score * 100).toFixed(1),
    draws: (b.draw_rate * 100).toFixed(1),
    n: b.games,
    kind: b.advantage ? t.advantages[b.advantage] : t.advantageUnknown,
  });
}

/** Bảng nhiệt: hàng ghi bao nhiêu % điểm trước cột. Một màu, đậm dần; số luôn hiện trong ô. */
function DuelHeatmap({ locale, table }: { locale: Locale; table: ScaleTable }) {
  const t = adminCharts[locale];
  const rows = table.rows.filter((r) => table.duels.has(r.key)).sort(byVersion);
  if (rows.length < 2) return null;
  return (
    <Panel wide>
      <Figure title={t.duels} note={t.duelsNote}>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t.duels}>
          <table className="bot-heat">
            <thead>
              <tr>
                <td />
                {rows.map((r) => <th key={r.key} scope="col"><BotMark bot={r} size={24} compact /></th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row"><BotMark bot={r} size={24} /></th>
                  {rows.map((c) => {
                    const d = table.duels.get(r.key)?.get(c.key);
                    const score = d ? scoreOf(d) : null;
                    if (!d || score === null) return <td key={c.key} className="bot-heat-none">–</td>;
                    return (
                      <td key={c.key} className={`bot-heat-${Math.min(4, Math.floor(score * 5))}`} title={`${r.name} – ${c.name}: ${t.win} ${d.wins}, ${t.draw} ${d.draws}, ${t.loss} ${d.losses}`}>
                        {percent(score)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Figure>
    </Panel>
  );
}

/** Mọi biểu đồ của một thang điểm. */
export default function BotDashboard({ locale, table }: { locale: Locale; table: ScaleTable }) {
  const seats = table.rows.flatMap((r) => (r.seats ? [{ bot: r, seats: r.seats }] : [])).sort((a, b) => byVersion(a.bot, b.bot));
  return (
    <div className="bot-panels">
      <AbilityRadar locale={locale} table={table} />
      {seats.length > 0 && <Panel><SeatChart locale={locale} rows={seats} /></Panel>}
      <SkillByIterations locale={locale} table={table} />
      <FirstSeatFan locale={locale} table={table} />
      <TimeGauges locale={locale} table={table} />
      <DuelHeatmap locale={locale} table={table} />
    </div>
  );
}
