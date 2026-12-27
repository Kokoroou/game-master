import { useCallback, useEffect, useState } from 'react';
import { fmt, type Locale } from '../i18n';
import { adminCharts } from '../i18n/adminCharts';
import { scaleName } from '../i18n/gameNames';
import { REGISTRY } from '../lib/botRatings';
import type { BotsResponse, Lot, LotBoard } from '../lib/admin';
import type { Ratings } from '../lib/botRatings';
import { scaleJob } from '../lib/jobs';
import { PLANNED } from '../lib/plan';
import { botJobs } from '../i18n/botJobs';
import { GameName, useAdminL } from './adminCommon';
import BotJobs from './BotJobs';
import Donut from './ui/Donut';
import Icon, { type IconName } from './ui/Icon';
import IconButton from './ui/IconButton';
import StatusIcon, { type Tone } from './ui/StatusIcon';

const REFRESH_MS = 30_000;
/** Nhịp hỏi khi không máy nào đang giữ lô. */
const IDLE_REFRESH_MS = 5 * 60_000;
const STATES: Record<Lot['state'], [IconName, Tone]> = {
  claimed: ['lock', 'accent'],
  expired: ['clock', 'warn'],
  done: ['check', 'ok'],
  cancelled: ['close', 'neutral'],
};

/** Theo dõi việc đấu bot chia cho nhiều máy: tiến độ từng thang, lô đang giữ, huỷ khoá và đổi bản build. */
export default function LotsPanel({ locale }: { locale: Locale }) {
  const { t, api, num, time, errorText } = useAdminL(locale);
  const c = adminCharts[locale];
  const [data, setData] = useState<LotBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ratings, setRatings] = useState<Ratings>();
  const scale = (id: string) => REGISTRY.games.find((g) => g.id === id);
  const nameOf = (id: string) => scaleName(id, locale);
  // Các thang cùng mã, cùng seed gộp một dòng.
  const grouped = new Map<string, LotBoard['campaigns']>();
  for (const x of data?.campaigns ?? []) grouped.set(`${x.seed}/${x.build}`, [...(grouped.get(`${x.seed}/${x.build}`) ?? []), x]);
  const builds = [...grouped.values()].map((rows) => ({
    ...rows[0]!,
    games: rows.flatMap((x) => (x.scale ? [nameOf(x.scale)] : [])).join(', '),
  }));

  const load = useCallback(() => {
    api<LotBoard>('/api/admin/lots')
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, [locale]);
  useEffect(() => {
    api<BotsResponse>('/api/admin/bots')
      .then((d) => setRatings(d.ratings?.data))
      .catch(() => {});
  }, []);
  useEffect(load, [load]);
  const running = data?.open.some((l) => l.state === 'claimed') ?? false;
  useEffect(() => {
    // Thẻ bị ẩn thì không hỏi lại: mỗi lần hỏi tốn hạn mức đọc của D1.
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(), running ? REFRESH_MS : IDLE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load, running]);

  async function act(path: string, body: object, confirm: string) {
    if (!window.confirm(confirm)) return;
    setBusy(true);
    setNotice(null);
    try {
      const r = await api<{ cancelled: number }>(path, { method: 'POST', body });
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
              <td><GameName id={scale(l.scale)?.game ?? l.scale} name={nameOf(l.scale)} /></td>
              <td>
                <span className="admin-pair">
                  <Bot name={l.botA} /> – <Bot name={l.botB} />
                  <span>{fmt(t.lotRange, { from: num(l.from + 1), to: num(l.from + l.count) })}</span>
                </span>
              </td>
              <td>{l.worker}</td>
              <td><StatusIcon icon={STATES[l.state][0]} tone={STATES[l.state][1]} label={t.lotStates[l.state]} /></td>
              <td>{time(cancel ? l.expiresAt : (l.doneAt ?? l.renewedAt))}</td>
              {cancel && (
                <td>
                  <IconButton
                    size="sm"
                    variant="danger"
                    icon="unlock"
                    disabled={busy}
                    label={fmt(t.cancelLot, { id: l.id })}
                    onClick={() => act('/api/admin/lots/cancel', { id: l.id }, fmt(t.confirmCancelLot, { id: l.id }))}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const scales = [...PLANNED.keys()].map((id) => ({ id, name: nameOf(id) }));
  const jobs = scales.map((x) => scaleJob(x.id, data, ratings));
  const done = jobs.reduce((n, j) => n + j.done, 0);
  const total = jobs.reduce((n, j) => n + j.total, 0);
  const percent = total === 0 ? 0 : Math.floor((done / total) * 100);
  const all = fmt(c.allScales, { done: num(done), total: num(total), percent });
  return (
    <div className="admin-stack">
      {error && <p className="error" role="alert">{error}</p>}
      <p role="status" className="admin-notice">{notice}</p>
      {!data && !error && <p role="status">{t.loading}</p>}
      {data && (
        <>
          <section className="card card-pad">
            <div className="admin-card-head">
              <h2>{c.progress}</h2>
              <IconButton size="sm" icon="refresh" label={t.refresh} onClick={load} />
            </div>
            {data.campaigns.length === 0 ? <p className="muted">{t.noBuild}</p> : builds.map((x) => (
              <p key={`${x.seed}/${x.build}`} className="admin-named muted">
                <Icon name="layers" size={18} />
                <span>{fmt(x.games ? t.buildOfScales : t.buildOf, { build: x.build.slice(0, 12), games: x.games, seed: x.seed, time: time(x.createdAt) })}</span>
              </p>
            ))}
            <div className="admin-viz">
              <Donut size={112} max={total} label={all} segments={[{ value: done, color: 'accent', label: all }]}>{percent}%</Donut>
            </div>
            <div className="btn-row">
              <button type="button" className="btn btn-danger" disabled={busy || data.open.length === 0} onClick={() => act('/api/admin/lots/cancel', {}, t.confirmCancelAll)}>
                <Icon name="unlock" size={18} /> {t.unlockAll}
              </button>
              <button type="button" className="btn btn-danger" disabled={busy || data.campaigns.length === 0} onClick={() => act('/api/admin/lots/reset-build', {}, t.confirmResetBuild)}>
                <Icon name="layers" size={18} /> {t.resetBuild}
              </button>
            </div>
          </section>
          <section className="card card-pad">
            <h2>{botJobs[locale].allHeading}</h2>
            <BotJobs locale={locale} scales={scales} board={data} ratings={ratings} />
          </section>
          <section className="card card-pad">
            <h2>{t.openLots}</h2>
            {data.open.length === 0 ? <p>{t.noOpenLots}</p> : table(data.open, t.openLots, true)}
          </section>
          {data.recent.length > 0 && (
            <section className="card card-pad">
              <h2>{t.recentLots}</h2>
              {table(data.recent, t.recentLots, false)}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** Tên bot có dạng riêng để không lẫn với tên game hay số ván. */
const Bot = ({ name }: { name: string }) => (
  <code className="badge tone-accent" translate="no"><Icon name="bot" size={14} /> {name}</code>
);
