import { useCallback, useEffect, useId, useState } from 'react';
import { fmt, type Locale } from '../i18n';
import { adminApi } from '../i18n/adminApi';
import { MAX_QUOTA, type ApiUsagePage, type UsageDay, type UserApiDetail } from '../lib/admin';
import { adminCharts } from '../i18n/adminCharts';
import { GameName, quotaColor, Tile, useAdminL } from './adminCommon';
import { Columns, TableView } from './AdminCharts';
import AdminPager from './AdminPager';
import Donut from './ui/Donut';
import Icon from './ui/Icon';
import IconButton from './ui/IconButton';
import Meter from './ui/Meter';

const SORTS = ['calls-desc', 'calls-asc', 'credits-desc', 'credits-asc', 'sessions-desc', 'sessions-asc'] as const;
type Sort = (typeof SORTS)[number];

function useL(locale: Locale) {
  const { t: common, ...rest } = useAdminL(locale);
  return { ...rest, common, t: adminApi[locale] };
}

function Days({ locale, days, label, limits }: { locale: Locale; days: UsageDay[]; label: string; limits?: { calls: number; credits: number } }) {
  const { t, num } = useL(locale);
  const c = adminCharts[locale];
  const oldFirst = [...days].reverse();
  return (
    <>
      <div className="viz-grid-panels">
        {(['calls', 'credits'] as const).map((k) => (
          <Columns
            key={k}
            locale={locale}
            title={fmt(c.perDay, { metric: k === 'calls' ? t.colCalls : t.colCredits })}
            points={oldFirst.map((d) => ({ date: d.date, value: d[k] }))}
            limit={limits?.[k]}
          />
        ))}
      </div>
      <TableView locale={locale}>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
          <table className="data-table admin-table">
            <thead>
              <tr>
                <th scope="col">{t.colDate}</th>
                <th scope="col">{t.colCalls}</th>
                <th scope="col">{t.colCredits}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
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
    </>
  );
}

/** Mức dùng API toàn hệ thống và theo tài khoản; chọn một tài khoản để xem khoá, phiên và đặt hạn mức. */
export default function ApiPanel({ locale }: { locale: Locale }) {
  const { t, common, api, num, time, errorText } = useL(locale);
  const [query, setQuery] = useState({ q: '', sort: 'calls-desc' as Sort, page: 1 });
  const [q, setQ] = useState('');
  const [data, setData] = useState<ApiUsagePage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const qId = useId();
  const sortId = useId();

  useEffect(() => {
    let cancelled = false;
    setError(null);
    const [sort, order] = query.sort.split('-') as [string, string];
    const params = new URLSearchParams({ q: query.q, sort, order, page: String(query.page), pageSize: '20' });
    api<ApiUsagePage>(`/api/admin/api-usage?${params}`)
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [query, reload, locale]);

  if (selected) {
    return (
      <div className="admin-stack">
        <p className="btn-row">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setSelected(null);
              setReload((n) => n + 1);
            }}
          >
            <Icon name="arrowLeft" size={18} /> {t.accounts}
          </button>
        </p>
        <UserApi locale={locale} userId={selected} />
      </div>
    );
  }

  const today = data?.system.days[0];
  return (
    <div className="admin-stack">
      <h2 className="sr-only">{t.heading}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{common.loading}</p>}
      {data && (
        <>
          <dl className="viz-tiles admin-tiles">
            <Tile icon="send" label={t.callsToday} value={num(today?.calls ?? 0)} />
            <Tile icon="star" label={t.creditsToday} value={num(today?.credits ?? 0)} />
            <Tile icon="code" label={t.openSessions} value={num(data.system.openSessions)} />
          </dl>
          <section className="card card-pad">
            <h3>{t.systemDays}</h3>
            <Days locale={locale} days={data.system.days} label={t.systemDays} />
            <p className="hint">{fmt(t.intro, { time: time(data.resetsAt), calls: num(data.defaults.calls), credits: num(data.defaults.credits) })}</p>
          </section>
        </>
      )}
      <form
        className="admin-filters card card-pad"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery((x) => ({ ...x, q: q.trim(), page: 1 }));
        }}
      >
        <div className="field">
          <label htmlFor={qId}>{common.searchLabel}</label>
          <input id={qId} type="search" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={sortId}>{common.sortLabel}</label>
          <select id={sortId} value={query.sort} onChange={(e) => setQuery((x) => ({ ...x, sort: e.target.value as Sort, page: 1 }))}>
            {SORTS.map((s) => (
              <option key={s} value={s}>{t.sorts[s]}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-primary"><Icon name="search" /> {common.search}</button>
      </form>
      {data && (
        <section className="card card-pad">
          <h3>{t.accounts}</h3>
          {data.items.length === 0 ? <p>{query.q ? common.noMatch : t.empty}</p> : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label={t.accounts}>
            <table className="data-table admin-table">
              <thead>
                <tr>
                  <th scope="col">{t.colAccount}</th>
                  <th scope="col">{t.colCallsUsed}</th>
                  <th scope="col">{t.colCallsLeft}</th>
                  <th scope="col">{t.colCreditsUsed}</th>
                  <th scope="col">{t.colCreditsLeft}</th>
                  <th scope="col">{t.colSessions}</th>
                  <th scope="col">{t.colKeys}</th>
                  <th scope="col"><span className="sr-only">{common.colActions}</span></th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((u) => (
                  <tr key={u.id}>
                    <th scope="row">
                      <span className="admin-bot">
                        {u.displayName}
                        {u.isAdmin && <span className="badge">{t.adminAccount}</span>}
                        {u.custom && <span className="badge tone-accent">{t.customLimit}</span>}
                      </span>
                      <span className="admin-note">{u.emails.join(', ')}</span>
                    </th>
                    <td className="viz-cell">
                      {num(u.calls)}
                      <Meter value={u.calls} max={u.limits.calls} color={quotaColor(u.calls, u.limits.calls)} label={`${t.colCallsUsed}: ${u.displayName}`} />
                    </td>
                    <td>{num(u.left.calls)}</td>
                    <td className="viz-cell">
                      {num(u.credits)}
                      <Meter value={u.credits} max={u.limits.credits} color={quotaColor(u.credits, u.limits.credits)} label={`${t.colCreditsUsed}: ${u.displayName}`} />
                    </td>
                    <td>{num(u.left.credits)}</td>
                    <td>{num(u.openSessions)}</td>
                    <td>{num(u.keys)}</td>
                    <td>
                      <IconButton size="sm" icon="eye" label={fmt(t.viewNamed, { name: u.displayName })} onClick={() => setSelected(u.id)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          <AdminPager locale={locale} page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => setQuery((x) => ({ ...x, page }))} />
        </section>
      )}
    </div>
  );
}

const field = (n: number | null) => (n === null ? '' : String(n));

/** Khoá (chỉ thông tin mô tả), phiên ván, mức dùng và hạn mức riêng của một tài khoản. */
export function UserApi({ locale, userId }: { locale: Locale; userId: string }) {
  const { t, common, api, num, time, game, errorText } = useL(locale);
  const [data, setData] = useState<UserApiDetail | null>(null);
  const [quota, setQuota] = useState({ calls: '', credits: '' });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const callsId = useId();
  const creditsId = useId();
  const base = `/api/admin/users/${encodeURIComponent(userId)}`;

  const load = useCallback(() => {
    api<UserApiDetail>(`${base}/api`)
      .then((d) => {
        setData(d);
        setQuota({ calls: field(d.override.calls), credits: field(d.override.credits) });
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, [base, locale]);
  useEffect(load, [load]);

  async function change(path: string, method: string, done: string, body?: unknown) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`${base}/${path}`, { method, body });
      setNotice(done);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      // Cả khi lỗi: mục đã bị xoá ở nơi khác thì danh sách được làm mới.
      load();
    }
  }

  if (!data) return error ? <p className="error" role="alert">{error}</p> : <p role="status">{common.loading}</p>;

  const today = data.days[0];
  const user = data.user.displayName;
  const limit = (s: string) => (s.trim() === '' ? null : Number(s));
  const input = (id: string, label: string, key: 'calls' | 'credits') => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        min={0}
        max={MAX_QUOTA}
        step={1}
        value={quota[key]}
        placeholder={fmt(t.quotaDefault, { n: num(data.defaults[key]) })}
        onChange={(e) => setQuota((x) => ({ ...x, [key]: e.target.value }))}
      />
    </div>
  );

  const ring = (label: string, key: 'calls' | 'credits') => {
    const used = today?.[key] ?? 0;
    const limit = data.limits[key];
    return { label, used, limit, text: fmt(t.usedOf, { used: num(used), limit: num(limit), left: num(Math.max(0, limit - used)) }) };
  };
  const rings = [ring(t.callsToday, 'calls'), ring(t.creditsToday, 'credits')];

  return (
    <div className="admin-stack">
      <h3 className="admin-title">{fmt(t.userHeading, { name: user })}</h3>
      {error && <p className="error" role="alert">{error}</p>}
      <p role="status" className="admin-notice">{notice}</p>
      <section className="card card-pad" aria-label={t.userDays}>
        <div className="admin-rings">
          {rings.map((x) => (
            <div key={x.label} className="admin-ring">
              <Donut size={72} thickness={11} max={x.limit} segments={[{ value: Math.min(x.used, x.limit), color: quotaColor(x.used, x.limit) }]} label={`${x.label}: ${x.text}`}>
                {x.limit > 0 ? Math.round((Math.min(x.used, x.limit) / x.limit) * 100) : 100}%
              </Donut>
              <div>
                <strong>{x.label}</strong>
                <p>{x.text}</p>
              </div>
            </div>
          ))}
        </div>
        <Days locale={locale} days={data.days} label={t.userDays} limits={data.limits} />
      </section>

      <form
        className="card card-pad"
        aria-label={t.quotaHeading}
        onSubmit={(e) => {
          e.preventDefault();
          void change('api-quota', 'PUT', t.quotaSaved, { dailyCalls: limit(quota.calls), dailyCredits: limit(quota.credits) });
        }}
      >
        <h4 className="admin-title">{t.quotaHeading}</h4>
        <div className="admin-filters">
          {input(callsId, t.quotaCalls, 'calls')}
          {input(creditsId, t.quotaCredits, 'credits')}
          <button type="submit" className="btn btn-primary" disabled={busy}>{t.saveQuota}</button>
        </div>
        <p className="hint">{fmt(t.quotaHint, { max: num(MAX_QUOTA) })}</p>
      </form>

      <section className="card card-pad">
        <h4 className="admin-title">{t.keys}</h4>
      {data.keys.length === 0 ? (
        <p>{t.noKeys}</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t.keys}>
          <table className="data-table admin-table">
            <thead>
              <tr>
                <th scope="col">{t.colName}</th>
                <th scope="col">{t.colHint}</th>
                <th scope="col">{t.colCreated}</th>
                <th scope="col">{t.colLastUsed}</th>
                <th scope="col"><span className="sr-only">{common.colActions}</span></th>
              </tr>
            </thead>
            <tbody>
              {data.keys.map((k) => (
                <tr key={k.id}>
                  <th scope="row">{k.name}</th>
                  <td><code>…{k.hint}</code></td>
                  <td>{time(k.createdAt)}</td>
                  <td>{time(k.lastUsedAt)}</td>
                  <td>
                    <IconButton
                      size="sm"
                      variant="danger"
                      icon="trash"
                      disabled={busy}
                      label={fmt(t.revokeNamed, { name: k.name })}
                      onClick={() => {
                        if (window.confirm(fmt(t.confirmRevoke, { name: k.name, user }))) {
                          void change(`api-keys/${encodeURIComponent(k.id)}`, 'DELETE', fmt(t.revoked, { name: k.name }));
                        }
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      </section>

      <section className="card card-pad">
        <h4 className="admin-title">{t.sessions}</h4>
      {data.sessions.length === 0 ? (
        <p>{t.noSessions}</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t.sessions}>
          <table className="data-table admin-table">
            <thead>
              <tr>
                <th scope="col">{t.colSession}</th>
                <th scope="col">{t.colGame}</th>
                <th scope="col">{t.colPly}</th>
                <th scope="col">{t.colCreated}</th>
                <th scope="col">{t.colExpires}</th>
                <th scope="col"><span className="sr-only">{common.colActions}</span></th>
              </tr>
            </thead>
            <tbody>
              {data.sessions.map((s) => (
                <tr key={s.id}>
                  <th scope="row"><code>{s.id}</code></th>
                  <td><GameName id={s.gameId} name={game(s.gameId)} /></td>
                  <td>{s.terminal ? `${s.ply} (${t.finished})` : s.ply}</td>
                  <td>{time(s.createdAt)}</td>
                  <td>{time(s.expiresAt)}</td>
                  <td>
                    <IconButton
                      size="sm"
                      variant="danger"
                      icon="trash"
                      disabled={busy}
                      label={fmt(t.removeNamed, { id: s.id })}
                      onClick={() => {
                        if (window.confirm(fmt(t.confirmRemove, { id: s.id, user }))) {
                          void change(`api-sessions/${encodeURIComponent(s.id)}`, 'DELETE', t.removed);
                        }
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </section>
    </div>
  );
}
