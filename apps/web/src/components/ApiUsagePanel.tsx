import { useEffect, useState, type ReactNode } from 'react';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { apiKeys } from '../i18n/apiKeys';
import { gameName } from '../i18n/gameNames';
import { deleteApiSession, getApiUsage, keyErrorText, listApiSessions, type ApiSession, type ApiSessions, type ApiUsage } from '../lib/apiKeys';
import IconButton from './ui/IconButton';
import Meter from './ui/Meter';

type State = 'loading' | { error: string } | { usage: ApiUsage; open: ApiSessions };

type Day = ApiUsage['days'][number];

/** Cột theo ngày (cũ → mới). Chỉ để nhìn: số đầy đủ nằm trong bảng ẩn đi cùng. */
function DayBars({ title, days, field, locale }: { title: string; days: Day[]; field: 'calls' | 'credits'; locale: Locale }) {
  const max = Math.max(1, ...days.map((d) => d[field]));
  const compact = new Intl.NumberFormat(INTL_TAG[locale], { notation: 'compact' });
  const short = new Intl.DateTimeFormat(INTL_TAG[locale], { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  return (
    <div className="day-chart" aria-hidden="true">
      <h3>{title}</h3>
      <ul>
        {[...days].reverse().map((d) => (
          <li key={d.date} title={`${short.format(new Date(`${d.date}T00:00:00Z`))}: ${d[field]}`}>
            <span className="day-value">{compact.format(d[field])}</span>
            <span className="day-track"><span style={{ height: `${(d[field] / max) * 100}%` }} /></span>
            <span className="day-date">{short.format(new Date(`${d.date}T00:00:00Z`))}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Mức dùng và phiên ván của API tích hợp, trên trang khoá API. `children` (danh sách khoá) nằm giữa ô số liệu và
 * biểu đồ, và không bị gắn lại khi phần này đang tải hay lỗi.
 */
export default function ApiUsagePanel({ locale, onSignedOut, children }: { locale: Locale; onSignedOut: () => void; children: ReactNode }) {
  const t = apiKeys[locale];
  const [state, setState] = useState<State>('loading');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const number = new Intl.NumberFormat(INTL_TAG[locale]);
  const time = (ms: number) => new Date(ms).toLocaleString(INTL_TAG[locale], { dateStyle: 'short', timeStyle: 'short' });

  async function load() {
    setState('loading');
    const [usage, open] = await Promise.all([getApiUsage(), listApiSessions()]);
    if (usage.ok && open.ok) return setState({ usage: usage.data, open: open.data });
    const failed = !usage.ok ? usage : !open.ok ? open : null;
    if (failed?.status === 401) return onSignedOut();
    if (failed) setState({ error: keyErrorText(failed, locale) });
  }

  useEffect(() => {
    void load();
  }, []);

  const ready = typeof state === 'object' && 'usage' in state ? state : null;

  async function onDelete(s: ApiSession) {
    const id = s.id.slice(0, 6);
    if (!window.confirm(fmt(t.confirmDelete, { game: gameName(s.gameId, locale), id }))) return;
    setDeleting(s.id);
    setMsg(null);
    const r = await deleteApiSession(s.id);
    setDeleting(null);
    if (!r.ok && r.status === 401) return onSignedOut();
    if (!r.ok && r.status !== 404) return setMsg({ ok: false, text: keyErrorText(r, locale) });
    setState((now) =>
      typeof now === 'object' && 'open' in now
        ? { ...now, open: { ...now.open, sessions: now.open.sessions.filter((x) => x.id !== s.id) } }
        : now,
    );
    setMsg(r.ok ? { ok: true, text: fmt(t.deleted, { id }) } : { ok: false, text: keyErrorText(r, locale) });
  }

  let top: ReactNode;
  if (state === 'loading') top = <p className="muted" role="status">{t.usageLoading}</p>;
  else if ('error' in state) {
    top = (
      <section aria-labelledby="usage-title">
        <h2 id="usage-title" className="section-title">{t.usageHeading}</h2>
        <p className="error" role="alert">{state.error}</p>
        <button type="button" className="btn" onClick={() => void load()}>{t.retry}</button>
      </section>
    );
  } else {
    const { usage, open } = state;
    const today = usage.days[0]!;
    const stats = [
      [t.creditsLeft, Math.max(0, usage.limits.credits - today.credits), usage.limits.credits],
      [t.callsUsed, today.calls, usage.limits.calls],
      [t.openSessions, open.sessions.length, open.maxSessions],
    ] as const;
    top = (
      <section aria-labelledby="usage-title">
        <h2 id="usage-title" className="sr-only">{t.usageHeading}</h2>
        <dl className="usage-stats">
          {stats.map(([label, n, max]) => (
            <div key={label} className="card">
              <dt className="muted">{label}</dt>
              <dd>
                {fmt(t.ofMax, { n: number.format(n), max: number.format(max) })}
                <Meter value={n} max={max} label={label} valueText={fmt(t.ofMax, { n: number.format(n), max: number.format(max) })} />
              </dd>
            </div>
          ))}
        </dl>
        <p className="hint">{fmt(t.resets, { time: time(usage.resetsAt) })}</p>
      </section>
    );
  }

  return (
    <>
      {top}
      {children}
      {ready && (
        <>
          <section className="card card-pad" aria-labelledby="history-title">
            <h2 id="history-title">{fmt(t.historyCaption, { n: ready.usage.days.length })}</h2>
            <div className="day-charts">
              <DayBars title={t.calls} days={ready.usage.days} field="calls" locale={locale} />
              <DayBars title={t.credits} days={ready.usage.days} field="credits" locale={locale} />
            </div>
            <div className="sr-only">
              <table>
                <caption>{fmt(t.historyCaption, { n: ready.usage.days.length })}</caption>
                <thead>
                  <tr><th scope="col">{t.date}</th><th scope="col">{t.calls}</th><th scope="col">{t.credits}</th></tr>
                </thead>
                <tbody>
                  {ready.usage.days.map((d) => (
                    <tr key={d.date}>
                      <th scope="row">{new Date(`${d.date}T00:00:00Z`).toLocaleDateString(INTL_TAG[locale], { timeZone: 'UTC' })}</th>
                      <td>{number.format(d.calls)}</td>
                      <td>{number.format(d.credits)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card card-pad" aria-labelledby="session-list-title">
            <h2 id="session-list-title">{t.sessionsHeading}</h2>
            {ready.open.sessions.length === 0 ? (
              <p className="muted">{t.noSessions}</p>
            ) : (
              <ul className="key-list">
                {ready.open.sessions.map((s) => (
                  <li key={s.id}>
                    <div>
                      <span><strong>{gameName(s.gameId, locale)}</strong> <code translate="no">{s.id.slice(0, 6)}</code></span>
                      <span className="muted">
                        {fmt(t.sessionMeta, { ply: s.ply, created: time(s.createdAt), expires: time(s.expiresAt) })}
                        {s.terminal && ` · ${t.finished}`}
                      </span>
                    </div>
                    <IconButton
                      icon="trash"
                      size="sm"
                      variant="danger"
                      label={deleting === s.id ? t.deleting : fmt(t.deleteNamed, { game: gameName(s.gameId, locale), id: s.id.slice(0, 6) })}
                      disabled={deleting !== null}
                      onClick={() => void onDelete(s)}
                    />
                  </li>
                ))}
              </ul>
            )}
            <p className={msg?.ok === false ? 'error' : 'hint'} role="status" aria-live="polite">{msg?.text ?? ''}</p>
          </section>
        </>
      )}
    </>
  );
}
