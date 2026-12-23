import { useEffect, useState } from 'react';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminApi } from '../i18n/adminApi';
import { adminOverview } from '../i18n/adminOverview';
import { AdminApiError, adminFetch, type Overview } from '../lib/admin';
import { FEATURES } from '../lib/features';

/** Số liệu tổng quan; giới hạn của từng số được ghi ngay dưới bảng. */
export default function OverviewPanel({ locale }: { locale: Locale }) {
  const t = adminOverview[locale];
  const common = account[locale];
  const api = adminApi[locale];
  const nf = new Intl.NumberFormat(INTL_TAG[locale]);
  const num = (n: number) => nf.format(n);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminFetch<Overview>('/api/admin/overview', { locale })
      .then(setData)
      .catch((e: unknown) => setError(e instanceof AdminApiError ? e.message : common.adminGenericError));
  }, [locale]);

  return (
    <>
      <h2 className="section-title">{t.heading}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{common.loading}</p>}
      {data && (
        <>
          <p className="muted">{t.intro}</p>

          <h3 className="section-title">{t.users}</h3>
          <p>{fmt(t.total, { n: num(data.users.total) })}</p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={t.users}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">{t.colMetric}</th>
                  <th scope="col">{t.today}</th>
                  <th scope="col">{t.week}</th>
                  <th scope="col">{t.month}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">{t.newUsers}</th>
                  <td>{num(data.users.new.today)}</td>
                  <td>{num(data.users.new.week)}</td>
                  <td>{num(data.users.new.month)}</td>
                </tr>
                <tr>
                  <th scope="row">{t.activeUsers}</th>
                  <td>{num(data.users.active.today)}</td>
                  <td>{num(data.users.active.week)}</td>
                  <td>—</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted">{t.activeNote}</p>

          <h3 className="section-title">{t.games}</h3>
          {data.games.length === 0 ? (
            <p>{t.noGames}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t.games}>
              <table className="admin-table">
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
          )}
          <p className="muted">{t.savedNote}</p>

          <h3 className="section-title">{t.api}</h3>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={t.api}>
            <table className="admin-table">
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
          <p>{fmt(t.sessions, { n: num(data.api.openSessions) })}</p>
          <p>{fmt(t.quota, { used: num(data.quota.used), near: num(data.quota.near), exhausted: num(data.quota.exhausted) })}</p>
          <p className="muted">{t.missing}</p>
        </>
      )}
    </>
  );
}
