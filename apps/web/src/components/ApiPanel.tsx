import { useCallback, useEffect, useId, useState } from 'react';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminApi } from '../i18n/adminApi';
import { AdminApiError, adminFetch, formatTime, MAX_QUOTA, type ApiUsagePage, type UsageDay, type UserApiDetail } from '../lib/admin';
import { adminCharts } from '../i18n/adminCharts';
import { Columns, Meter, TableView } from './AdminCharts';
import AdminPager from './AdminPager';

const SORTS = ['calls-desc', 'calls-asc', 'credits-desc', 'credits-asc', 'sessions-desc', 'sessions-asc'] as const;
type Sort = (typeof SORTS)[number];

function useL(locale: Locale) {
  const nf = new Intl.NumberFormat(INTL_TAG[locale]);
  return {
    t: adminApi[locale],
    common: account[locale],
    num: (n: number) => nf.format(n),
    time: (ms: number | null) => formatTime(ms, locale),
    game: (id: string) => account[locale].games[id] ?? id,
    errorText: (e: unknown) => (e instanceof AdminApiError ? e.message : account[locale].adminGenericError),
  };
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
  const { t, common, num, time, errorText } = useL(locale);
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
    adminFetch<ApiUsagePage>(`/api/admin/api-usage?${params}`, { locale })
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [query, reload, locale]);

  if (selected) {
    return (
      <>
        <p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setSelected(null);
              setReload((n) => n + 1);
            }}
          >
            {common.backToList}
          </button>
        </p>
        <UserApi locale={locale} userId={selected} />
      </>
    );
  }

  const today = data?.system.days[0];
  return (
    <>
      <h2 className="section-title">{t.heading}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{common.loading}</p>}
      {data && (
        <>
          <p className="muted">{fmt(t.intro, { time: time(data.resetsAt), calls: num(data.defaults.calls), credits: num(data.defaults.credits) })}</p>
          <p>{fmt(t.today, { calls: num(today?.calls ?? 0), credits: num(today?.credits ?? 0), sessions: num(data.system.openSessions) })}</p>
          <h3 className="section-title">{t.systemDays}</h3>
          <Days locale={locale} days={data.system.days} label={t.systemDays} />
        </>
      )}
      <h3 className="section-title">{t.accounts}</h3>
      <form
        className="admin-filters"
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
        <button type="submit" className="btn">{common.search}</button>
      </form>
      {data && data.items.length === 0 && <p>{query.q ? common.noMatch : t.empty}</p>}
      {data && data.items.length > 0 && (
        <>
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
                        {u.custom && <span className="badge">{t.customLimit}</span>}
                      </span>
                      <span className="admin-note">{u.emails.join(', ')}</span>
                    </th>
                    <td className="viz-cell">
                      {num(u.calls)}
                      <Meter quota value={u.calls} max={u.limits.calls} label={`${t.colCallsUsed}: ${u.displayName}`} />
                    </td>
                    <td>{num(u.left.calls)}</td>
                    <td className="viz-cell">
                      {num(u.credits)}
                      <Meter quota value={u.credits} max={u.limits.credits} label={`${t.colCreditsUsed}: ${u.displayName}`} />
                    </td>
                    <td>{num(u.left.credits)}</td>
                    <td>{num(u.openSessions)}</td>
                    <td>{num(u.keys)}</td>
                    <td>
                      <button type="button" className="btn btn-sm" onClick={() => setSelected(u.id)} aria-label={fmt(t.viewNamed, { name: u.displayName })}>
                        {t.view}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AdminPager locale={locale} page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => setQuery((x) => ({ ...x, page }))} />
        </>
      )}
    </>
  );
}

const field = (n: number | null) => (n === null ? '' : String(n));

/** Khoá (chỉ thông tin mô tả), phiên ván, mức dùng và hạn mức riêng của một tài khoản. */
export function UserApi({ locale, userId }: { locale: Locale; userId: string }) {
  const { t, common, num, time, game, errorText } = useL(locale);
  const [data, setData] = useState<UserApiDetail | null>(null);
  const [quota, setQuota] = useState({ calls: '', credits: '' });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const callsId = useId();
  const creditsId = useId();
  const base = `/api/admin/users/${encodeURIComponent(userId)}`;

  const load = useCallback(() => {
    adminFetch<UserApiDetail>(`${base}/api`, { locale })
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
      await adminFetch(`${base}/${path}`, { method, body, locale });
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

  return (
    <>
      <h3 className="section-title">{fmt(t.userHeading, { name: user })}</h3>
      {error && <p className="error" role="alert">{error}</p>}
      <p role="status" className="admin-notice">{notice}</p>
      <p>
        {fmt(t.leftToday, {
          calls: num(today?.calls ?? 0),
          callsLimit: num(data.limits.calls),
          callsLeft: num(Math.max(0, data.limits.calls - (today?.calls ?? 0))),
          credits: num(today?.credits ?? 0),
          creditsLimit: num(data.limits.credits),
          creditsLeft: num(Math.max(0, data.limits.credits - (today?.credits ?? 0))),
        })}
      </p>
      <Meter quota value={today?.calls ?? 0} max={data.limits.calls} label={t.colCalls} />
      <Meter quota value={today?.credits ?? 0} max={data.limits.credits} label={t.colCredits} />
      <Days locale={locale} days={data.days} label={t.userDays} limits={data.limits} />

      <form
        className="admin-fieldset"
        aria-label={t.quotaHeading}
        onSubmit={(e) => {
          e.preventDefault();
          void change('api-quota', 'PUT', t.quotaSaved, { dailyCalls: limit(quota.calls), dailyCredits: limit(quota.credits) });
        }}
      >
        <h4 className="admin-scale">{t.quotaHeading}</h4>
        <p className="muted">{fmt(t.quotaHint, { max: num(MAX_QUOTA) })}</p>
        <div className="admin-filters">
          {input(callsId, t.quotaCalls, 'calls')}
          {input(creditsId, t.quotaCredits, 'credits')}
          <button type="submit" className="btn" disabled={busy}>{t.saveQuota}</button>
        </div>
      </form>

      <h4 className="admin-scale">{t.keys}</h4>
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
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      disabled={busy}
                      aria-label={fmt(t.revokeNamed, { name: k.name })}
                      onClick={() => {
                        if (window.confirm(fmt(t.confirmRevoke, { name: k.name, user }))) {
                          void change(`api-keys/${encodeURIComponent(k.id)}`, 'DELETE', fmt(t.revoked, { name: k.name }));
                        }
                      }}
                    >
                      {t.revoke}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h4 className="admin-scale">{t.sessions}</h4>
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
                  <td>{game(s.gameId)}</td>
                  <td>{s.terminal ? `${s.ply} (${t.finished})` : s.ply}</td>
                  <td>{time(s.createdAt)}</td>
                  <td>{time(s.expiresAt)}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      disabled={busy}
                      aria-label={fmt(t.removeNamed, { id: s.id })}
                      onClick={() => {
                        if (window.confirm(fmt(t.confirmRemove, { id: s.id, user }))) {
                          void change(`api-sessions/${encodeURIComponent(s.id)}`, 'DELETE', t.removed);
                        }
                      }}
                    >
                      {t.remove}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
