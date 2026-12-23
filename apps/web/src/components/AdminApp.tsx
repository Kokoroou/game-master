import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react';
import { LEVELS } from '../engine/bots';
import { fmt, localePath, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { loginHref } from '../lib/auth';
import { FEATURES } from '../lib/features';
import {
  AdminApiError,
  adminFetch,
  dayRange,
  formatTime,
  type AdminUser,
  type AuditPage,
  type Page,
  type UserDetail,
} from '../lib/admin';
import { adminApi } from '../i18n/adminApi';
import { adminOverview } from '../i18n/adminOverview';
import { adminHistory } from '../i18n/adminHistory';
import AdminBots from './AdminBots';
import ConfirmDelete from './ConfirmDelete';
import AdminHistory from './AdminHistory';
import AdminPager from './AdminPager';
import AdminStudio from './AdminStudio';
import ApiPanel, { UserApi } from './ApiPanel';
import LotsPanel from './LotsPanel';
import OverviewPanel from './OverviewPanel';

type Gate = { status: 'loading' } | { status: 'ok'; email: string } | { status: 'denied'; reason: 'login' | 'forbidden' | 'error'; message: string };
type Tab = 'overview' | 'users' | 'bots' | 'lots' | 'studio' | 'api' | 'audit';
const GROUPS: { id: 'people' | 'bots' | 'system'; tabs: Tab[] }[] = [
  { id: 'people', tabs: ['users'] },
  { id: 'bots', tabs: ['bots', 'lots', 'studio'] },
  { id: 'system', tabs: ['overview', 'api', 'audit'] },
];
const TAB_IDS: Tab[] = GROUPS.flatMap((g) => g.tabs);

/** Tab và mục con nằm ở `#tab/...` để tải lại và nút Back giữ đúng chỗ; hash lạ (neo trong trang) thì bỏ qua. */
function useRoute(): string {
  const read = () => {
    const hash = window.location.hash.slice(1);
    if (!hash) return 'users';
    return (TAB_IDS as string[]).includes(hash.split('/')[0]!) ? hash : null;
  };
  const [route, setRoute] = useState(() => read() ?? 'users');
  useEffect(() => {
    const onHash = () => {
      const next = read();
      if (next) setRoute(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}

/** Ngôn ngữ, từ điển và hàm gọi API/định dạng đã gắn ngôn ngữ cho mọi panel. */
function useL() {
  const locale = useContext(LocaleCtx);
  return useMemo(() => {
    const t = account[locale];
    return {
      locale,
      t,
      api: <T,>(path: string, init: { method?: string; body?: unknown } = {}) => adminFetch<T>(path, { ...init, locale }),
      time: (ms: number | null | undefined) => formatTime(ms, locale),
      game: (id: string) => t.games[id] ?? id,
      action: (a: string) => t.actions[a] ?? adminApi[locale].actions[a] ?? (a === 'game.delete' ? adminHistory[locale].action : a),
      level: (l: string) => t.levels[l] ?? l,
      errorText: (e: unknown) => (e instanceof AdminApiError ? e.message : t.adminGenericError),
    };
  }, [locale]);
}
const LocaleCtx = createContext<Locale>('vi');

export default function AdminApp({ locale = 'vi' }: { locale?: Locale }) {
  return (
    <LocaleCtx.Provider value={locale}>
      <AdminInner />
    </LocaleCtx.Provider>
  );
}

function AdminInner() {
  const { locale, t, api, errorText } = useL();
  const labels: Record<Tab, string> = { overview: adminOverview[locale].tab, users: t.tabUsers, bots: t.tabBots, lots: t.tabLots, studio: 'Studio', api: adminApi[locale].tab, audit: t.tabAudit };
  const [gate, setGate] = useState<Gate>({ status: 'loading' });
  const route = useRoute();
  const tab = route.split('/')[0] as Tab;

  useEffect(() => {
    api<{ admin: { email: string } }>('/api/admin/me')
      .then((r) => setGate({ status: 'ok', email: r.admin.email }))
      .catch((e: unknown) => {
        if (e instanceof AdminApiError && e.status === 401) setGate({ status: 'denied', reason: 'login', message: t.needLogin });
        else if (e instanceof AdminApiError && e.status === 403) setGate({ status: 'denied', reason: 'forbidden', message: t.forbidden });
        else setGate({ status: 'denied', reason: 'error', message: errorText(e) });
      });
  }, []);

  /** Phím trên thanh mục: mũi tên, Home, End chuyển mục; Space mở như Enter (liên kết không tự làm việc này). */
  function onTabKey(e: React.KeyboardEvent<HTMLAnchorElement>) {
    if (e.key === ' ') {
      e.preventDefault();
      e.currentTarget.click();
      return;
    }
    const i = TAB_IDS.indexOf(tab);
    const n = TAB_IDS.length;
    const to = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const next = TAB_IDS[to]!;
    window.location.hash = next;
    document.getElementById(`tab-${next}`)?.focus();
  }

  if (gate.status === 'loading') return <p role="status">{t.checkingAccess}</p>;
  if (gate.status === 'denied') {
    return (
      <div className="admin-denied" role="alert">
        <h2>{t.noAccess}</h2>
        <p>{gate.message}</p>
        {gate.reason === 'login' && (
          <p>
            <a className="btn btn-primary" href={loginHref(localePath(locale, '/admin') + window.location.hash, locale)}>{t.signIn}</a>
          </p>
        )}
        <p>
          <a className="text-link" href={localePath(locale, '/')}>{t.home}</a>
        </p>
      </div>
    );
  }

  return (
    <>
      <p className="muted">{fmt(t.adminAs, { email: gate.email })}</p>
      <div className="admin-tabs" role="tablist" aria-label={t.sections}>
        {GROUPS.map((g) => (
          <div key={g.id} className="subnav" role="presentation">
            {/* Tên nhóm không phải phần tử của tablist: chỉ để nhìn, và đọc kèm từng tab qua aria-describedby. */}
            <span className="admin-navgroup" id={`group-${g.id}`} aria-hidden="true">{t.sectionGroups[g.id]}</span>
            {g.tabs.map((id) => (
              <a
                key={id}
                href={`#${id}`}
                role="tab"
                id={`tab-${id}`}
                aria-selected={tab === id}
                aria-controls={tab === id ? `panel-${id}` : undefined}
                aria-describedby={`group-${g.id}`}
                tabIndex={tab === id ? 0 : -1}
                onKeyDown={onTabKey}
              >
                {labels[id]}
              </a>
            ))}
          </div>
        ))}
      </div>
      <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="admin-panel">
        {tab === 'overview' && <OverviewPanel locale={locale} />}
        {tab === 'users' && <UsersPanel />}
        {tab === 'bots' && <AdminBots locale={locale} path={route.split('/').slice(1)} />}
        {tab === 'lots' && <LotsPanel locale={locale} />}
        {tab === 'studio' && <AdminStudio locale={locale} />}
        {tab === 'api' && <ApiPanel locale={locale} />}
        {tab === 'audit' && <AuditPanel />}
      </section>
    </>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

const USER_SORTS = ['created-desc', 'created-asc', 'active-desc', 'active-asc'] as const;
type UserSort = (typeof USER_SORTS)[number];
const NO_DATES = { createdFrom: '', createdTo: '', activeFrom: '', activeTo: '' };

function UsersPanel() {
  const { locale, t, api, time, game, errorText } = useL();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'banned'>('all');
  const [sort, setSort] = useState<UserSort>('created-desc');
  const [dates, setDates] = useState(NO_DATES);
  const [query, setQuery] = useState({ q: '', status: 'all', sort: 'created-desc' as UserSort, dates: NO_DATES, page: 1 });
  const [data, setData] = useState<Page<AdminUser> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const qId = useId();
  const statusId = useId();
  const sortId = useId();
  const setDate = (key: keyof typeof NO_DATES) => (value: string) => setDates((d) => ({ ...d, [key]: value }));

  useEffect(() => {
    let cancelled = false;
    setError(null);
    const [sortBy, order] = query.sort.split('-') as [string, string];
    const params = new URLSearchParams({
      q: query.q,
      status: query.status,
      sort: sortBy,
      order,
      ...dayRange('createdFrom', query.dates.createdFrom, 'createdTo', query.dates.createdTo),
      ...dayRange('activeFrom', query.dates.activeFrom, 'activeTo', query.dates.activeTo),
      page: String(query.page),
      pageSize: '20',
    });
    api<Page<AdminUser>>(`/api/admin/users?${params}`)
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [query, reload]);

  function onSearch(e: { preventDefault(): void }) {
    e.preventDefault();
    setQuery({ q: q.trim(), status, sort, dates, page: 1 });
  }

  if (selected) {
    return (
      <UserDetailView
        userId={selected}
        onBack={() => {
          setSelected(null);
          setReload((n) => n + 1);
        }}
      />
    );
  }

  return (
    <>
      <h2 className="section-title">{t.tabUsers}</h2>
      <p className="muted">{t.gamesNote}</p>
      <form className="admin-filters" onSubmit={onSearch} role="search">
        <div className="field">
          <label htmlFor={qId}>{t.searchLabel}</label>
          <input id={qId} type="search" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={statusId}>{t.statusLabel}</label>
          <select id={statusId} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">{t.all}</option>
            <option value="active">{t.activeUsers}</option>
            <option value="banned">{t.bannedUsers}</option>
          </select>
        </div>
        <DateField label={t.createdFrom} value={dates.createdFrom} onChange={setDate('createdFrom')} />
        <DateField label={t.createdTo} value={dates.createdTo} onChange={setDate('createdTo')} />
        <DateField label={t.activeFrom} value={dates.activeFrom} onChange={setDate('activeFrom')} />
        <DateField label={t.activeTo} value={dates.activeTo} onChange={setDate('activeTo')} />
        <div className="field">
          <label htmlFor={sortId}>{t.sortLabel}</label>
          <select id={sortId} value={sort} onChange={(e) => setSort(e.target.value as UserSort)}>
            {USER_SORTS.map((s) => (
              <option key={s} value={s}>{t.userSorts[s]}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn">{t.search}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{t.loading}</p>}
      {data && (
        <>
          {data.items.length === 0 ? (
            <p>{t.noMatch}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t.usersTable}>
              <table className="data-table admin-table">
                <thead>
                  <tr>
                    <th scope="col">{t.colPlayer}</th>
                    <th scope="col">{t.colEmail}</th>
                    <th scope="col">{t.createdAt}</th>
                    <th scope="col">{t.colLastActive}</th>
                    <th scope="col">{t.colGames}</th>
                    {FEATURES.ranking && <th scope="col">{t.colRating}</th>}
                    <th scope="col">{t.colStatus}</th>
                    <th scope="col"><span className="sr-only">{t.colActions}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((u) => (
                    <tr key={u.id}>
                      <th scope="row">{u.displayName}</th>
                      <td>{u.emails.join(', ') || '—'}</td>
                      <td>{time(u.createdAt)}</td>
                      <td>{time(u.lastActiveAt)}</td>
                      <td>{fmt(t.gamesVerified, { n: u.gamesCount, v: u.verifiedGamesCount })}</td>
                      {FEATURES.ranking && <td>{u.ratings.length ? u.ratings.map((r) => `${game(r.gameId)}: ${r.score}`).join('; ') : '—'}</td>}
                      <td>{u.ban ? <span className="badge badge-danger">{t.bannedUsers}</span> : t.statusActive}</td>
                      <td>
                        <button type="button" className="btn btn-sm" onClick={() => setSelected(u.id)} aria-label={fmt(t.detailsOf, { name: u.displayName })}>
                          {t.details}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <AdminPager locale={locale} page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => setQuery((x) => ({ ...x, page }))} />
        </>
      )}
    </>
  );
}

function seatLabel(seat: { userId: string | null; botLevel: number | null }, userId: string, t: (typeof account)[Locale]): string {
  if (seat.botLevel !== null) return fmt(t.botPrefix, { level: t.levels[LEVELS[seat.botLevel] ?? 'random'] ?? seat.botLevel });
  if (seat.userId === userId) return t.seatThis;
  return seat.userId ? t.seatOther : t.seatGuest;
}

function outcome(g: UserDetail['recentGames'][number], userId: string, t: (typeof account)[Locale]): string {
  const seatIdx = g.seats?.findIndex((s) => s.userId === userId) ?? -1;
  const ret = g.result?.returns;
  if (seatIdx < 0 || !ret || ret[seatIdx] === undefined) return '—';
  const mine = ret[seatIdx]!;
  const best = Math.max(...ret);
  if (mine < best) return t.lose;
  return ret.filter((r) => r === best).length > 1 ? t.draw : t.win;
}

function UserDetailView({ userId, onBack }: { userId: string; onBack: () => void }) {
  const { locale, t, api, time, game, action, errorText } = useL();
  const [showApi, setShowApi] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [data, setData] = useState<UserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const reasonId = useId();

  const load = useCallback(() => {
    api<UserDetail>(`/api/admin/users/${encodeURIComponent(userId)}`)
      .then(setData)
      .catch((e: unknown) => setError(errorText(e)));
  }, [userId]);
  useEffect(load, [load]);

  async function signOutEverywhere() {
    if (!data || !window.confirm(fmt(t.confirmSignOut, { name: data.user.displayName }))) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api<{ revokedSessions: number }>(`/api/admin/users/${encodeURIComponent(userId)}/sign-out`, { method: 'POST', body: {} });
      setNotice(fmt(t.signedOutAll, { n: r.revokedSessions }));
      load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function act(kind: 'ban' | 'unban') {
    if (!data) return;
    if (kind === 'ban' && !window.confirm(fmt(t.confirmBan, { name: data.user.displayName }))) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (kind === 'ban') {
        const r = await api<{ revokedSessions: number }>(`/api/admin/users/${encodeURIComponent(userId)}/ban`, {
          method: 'POST',
          body: { reason: reason.trim() || undefined },
        });
        setNotice(fmt(t.banned, { n: r.revokedSessions }));
        setReason('');
      } else {
        await api(`/api/admin/users/${encodeURIComponent(userId)}/unban`, { method: 'POST', body: {} });
        setNotice(t.unbanned);
      }
      load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(confirm: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE', body: { confirm } });
      setData(null);
      setDeleted(true);
      setNotice(t.userDeleted);
    } catch (e) {
      setError(errorText(e));
      load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p>
        <button type="button" className="btn btn-sm" onClick={onBack}>{t.backToList}</button>
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <p role="status" className="admin-notice">{notice}</p>
      {!data && !error && !deleted && <p role="status">{t.loading}</p>}
      {data && (
        <>
          <h2 className="section-title">{data.user.displayName}</h2>
          <dl className="admin-facts">
            <dt>{t.id}</dt>
            <dd><code>{data.user.id}</code></dd>
            <dt>{t.accounts}</dt>
            <dd>
              {data.user.accounts.map((a) => `${a.provider}: ${a.email ?? '—'}${a.emailVerified ? '' : t.unverified}`).join('; ') || '—'}
            </dd>
            <dt>{t.createdAt}</dt>
            <dd>{time(data.user.createdAt)}</dd>
            <dt>{t.colLastActive}</dt>
            <dd>{time(data.user.lastActiveAt)}</dd>
            <dt>{t.activeSessions}</dt>
            <dd>{data.user.activeSessions}</dd>
            <dt>{t.colGames}</dt>
            <dd>{fmt(t.gamesVerified, { n: data.user.gamesCount, v: data.user.verifiedGamesCount })}</dd>
            {FEATURES.ranking && (
              <>
                <dt>{t.colRating}</dt>
                <dd>
                  {data.user.ratings.length
                    ? data.user.ratings.map((r) => fmt(t.ratingGames, { label: game(r.gameId), score: r.score, n: r.gamesPlayed })).join('; ')
                    : '—'}
                </dd>
              </>
            )}
            <dt>{t.colStatus}</dt>
            <dd>
              {data.user.ban
                ? fmt(t.bannedSince, { time: time(data.user.ban.at) }) + (data.user.ban.reason ? fmt(t.banReason, { reason: data.user.ban.reason }) : '')
                : data.user.isAdmin
                  ? t.adminRole
                  : t.statusActive}
            </dd>
          </dl>

          {data.user.activeSessions > 0 && (
            <p>
              <button type="button" className="btn" disabled={busy} onClick={() => void signOutEverywhere()}>{t.signOutAll}</button>
            </p>
          )}

          {data.user.ban ? (
            <button type="button" className="btn" disabled={busy} onClick={() => act('unban')}>{t.unban}</button>
          ) : (
            !data.user.isAdmin && (
              <form
                className="admin-filters"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act('ban');
                }}
              >
                <div className="field">
                  <label htmlFor={reasonId}>{t.banReasonLabel}</label>
                  <input id={reasonId} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
                </div>
                <button type="submit" className="btn btn-danger" disabled={busy}>{t.ban}</button>
              </form>
            )
          )}

          {data.user.ban && !data.user.isAdmin && (
            <section aria-labelledby="delete-user-title">
              <h3 id="delete-user-title" className="section-title">{t.deleteHeading}</h3>
              <p>{t.adminDeleteIntro}</p>
              <ConfirmDelete locale={locale} name={data.user.displayName} busy={busy} onDelete={(typed) => void remove(typed)} />
            </section>
          )}

          <p>
            <button type="button" className="btn" aria-expanded={showApi} onClick={() => setShowApi((v) => !v)}>{adminApi[locale].userApi}</button>
          </p>
          {showApi && <UserApi locale={locale} userId={userId} />}

          <p>
            <button type="button" className="btn" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>{adminHistory[locale].toggle}</button>
          </p>
          {showHistory && <AdminHistory locale={locale} userId={userId} userName={data.user.displayName} onDeleted={load} />}

          <h3 className="section-title">{t.recentGames}</h3>
          <p className="muted">{t.gamesNote}</p>
          {data.recentGames.length === 0 ? (
            <p>{t.noGames}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t.recentGames}>
              <table className="data-table admin-table">
                <thead>
                  <tr>
                    <th scope="col">{t.colTime}</th>
                    <th scope="col">{t.colGame}</th>
                    <th scope="col">{t.colSeats}</th>
                    <th scope="col">{t.colResult}</th>
                    <th scope="col">{t.colVerified}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentGames.map((g) => (
                    <tr key={g.id}>
                      <td>{time(g.createdAt)}</td>
                      <td>{game(g.gameId)}</td>
                      <td>{g.seats ? g.seats.map((s) => seatLabel(s, userId, t)).join(' · ') : fmt(t.nPlayers, { n: g.players })}</td>
                      <td>{outcome(g, userId, t)}</td>
                      <td>{g.verified ? t.yes : t.no}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.recentMatches.length > 0 && (
            <>
              <h3 className="section-title">{t.recentMatches}</h3>
              <ul>
                {data.recentMatches.map((m) => (
                  <li key={m.id}>
                    {fmt(t.matchLine, {
                      game: game(m.gameId),
                      players: m.players,
                      seat: m.seat + 1,
                      status: m.status === 'finished' ? t.matchFinished : m.status === 'active' ? t.matchActive : t.matchWaiting,
                      time: time(m.updatedAt),
                    })}
                  </li>
                ))}
              </ul>
            </>
          )}

          {data.audit.length > 0 && (
            <>
              <h3 className="section-title">{t.auditForUser}</h3>
              <ul>
                {data.audit.map((a) => (
                  <li key={a.id}>
                    {fmt(t.auditLine, { time: time(a.createdAt), action: action(a.action), admin: a.adminEmail })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </>
  );
}

const NO_AUDIT_FILTER = { actor: '', action: '', from: '', to: '' };

function AuditPanel() {
  const { locale, t, api, time, action, errorText } = useL();
  const [draft, setDraft] = useState(NO_AUDIT_FILTER);
  const [query, setQuery] = useState({ ...NO_AUDIT_FILTER, page: 1 });
  const [data, setData] = useState<AuditPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const actorId = useId();
  const actionId = useId();

  useEffect(() => {
    let cancelled = false;
    setError(null);
    const params = new URLSearchParams({
      ...(query.actor ? { actor: query.actor } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...dayRange('from', query.from, 'to', query.to),
      page: String(query.page),
      pageSize: '30',
    });
    api<AuditPage>(`/api/admin/audit?${params}`)
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [query]);

  return (
    <>
      <h2 className="section-title">{t.auditHeading}</h2>
      <form
        className="admin-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery({ ...draft, page: 1 });
        }}
      >
        <div className="field">
          <label htmlFor={actorId}>{t.colAdmin}</label>
          <select id={actorId} value={draft.actor} onChange={(e) => setDraft({ ...draft, actor: e.target.value })}>
            <option value="">{t.all}</option>
            {data?.actors.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={actionId}>{t.colAction}</label>
          <select id={actionId} value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })}>
            <option value="">{t.all}</option>
            {data?.actions.map((a) => (
              <option key={a} value={a}>{action(a)}</option>
            ))}
          </select>
        </div>
        <DateField label={t.timeFrom} value={draft.from} onChange={(from) => setDraft((d) => ({ ...d, from }))} />
        <DateField label={t.timeTo} value={draft.to} onChange={(to) => setDraft((d) => ({ ...d, to }))} />
        <button type="submit" className="btn">{t.applyFilter}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{t.loading}</p>}
      {data && (
        <>
          {data.items.length === 0 ? (
            <p>{query.actor || query.action || query.from || query.to ? t.noMatchingActions : t.noActions}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t.auditLabel}>
              <table className="data-table admin-table">
                <thead>
                  <tr>
                    <th scope="col">{t.colTime}</th>
                    <th scope="col">{t.colAdmin}</th>
                    <th scope="col">{t.colAction}</th>
                    <th scope="col">{t.colTarget}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((a) => (
                    <tr key={a.id}>
                      <td>{time(a.createdAt)}</td>
                      <td>{a.adminEmail}</td>
                      <td>
                        {action(a.action)}
                        {a.action === 'user.ban' && (a.details as { reason?: string | null } | null)?.reason
                          ? fmt(t.reasonInline, { reason: (a.details as { reason: string }).reason })
                          : ''}
                      </td>
                      <td>{a.targetType === 'user' ? (a.targetName ?? a.targetId) : a.targetId ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <AdminPager locale={locale} page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => setQuery((x) => ({ ...x, page }))} />
        </>
      )}
    </>
  );
}
