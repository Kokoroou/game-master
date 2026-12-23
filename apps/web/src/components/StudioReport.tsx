import { fmt, INTL_TAG, type Locale } from '../i18n';
import { studio } from '../i18n/studio';
import { firstSeatScore, type Play, type Rate, type Report } from '../lib/studio';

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

export default function StudioReport({ report, locale }: { report: Report; locale: Locale }) {
  const t = studio[locale];
  const format = new Intl.NumberFormat(INTL_TAG[locale], { style: 'percent', maximumFractionDigits: 1 });
  const pct = (x: number) => format.format(x);
  const section = (head: string, play: Play) => (
    <section>
      <h4>{fmt(head, { bot: play.bot, games: play.games })}</h4>
      <ul className="rate-list">
        {play.seats.map((seat, i) => (
          <Bar key={i} label={fmt(t.seat, { n: i + 1 })} value={seat} pct={pct} />
        ))}
        <Bar label={t.draw} value={play.draws} pct={pct} neutral />
      </ul>
      {play.seats.length === 2 && <p>{fmt(t.firstSeat, { score: pct(firstSeatScore(play)) })}</p>}
      <p className="hint">{fmt(t.length, { median: play.length.median, p95: play.length.p95 })}</p>
      {play.truncated.rate > 0.05 && <p className="error">{fmt(t.truncated, { rate: pct(play.truncated.rate) })}</p>}
    </section>
  );
  return (
    <div className="studio-report">
      {report.strong ? section(t.strongHead, report.strong) : <p className="hint">{t.noStrong}</p>}
      {section(t.randomHead, report.random)}
      <section>
        <h4>{t.skillHead}</h4>
        <ul className="rate-list">
          <Bar label={fmt(t.skillBar, { bot: report.skill.bot })} value={report.skill.wins} pct={pct} mark={report.skill.fairShare} />
        </ul>
        <p className="hint">{fmt(t.skillNote, { games: report.skill.games, fair: pct(report.skill.fairShare) })}</p>
      </section>
      <p className="hint">{t.ciNote}</p>
    </div>
  );
}
