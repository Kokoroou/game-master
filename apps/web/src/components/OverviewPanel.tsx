import { useEffect, useState } from 'react';
import { fmt, type Locale } from '../i18n';
import { adminApi } from '../i18n/adminApi';
import { adminOverview } from '../i18n/adminOverview';
import { adminCharts } from '../i18n/adminCharts';
import type { Overview } from '../lib/admin';
import { FEATURES } from '../lib/features';
import { GameBars, GameName, Tile, useAdminL } from './adminCommon';
import { Columns, TableView } from './AdminCharts';
import Donut, { Legend } from './ui/Donut';

/** Số liệu tổng quan; giới hạn của từng số được ghi ngay dưới phần đó. */
export default function OverviewPanel({ locale }: { locale: Locale }) {
  const t = adminOverview[locale];
  const { t: common, api: call, num, game, errorText } = useAdminL(locale);
  const api = adminApi[locale];
  const c = adminCharts[locale];
  const [period, setPeriod] = useState<'today' | 'week' | 'month'>('week');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    call<Overview>('/api/admin/overview')
      .then(setData)
      .catch((e: unknown) => setError(errorText(e)));
  }, [locale]);

  const played = (data?.games ?? []).filter((g) => g.saved[period] > 0).sort((a, b) => b.saved[period] - a.saved[period]);
  const most = played[0]?.saved[period] ?? 0;
  const days = data ? [...data.api.days].reverse() : [];
  const { used, near, exhausted } = data?.quota ?? { used: 0, near: 0, exhausted: 0 };
  const quota = ([['ok', used - near - exhausted, 'ok'], ['near', near, 'warn'], ['exhausted', exhausted, 'danger']] as const).map(([k, value, color]) => ({
    value,
    color,
    label: `${t.quotaLevels[k]}: ${num(value)}`,
  }));

  return (
    <div className="admin-stack">
      <h2 className="sr-only">{t.heading}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{common.loading}</p>}
      {data && (
        <>
          <dl className="viz-tiles admin-tiles">
            <Tile icon="users" label={c.totalUsers} value={num(data.users.total)} />
            <Tile icon="plus" label={fmt(c.newIn, { period: t.week })} value={num(data.users.new.week)}>
              <small>{fmt(c.also, { period: t.today, n: num(data.users.new.today) })} · {fmt(c.also, { period: t.month, n: num(data.users.new.month) })}</small>
            </Tile>
            <Tile icon="user" label={fmt(c.activeIn, { period: t.week })} value={num(data.users.active.week)}>
              <small>{fmt(c.also, { period: t.today, n: num(data.users.active.today) })}</small>
            </Tile>
            <Tile icon="code" label={t.openSessions} value={num(data.api.openSessions)} />
          </dl>

          <div className="admin-columns">
            <section className="card card-pad" aria-labelledby="overview-games">
              <h3 id="overview-games">{fmt(c.gamesBy, { period: t[period] })}</h3>
              {data.games.length === 0 ? (
                <p>{t.noGames}</p>
              ) : (
                <>
                  <div className="chip-btns" role="group" aria-label={c.period}>
                    {(['today', 'week', 'month'] as const).map((p) => (
                      <button key={p} type="button" className="chip-btn" aria-pressed={period === p} onClick={() => setPeriod(p)}>
                        {t[p]}
                      </button>
                    ))}
                  </div>
                  {played.length > 0 ? (
                    <GameBars rows={played.map((g) => ({ key: g.gameId, gameId: g.gameId, label: game(g.gameId), value: g.saved[period], max: most, text: num(g.saved[period]) }))} />
                  ) : (
                    <p className="muted">{c.none}</p>
                  )}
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
                        <th scope="row"><GameName id={g.gameId} name={game(g.gameId)} /></th>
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
            </section>

            <section className="card card-pad" aria-labelledby="overview-quota">
              <h3 id="overview-quota">{t.quotaToday}</h3>
              {used === 0 ? (
                <p>{t.quotaNone}</p>
              ) : (
                <div className="admin-viz">
                  <Donut size={112} segments={quota} label={`${fmt(t.quotaUsed, { n: num(used) })}. ${quota.map((x) => x.label).join(', ')}`}>{num(used)}</Donut>
                  <div>
                    <p>{fmt(t.quotaUsed, { n: num(used) })}</p>
                    <Legend items={quota} />
                  </div>
                </div>
              )}
            </section>
          </div>

          <section className="card card-pad" aria-labelledby="overview-api">
            <h3 id="overview-api">{t.api}</h3>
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
          </section>

          <details className="admin-howto">
            <summary>{t.notes}</summary>
            <ul>
              <li>{t.intro}</li>
              <li>{t.activeNote}</li>
              <li>{t.savedNote}</li>
              <li>{t.missing}</li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
