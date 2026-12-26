import { fmt, INTL_TAG, type Locale } from '../i18n';
import { studio } from '../i18n/studio';
import { firstSeatScore, type Play, type Rate, type Report } from '../lib/studio';
import Donut, { Legend, type VizColor } from './ui/Donut';
import Icon from './ui/Icon';

/** Màu theo ghế; chỉ có ba màu chuỗi nên ván trên ba người chỉ vẽ cột, không vẽ donut. */
const SEAT_COLORS: readonly VizColor[] = ['1', '2', '3'];

/** Một cột ngang 0–100% kèm khoảng tin cậy; số được in bên cạnh nên không cần đọc theo màu. */
function Bar({ label, value, pct, neutral, mark }: { label: string; value: Rate; pct: (x: number) => string; neutral?: boolean; mark?: number }) {
  const at = (x: number) => `${Math.min(100, Math.max(0, x * 100))}%`;
  const [low, high] = value.ci95;
  const range = `${pct(low)} – ${pct(high)}`;
  return (
    <li className="rate-row" title={`${label}: ${pct(value.rate)} (95%: ${range})`}>
      <span>{label}</span>
      <span className="rate-track" aria-hidden="true">
        <span className={neutral ? 'rate-bar is-neutral' : 'rate-bar'} style={{ width: at(value.rate) }} />
        <span className="rate-ci" style={{ left: at(low), width: at(high - low) }} />
        {mark !== undefined && <span className="rate-mark" style={{ left: at(mark) }} />}
      </span>
      <span className="rate-value">
        {pct(value.rate)} <small className="muted">({range})</small>
      </span>
    </li>
  );
}

interface Part {
  label: string;
  value: number;
  color: VizColor;
}

/** Vòng tỉ lệ (cả vòng = 100% số ván) với số ở giữa và chú thích ghi đủ số. */
function Share({ parts, center, pct }: { parts: Part[]; center: number; pct: (x: number) => string }) {
  const named = parts.map((p) => ({ ...p, text: `${p.label} ${pct(p.value)}` }));
  return (
    <>
      <Donut size={140} max={1} label={named.map((p) => p.text).join(', ')} segments={named.map((p) => ({ value: p.value, color: p.color, label: p.text }))}>
        {pct(center)}
      </Donut>
      <Legend items={named.map((p) => ({ color: p.color, label: p.text }))} />
    </>
  );
}

export default function StudioReport({ report, locale }: { report: Report; locale: Locale }) {
  const t = studio[locale];
  const format = new Intl.NumberFormat(INTL_TAG[locale], { style: 'percent', maximumFractionDigits: 1 });
  const pct = (x: number) => format.format(x);
  const drawable = report.players <= SEAT_COLORS.length;

  const card = (head: string, play: Play) => (
    <section className="card card-pad report-card">
      <h3>{head}</h3>
      {drawable && play.seats.length <= SEAT_COLORS.length && (
        <Share
          pct={pct}
          center={play.seats[0]?.rate ?? 0}
          parts={[
            ...play.seats.map((s, i) => ({ label: fmt(t.seatShort, { n: i + 1 }), value: s.rate, color: SEAT_COLORS[i]! })),
            { label: t.draw, value: play.draws.rate, color: 'draw' as const },
          ]}
        />
      )}
      {play.seats.length === 2 && <p className="hint">{fmt(t.firstSeat, { score: pct(firstSeatScore(play)) })}</p>}
      {play.truncated.rate > 0.05 && <p className="error">{fmt(t.truncated, { rate: pct(play.truncated.rate) })}</p>}
    </section>
  );
  const bars = (head: string, play: Play) => (
    <section>
      <h3>{fmt(head, { bot: play.bot, games: play.games })}</h3>
      <ul className="rate-list">
        {play.seats.map((seat, i) => (
          <Bar key={i} label={fmt(t.seat, { n: i + 1 })} value={seat} pct={pct} />
        ))}
        <Bar label={t.draw} value={play.draws} pct={pct} neutral />
      </ul>
      <p className="hint">{fmt(t.length, { median: play.length.median, p95: play.length.p95 })}</p>
    </section>
  );
  const main = report.strong ?? report.random;

  return (
    <div className="studio-report">
      {!report.strong && <p className="hint">{t.noStrong}</p>}
      <div className="report-cards">
        {report.strong && card(t.strongShort, report.strong)}
        {card(t.randomShort, report.random)}
        <section className="card card-pad report-card">
          <h3>{t.skillHead}</h3>
          <Share
            pct={pct}
            center={report.skill.wins.rate}
            parts={[
              { label: fmt(t.skillBar, { bot: report.skill.bot }), value: report.skill.wins.rate, color: '1' },
              { label: t.draw, value: report.skill.draws.rate, color: 'draw' },
            ]}
          />
          <p className="hint">{fmt(t.skillNote, { games: report.skill.games, fair: pct(report.skill.fairShare) })}</p>
        </section>
        <section className="card card-pad report-card report-stat">
          <Icon name="clock" size={48} />
          <strong>{main.length.median}</strong>
          <p>{t.medianLabel}</p>
        </section>
      </div>
      <details className="card card-pad" open={!drawable}>
        <summary>{t.detail}</summary>
        {report.strong && bars(t.strongHead, report.strong)}
        {bars(t.randomHead, report.random)}
        <section>
          <h3>{t.skillHead}</h3>
          <ul className="rate-list">
            <Bar label={fmt(t.skillBar, { bot: report.skill.bot })} value={report.skill.wins} pct={pct} mark={report.skill.fairShare} />
          </ul>
        </section>
        <p className="hint">{t.ciNote}</p>
      </details>
    </div>
  );
}
