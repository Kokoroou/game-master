import { createContext, Fragment, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react';
import { formatMs, LEVELS, THINK_BUDGET_MS } from '../engine/bots';
import { fmt, localePath, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { botRows, isWebGame, REGISTRY, scaleTables, type BotRow, type BotSort, type BotTag, type ScaleTable } from '../lib/botRatings';
import { FEATURES } from '../lib/features';
import {
  AdminApiError,
  adminFetch,
  dayRange,
  formatTime,
  type AdminUser,
  type AuditPage,
  type BotConfig,
  type GameBotConfig,
  type BotsResponse,
  type Page,
  type UserDetail,
} from '../lib/admin';
import { adminApi } from '../i18n/adminApi';
import { adminOverview } from '../i18n/adminOverview';
import { adminHistory } from '../i18n/adminHistory';
import AdminBotDetail from './AdminBotDetail';
import ConfirmDelete from './ConfirmDelete';
import AdminHistory from './AdminHistory';
import AdminPager from './AdminPager';
import ApiPanel, { UserApi } from './ApiPanel';
import LotsPanel from './LotsPanel';
import OverviewPanel from './OverviewPanel';

type Gate = { status: 'loading' } | { status: 'ok'; email: string } | { status: 'denied'; reason: 'login' | 'forbidden' | 'error'; message: string };
type Tab = 'overview' | 'users' | 'bots' | 'lots' | 'api' | 'audit';
const TAB_IDS: Tab[] = ['overview', 'users', 'bots', 'lots', 'api', 'audit'];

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
  const TABS: { id: Tab; label: string }[] = TAB_IDS.map((id) => ({ id, label: { overview: adminOverview[locale].tab, users: t.tabUsers, bots: t.tabBots, lots: t.tabLots, api: adminApi[locale].tab, audit: t.tabAudit }[id] }));
  const [gate, setGate] = useState<Gate>({ status: 'loading' });
  const [tab, setTab] = useState<Tab>('users');

  useEffect(() => {
    api<{ admin: { email: string } }>('/api/admin/me')
      .then((r) => setGate({ status: 'ok', email: r.admin.email }))
      .catch((e: unknown) => {
        if (e instanceof AdminApiError && e.status === 401) setGate({ status: 'denied', reason: 'login', message: t.needLogin });
        else if (e instanceof AdminApiError && e.status === 403) setGate({ status: 'denied', reason: 'forbidden', message: t.forbidden });
        else setGate({ status: 'denied', reason: 'error', message: errorText(e) });
      });
  }, []);

  if (gate.status === 'loading') return <p role="status">{t.checkingAccess}</p>;
  if (gate.status === 'denied') {
    return (
      <div className="admin-denied" role="alert">
        <h2>{t.noAccess}</h2>
        <p>{gate.message}</p>
        {gate.reason === 'login' && (
          <p>
            <a className="btn btn-primary" href={`${localePath(locale, '/login')}?next=${encodeURIComponent(localePath(locale, '/admin'))}`}>{t.signIn}</a>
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
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className="btn btn-sm"
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              const i = TABS.findIndex((x) => x.id === tab);
              const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]!;
              setTab(next.id);
              document.getElementById(`tab-${next.id}`)?.focus();
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="admin-panel">
        {tab === 'overview' && <OverviewPanel locale={locale} />}
        {tab === 'users' && <UsersPanel />}
        {tab === 'bots' && <BotsPanel />}
        {tab === 'lots' && <LotsPanel locale={locale} />}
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
              <table className="admin-table">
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
                      <td>{u.gamesCount}</td>
                      {FEATURES.ranking && <td>{u.ratings.length ? u.ratings.map((r) => `${game(r.gameId)}: ${r.score}`).join('; ') : '—'}</td>}
                      <td>{u.ban ? <span className="admin-badge admin-badge-ban">{t.bannedUsers}</span> : t.statusActive}</td>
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
            <dd>{data.user.gamesCount}</dd>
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
                <button type="submit" className="btn admin-danger" disabled={busy}>{t.ban}</button>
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
              <table className="admin-table">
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

function pct(n: number, d: number): string {
  return d === 0 ? '—' : `${Math.round((n / d) * 100)}%`;
}

const ALGORITHM_MAJOR = { random: 0, mcts: 1, guided: 2 } as const;
const PLAYER = ['easy', 'medium', 'hard'] as const;
const PILL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard', released: 'Released' } as const;

/** Một thang điểm: mỗi bot một dòng, pill cho biết mức đang dùng phiên bản đó. */
function BotBoard({ table, config, onOpen }: { table: ScaleTable; config?: GameBotConfig; onOpen: (r: BotRow) => void }) {
  const { t, locale } = useL();
  const label = fmt(t.boardLabel, { name: table.name });
  return (
    <>
      <h4 className="admin-scale">{table.name}</h4>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">{t.colBot}</th>
              <th scope="col">{t.colAlgorithm}</th>
              <th scope="col">{t.colIterations}</th>
              <th scope="col">OpenSkill</th>
              <th scope="col">{t.colStatus}</th>
              <th scope="col">{t.colRecord}</th>
              <th scope="col">{t.colRatedGames}</th>
              <th scope="col">{t.colMoveTime}</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">
                  <span className="admin-bot">
                    <button type="button" className="admin-botlink" onClick={() => onOpen(r)}>{r.name}</button>
                    {rowTags(r, config).map((tag) => (
                      <span key={tag} className={`admin-pill admin-pill-${tag}`}>{PILL_LABEL[tag]}</span>
                    ))}
                    {table.strongest === r.key && <span className="admin-pill admin-pill-top">{t.topSkill}</span>}
                  </span>
                </th>
                <td>{t.algorithms[r.algorithm]}</td>
                <td>{r.iterations || '—'}</td>
                <td>{r.openskill ? `${r.openskill.ordinal.toFixed(1)} (${r.openskill.mu.toFixed(1)} ± ${r.openskill.sigma.toFixed(1)})` : '—'}</td>
                <td>{r.openskill ? t.statuses[r.openskill.status] : '—'}</td>
                <td>{r.openskill ? `${r.openskill.wins} / ${r.openskill.draws} / ${r.openskill.losses}` : '—'}</td>
                <td>{r.games}</td>
                <td>{r.measured ? `${formatMs(r.measured.median, locale)} / ${formatMs(r.measured.p90, locale)}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.balance && (
        <p className="muted">
          {fmt(t.balanceLine, {
            score: (table.balance.first_score * 100).toFixed(1),
            draws: (table.balance.draw_rate * 100).toFixed(1),
            n: table.balance.games,
            kind: table.balance.advantage ? t.advantages[table.balance.advantage] : t.advantageUnknown,
          })}
        </p>
      )}
    </>
  );
}

/** Mức đang bật và đang dùng phiên bản này, cộng tag Released của API. */
function rowTags(r: BotRow, config?: GameBotConfig): BotTag[] {
  const levels: BotTag[] = config ? PLAYER.filter((l) => config.levels[l].enabled && config.levels[l].version === r.version) : [];
  return r.tags.includes('released') ? [...levels, 'released'] : levels;
}

function BotsPanel() {
  const { locale, t, api, time, game, level, errorText } = useL();
  const h = adminHistory[locale];
  const [data, setData] = useState<BotsResponse | null>(null);
  const [draft, setDraft] = useState<BotConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<{ scaleId: string; version: string } | null>(null);
  const openBot = (r: BotRow) => setOpened({ scaleId: r.scaleId, version: r.version });
  const [filter, setFilter] = useState<{ game: string; tag: BotTag | ''; sort: BotSort }>({ game: '', tag: '', sort: 'skill' });
  const ids = { game: useId(), tag: useId(), sort: useId() };
  const uploaded = data?.ratings ?? null;
  const rows = useMemo(() => botRows(REGISTRY, uploaded?.data), [uploaded]);

  useEffect(() => {
    api<BotsResponse>('/api/admin/bots')
      .then((d) => {
        setData(d);
        setDraft(structuredClone(d.config));
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, []);

  function update(gameId: string, fn: (g: BotConfig['games'][string]) => void) {
    setDraft((d) => {
      if (!d) return d;
      const next = structuredClone(d);
      fn(next.games[gameId]!);
      return next;
    });
    setNotice(null);
  }

  async function save(e: { preventDefault(): void }) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api<{ config: BotConfig; updatedAt: number }>('/api/admin/bots', { method: 'PUT', body: draft });
      setData((d) => (d ? { ...d, config: r.config, updatedAt: r.updatedAt } : d));
      setNotice(t.botsSaved);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <p className="error" role="alert">{error}</p>;
  if (!data || !draft) return <p role="status">{t.loading}</p>;
  if (opened) {
    return (
      <AdminBotDetail
        locale={locale}
        versions={rows.filter((r) => r.scaleId === opened.scaleId)}
        version={opened.version}
        onSelect={(version) => setOpened({ ...opened, version })}
        onBack={() => setOpened(null)}
      />
    );
  }
  const tables = scaleTables(rows, filter.sort, uploaded?.data);
  const tagged = (x: ScaleTable, config?: GameBotConfig) =>
    filter.tag ? { ...x, rows: x.rows.filter((r) => rowTags(r, config).includes(filter.tag as BotTag)) } : x;
  const evalOnly = tables.filter((x) => !isWebGame(x.gameId));

  return (
    <>
      <h2 className="section-title">{t.botsHeading}</h2>
      <p className="muted">{t.boardIntro}</p>
      <p className="muted">{uploaded ? fmt(t.ratingsUploaded, { time: time(uploaded.uploadedAt) }) : t.ratingsNone}</p>
      <dl className="admin-facts">
        {(['random', 'mcts', 'guided'] as const).map((a) => (
          <Fragment key={a}>
            <dt>{`${ALGORITHM_MAJOR[a]}.x · ${t.algorithms[a]}`}</dt>
            <dd>{t.algorithmNotes[a]}</dd>
          </Fragment>
        ))}
      </dl>
      <p className="muted">
        {fmt(t.botsIntro, { time: time(data.updatedAt) })}
        {data.updatedAt === null ? t.botsDefaults : ''}.
      </p>
      <form onSubmit={save}>
        <div className="admin-filters">
          <div className="field">
            <label htmlFor={ids.game}>{t.colGame}</label>
            <select id={ids.game} value={filter.game} onChange={(e) => setFilter({ ...filter, game: e.target.value })}>
              <option value="">{t.allGames}</option>
              {Object.keys(draft.games).map((id) => (
                <option key={id} value={id}>{game(id)}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={ids.tag}>{t.tagLabel}</label>
            <select id={ids.tag} value={filter.tag} onChange={(e) => setFilter({ ...filter, tag: e.target.value as BotTag | '' })}>
              <option value="">{t.all}</option>
              {Object.entries(PILL_LABEL).map(([tag, label]) => (
                <option key={tag} value={tag}>{label}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={ids.sort}>{t.sortLabel}</label>
            <select id={ids.sort} value={filter.sort} onChange={(e) => setFilter({ ...filter, sort: e.target.value as BotSort })}>
              <option value="skill">{t.sortSkill}</option>
              <option value="name">{t.sortName}</option>
            </select>
          </div>
        </div>
        {Object.entries(draft.games)
          .filter(([gameId]) => !filter.game || gameId === filter.game)
          .map(([gameId, g]) => (
          <fieldset key={gameId} className="admin-fieldset">
            <legend>{game(gameId)}</legend>
            <EffectiveConfig config={data.config.games[gameId]} />
            {JSON.stringify(g) !== JSON.stringify(data.config.games[gameId]) && <p className="admin-note" role="status">{h.unsaved}</p>}
            {tables
              .filter((x) => x.gameId === gameId)
              .map((x) => <BotBoard key={x.id} table={tagged(x, g)} config={g} onOpen={openBot} />)}
            <h4 className="admin-scale">{t.configHeading}</h4>
            <div className="table-scroll" tabIndex={0} role="region" aria-label={fmt(t.botLevelsOf, { game: game(gameId) })}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">{t.colLevel}</th>
                    <th scope="col">{t.colEnabled}</th>
                    <th scope="col">{t.colVersion}</th>
                    <th scope="col">{t.colDefault}</th>
                    <th scope="col">{t.colHumanGames}</th>
                    <th scope="col">{t.colOutcomes}</th>
                  </tr>
                </thead>
                <tbody>
                  {PLAYER.map((l) => {
                    const s = data.stats[gameId]?.[l];
                    const lv = g.levels[l];
                    const own = rows.filter((r) => r.gameId === gameId);
                    const versions = own.filter((r) => r.scaleId === own[0]?.scaleId);
                    const slow = own.some((r) => r.version === lv.version && (r.msPerMove ?? 0) > THINK_BUDGET_MS);
                    return (
                      <tr key={l}>
                        <th scope="row">{level(l)}</th>
                        <td>
                          <input
                            type="checkbox"
                            checked={lv.enabled}
                            aria-label={fmt(t.enableLevel, { level: level(l), game: game(gameId) })}
                            onChange={(e) => update(gameId, (x) => void (x.levels[l].enabled = e.target.checked))}
                          />
                        </td>
                        <td>
                          <select
                            value={lv.version}
                            aria-label={fmt(t.versionLevel, { level: level(l), game: game(gameId) })}
                            onChange={(e) => update(gameId, (x) => void (x.levels[l].version = e.target.value))}
                          >
                            {[...versions]
                              .sort((a, b) => a.version.localeCompare(b.version, 'en', { numeric: true }))
                              .map((r) => (
                                <option key={r.version} value={r.version}>
                                  {`${r.version} · ${t.algorithms[r.algorithm]}${r.iterations ? ` · ${fmt(t.nIterations, { n: r.iterations })}` : ''}`}
                                </option>
                              ))}
                          </select>
                          {slow && <span className="admin-note">{t.tooSlow}</span>}
                        </td>
                        <td>
                          <input
                            type="radio"
                            name={`default-${gameId}`}
                            checked={g.defaultLevel === l}
                            disabled={!lv.enabled}
                            aria-label={fmt(t.defaultLevel, { game: game(gameId), level: level(l) })}
                            onChange={() => update(gameId, (x) => void (x.defaultLevel = l))}
                          />
                        </td>
                        <td>{s?.games ?? 0}</td>
                        <td>
                          {s && s.games > 0
                            ? `${pct(s.humanWins, s.games)} / ${pct(s.botWins, s.games)} / ${pct(s.draws, s.games)}`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {g.defaultLevel !== 'random' && !g.levels[g.defaultLevel].enabled && <p className="error" role="alert">{t.defaultDisabled}</p>}
          </fieldset>
        ))}
        {!filter.game && evalOnly.length > 0 && (
          <fieldset className="admin-fieldset">
            <legend>{t.evalScales}</legend>
            {evalOnly.map((x) => <BotBoard key={x.id} table={tagged(x)} onOpen={openBot} />)}
          </fieldset>
        )}
        <p className="muted">{fmt(t.sampled, { n: data.sampledGames })}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <p role="status" className="admin-notice">{notice}</p>
        <div className="admin-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>{t.saveConfig}</button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              setDraft(structuredClone(data.defaults));
              setNotice(t.filledDefaults);
            }}
          >
            {t.fillDefaults}
          </button>
        </div>
      </form>
    </>
  );
}

/** Cấu hình server đang trả cho `/api/config/bots` (bản đã lưu, hoặc mặc định), khác bản nháp đang sửa trên form. */
function EffectiveConfig({ config }: { config?: GameBotConfig }) {
  const { locale, level } = useL();
  const h = adminHistory[locale];
  if (!config) return null;
  const list = PLAYER.map((l) => {
    const lv = config.levels[l];
    return fmt(lv.enabled ? h.levelOn : h.levelOff, { level: level(l), version: lv.version });
  }).join(', ');
  return <p className="muted">{fmt(h.inEffect, { list, level: level(config.defaultLevel) })}</p>;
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
              <table className="admin-table">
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
