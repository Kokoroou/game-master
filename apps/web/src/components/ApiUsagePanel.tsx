import { useEffect, useState } from 'react';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { apiKeys } from '../i18n/apiKeys';
import { deleteApiSession, getApiUsage, keyErrorText, listApiSessions, type ApiSession, type ApiSessions, type ApiUsage } from '../lib/apiKeys';
import Donut from './ui/Donut';
import IconButton from './ui/IconButton';

type State = 'loading' | { error: string } | { usage: ApiUsage; open: ApiSessions };

/** Mức dùng và phiên ván của API tích hợp, trên trang khoá API. */
export default function ApiUsagePanel({ locale, onSignedOut }: { locale: Locale; onSignedOut: () => void }) {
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

  if (state === 'loading') return <p className="muted" role="status">{t.usageLoading}</p>;
  if ('error' in state) {
    return (
      <section aria-labelledby="usage-title">
        <h2 id="usage-title" className="section-title">{t.usageHeading}</h2>
        <p className="error" role="alert">{state.error}</p>
        <button type="button" className="btn" onClick={() => void load()}>{t.retry}</button>
      </section>
    );
  }

  const { usage, open } = state;
  const today = usage.days[0]!;
  const stats = [
    [t.creditsLeft, Math.max(0, usage.limits.credits - today.credits), usage.limits.credits],
    [t.callsUsed, today.calls, usage.limits.calls],
    [t.openSessions, open.sessions.length, open.maxSessions],
  ] as const;

  async function onDelete(s: ApiSession) {
    const id = s.id.slice(0, 6);
    if (!window.confirm(fmt(t.confirmDelete, { game: s.gameId, id }))) return;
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

  return (
    <>
      <section aria-labelledby="usage-title">
        <h2 id="usage-title" className="section-title">{t.usageHeading}</h2>
        <dl className="usage-stats">
          {stats.map(([label, n, max]) => (
            <div key={label} className="card">
              <dt className="muted">{label}</dt>
              <dd className="btn-row">
                <span aria-hidden="true"><Donut size={28} thickness={5} max={max} segments={[{ value: n, color: 'accent' }]} label={label} /></span>
                {fmt(t.ofMax, { n: number.format(n), max: number.format(max) })}
              </dd>
            </div>
          ))}
        </dl>
        <p className="hint">{fmt(t.resets, { time: time(usage.resetsAt) })}</p>
        <table className="data-table usage-table">
          <caption>{fmt(t.historyCaption, { n: usage.days.length })}</caption>
          <thead>
            <tr><th scope="col">{t.date}</th><th scope="col">{t.calls}</th><th scope="col">{t.credits}</th></tr>
          </thead>
          <tbody>
            {usage.days.map((d) => (
              <tr key={d.date}>
                <th scope="row">{new Date(`${d.date}T00:00:00Z`).toLocaleDateString(INTL_TAG[locale], { timeZone: 'UTC' })}</th>
                <td>{number.format(d.calls)}</td>
                <td>{number.format(d.credits)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="session-list-title">
        <h2 id="session-list-title" className="section-title">{t.sessionsHeading}</h2>
        {open.sessions.length === 0 ? (
          <p className="muted">{t.noSessions}</p>
        ) : (
          <ul className="key-list">
            {open.sessions.map((s) => (
              <li key={s.id}>
                <div>
                  <span translate="no"><strong>{s.gameId}</strong> <code>{s.id.slice(0, 6)}</code></span>
                  <span className="muted">
                    {fmt(t.sessionMeta, { ply: s.ply, created: time(s.createdAt), expires: time(s.expiresAt) })}
                    {s.terminal && ` · ${t.finished}`}
                  </span>
                </div>
                <IconButton
                  size="sm"
                  variant="danger"
                  icon="trash"
                  label={deleting === s.id ? t.deleting : fmt(t.deleteNamed, { game: s.gameId, id: s.id.slice(0, 6) })}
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
  );
}
