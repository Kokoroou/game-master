import { useEffect, useState } from 'react';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminApi } from '../i18n/adminApi';
import { adminOverview } from '../i18n/adminOverview';
import { adminCharts } from '../i18n/adminCharts';
import { AdminApiError, adminFetch, type Overview } from '../lib/admin';
import { FEATURES } from '../lib/features';
import { BarList, Columns, Figure, TableView } from './AdminCharts';

/** Số liệu tổng quan; giới hạn của từng số được ghi ngay dưới phần đó. */
export default function OverviewPanel({ locale }: { locale: Locale }) {
  const t = adminOverview[locale];
  const common = account[locale];
  const api = adminApi[locale];
  const nf = new Intl.NumberFormat(INTL_TAG[locale]);
  const num = (n: number) => nf.format(n);
  const c = adminCharts[locale];
  const [period, setPeriod] = useState<'today' | 'week' | 'month'>('week');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminFetch<Overview>('/api/admin/overview', { locale })
      .then(setData)
      .catch((e: unknown) => setError(e instanceof AdminApiError ? e.message : common.adminGenericError));
  }, [locale]);

  const played = (data?.games ?? [])
    .map((g) => ({ key: g.gameId, label: common.games[g.gameId] ?? g.gameId, value: g.saved[period] }))
    .filter((g) => g.value > 0)
    .sort((a, b) => b.value - a.value);
  const days = data ? [...data.api.days].reverse() : [];

  return (
    <>
      <h2 className="section-title">{t.heading}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{common.loading}</p>}
      {data && (
        <>
          <p className="muted">{t.intro}</p>

          <h3 className="section-title">{t.users}</h3>
          <dl className="viz-tiles">
            <div className="card">
              <dt>{c.totalUsers}</dt>
              <dd>{num(data.users.total)}</dd>
            </div>
            <div className="card">
              <dt>{fmt(c.newIn, { period: t.week })}</dt>
              <dd>
                {num(data.users.new.week)}
                <small>{fmt(c.also, { period: t.today, n: num(data.users.new.today) })}</small>
                <small>{fmt(c.also, { period: t.month, n: num(data.users.new.month) })}</small>
              </dd>
            </div>
            <div className="card">
              <dt>{fmt(c.activeIn, { period: t.week })}</dt>
              <dd>
                {num(data.users.active.week)}
                <small>{fmt(c.also, { period: t.today, n: num(data.users.active.today) })}</small>
              </dd>
            </div>
          </dl>
          <p className="muted">{t.activeNote}</p>

          <h3 className="section-title">{t.games}</h3>
          {data.games.length === 0 ? (
            <p>{t.noGames}</p>
          ) : (
            <>
              <div className="admin-segments" role="group" aria-label={c.period}>
                {(['today', 'week', 'month'] as const).map((p) => (
                  <button key={p} type="button" className="btn btn-sm" aria-pressed={period === p} onClick={() => setPeriod(p)}>
                    {t[p]}
                  </button>
                ))}
              </div>
              <Figure title={fmt(c.gamesBy, { period: t[period] })}>
                {played.length > 0 ? <BarList rows={played} format={num} /> : <p className="muted">{c.none}</p>}
              </Figure>
              <TableView locale={locale}>
              <div className="table-scroll" tabIndex={0} role="region" aria-label={t.games}>
                <table className="data-table admin-table">
                  <thead>
                    <tr>
                      <th scope="col">{t.colGame}</th>
                      <th scope="col">{fmt(t.saved, { period: t.today })}</th>
                      <th scope="col">{fmt(t.saved, { period: t.week })}</th>
                      <th scope="col">{fmt(t.saved, { period: t.month })}</th>
                      {FEATURES.online && (
                        <>
                          <th scope="col">{fmt(t.online, { period: t.week })}</th>
                          <th scope="col">{fmt(t.online, { period: t.month })}</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {data.games.map((g) => (
                      <tr key={g.gameId}>
                        <th scope="row">{common.games[g.gameId] ?? g.gameId}</th>
                        <td>{num(g.saved.today)}</td>
                        <td>{num(g.saved.week)}</td>
                        <td>{num(g.saved.month)}</td>
                        {FEATURES.online && (
                          <>
                            <td>{num(g.online.week)}</td>
                            <td>{num(g.online.month)}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </TableView>
            </>
          )}
          <p className="muted">{t.savedNote}</p>

          <h3 className="section-title">{t.api}</h3>
          <div className="viz-grid-panels">
            <Columns locale={locale} title={fmt(c.perDay, { metric: api.colCalls })} points={days.map((d) => ({ date: d.date, value: d.calls }))} />
            <Columns locale={locale} title={fmt(c.perDay, { metric: api.colCredits })} points={days.map((d) => ({ date: d.date, value: d.credits }))} />
          </div>
          <TableView locale={locale}>
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t.api}>
              <table className="data-table admin-table">
                <thead>
                  <tr>
                    <th scope="col">{api.colDate}</th>
                    <th scope="col">{api.colCalls}</th>
                    <th scope="col">{api.colCredits}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.api.days.map((d) => (
                    <tr key={d.date}>
                      <th scope="row">{d.date}</th>
                      <td>{num(d.calls)}</td>
                      <td>{num(d.credits)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TableView>
          <p>{fmt(t.sessions, { n: num(data.api.openSessions) })}</p>
          <p>{fmt(t.quota, { used: num(data.quota.used), near: num(data.quota.near), exhausted: num(data.quota.exhausted) })}</p>
          <p className="muted">{t.missing}</p>
        </>
      )}
    </>
  );
}
