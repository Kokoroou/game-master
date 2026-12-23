import { useCallback, useEffect, useState } from 'react';
import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminCharts } from '../i18n/adminCharts';
import { REGISTRY } from '../lib/botRatings';
import { Figure, Meter } from './AdminCharts';
import { AdminApiError, adminFetch, formatTime, type Lot, type LotBoard } from '../lib/admin';

const REFRESH_MS = 30_000;

function total(scales: LotBoard['scales']) {
  const done = scales.reduce((n, s) => n + s.done, 0);
  const all = scales.reduce((n, s) => n + s.total, 0);
  return { done, total: all, percent: all === 0 ? 0 : Math.floor((done / all) * 100) };
}

/** Theo dõi việc đấu bot chia cho nhiều máy: tiến độ từng thang, lô đang giữ, huỷ khoá và đổi bản build. */
export default function LotsPanel({ locale }: { locale: Locale }) {
  const t = account[locale];
  const c = adminCharts[locale];
  const [data, setData] = useState<LotBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errorText = (e: unknown) => (e instanceof AdminApiError ? e.message : t.adminGenericError);
  const time = (ms: number | null) => formatTime(ms, locale);
  const scaleName = (id: string) => REGISTRY.games.find((g) => g.id === id)?.name ?? id;

  const load = useCallback(() => {
    adminFetch<LotBoard>('/api/admin/lots', { locale })
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, [locale]);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  async function act(path: string, body: object, confirm: string) {
    if (!window.confirm(confirm)) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await adminFetch<{ cancelled: number }>(path, { method: 'POST', body, locale });
      setNotice(fmt(t.lotsCancelled, { n: r.cancelled }));
      load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const table = (lots: Lot[], label: string, cancel: boolean) => (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
      <table className="data-table admin-table">
        <thead>
          <tr>
            <th scope="col">{t.colLot}</th>
            <th scope="col">{t.colGame}</th>
            <th scope="col">{t.colPairGames}</th>
            <th scope="col">{t.colWorker}</th>
            <th scope="col">{t.colStatus}</th>
            <th scope="col">{cancel ? t.colExpires : t.colTime}</th>
            {cancel && <th scope="col"><span className="sr-only">{t.colActions}</span></th>}
          </tr>
        </thead>
        <tbody>
          {lots.map((l) => (
            <tr key={l.id}>
              <th scope="row">#{l.id}</th>
              <td>{scaleName(l.scale)}</td>
              <td>{fmt(t.lotGames, { a: l.botA, b: l.botB, from: l.from + 1, to: l.from + l.count })}</td>
              <td>{l.worker}</td>
              <td>{t.lotStates[l.state]}</td>
              <td>{time(cancel ? l.expiresAt : (l.doneAt ?? l.renewedAt))}</td>
              {cancel && (
                <td>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={busy}
                    aria-label={fmt(t.cancelLot, { id: l.id })}
                    onClick={() => act('/api/admin/lots/cancel', { id: l.id }, fmt(t.confirmCancelLot, { id: l.id }))}
                  >
                    {t.unlock}
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <h2 className="section-title">{t.tabLots}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      <p role="status" className="admin-notice">{notice}</p>
      {!data && !error && <p role="status">{t.loading}</p>}
      {data && (
        <>
          <p>
            <button type="button" className="btn btn-sm" onClick={load}>{t.refresh}</button>
          </p>
          {data.campaigns.length === 0 ? <p className="muted">{t.noBuild}</p> : data.campaigns.map((c) => (
            <p key={c.seed}>{fmt(t.lotBuild, { build: c.build.slice(0, 12), seed: c.seed, time: time(c.createdAt) })}</p>
          ))}
          {data.scales.length > 0 && (
            <Figure title={c.progress} note={fmt(c.allScales, total(data.scales))}>
              <ul className="admin-progress">
                {data.scales.map((s) => (
                  <li key={`${s.seed}-${s.scale}`}>
                    <span>{fmt(t.lotProgress, { name: scaleName(s.scale), done: s.done, total: s.total })}</span>
                    <Meter value={s.done} max={s.total} label={scaleName(s.scale)} />
                  </li>
                ))}
              </ul>
            </Figure>
          )}
          <h3 className="section-title">{t.openLots}</h3>
          {data.open.length === 0 ? <p>{t.noOpenLots}</p> : table(data.open, t.openLots, true)}
          {data.recent.length > 0 && (
            <>
              <h3 className="section-title">{t.recentLots}</h3>
              {table(data.recent, t.recentLots, false)}
            </>
          )}
          <div className="admin-filters">
            <button type="button" className="btn btn-danger" disabled={busy || data.open.length === 0} onClick={() => act('/api/admin/lots/cancel', {}, t.confirmCancelAll)}>
              {t.unlockAll}
            </button>
            <button type="button" className="btn btn-danger" disabled={busy || data.campaigns.length === 0} onClick={() => act('/api/admin/lots/reset-build', {}, t.confirmResetBuild)}>
              {t.resetBuild}
            </button>
          </div>
        </>
      )}
    </>
  );
}
