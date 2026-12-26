/** Mục Người chơi: tìm, lọc, chọn nhiều để khoá hoặc xoá hẳn (chỉ tài khoản đã khoá đủ 30 ngày). */
import { useEffect, useId, useRef, useState } from 'react';
import { fmt, type Locale } from '../i18n';
import { banWait, dayRange, runBulk, type AdminUser, type BulkResult, type Page } from '../lib/admin';
import { FEATURES } from '../lib/features';
import AdminBulkDialog, { type BulkKind } from './AdminBulkDialog';
import { BanWait, DateField, useAdminL } from './adminCommon';
import AdminPager from './AdminPager';
import AdminUserDetail from './AdminUserDetail';
import { Avatar } from './AuthStatus';
import Icon, { type IconName } from './ui/Icon';
import IconButton from './ui/IconButton';
import StatusIcon from './ui/StatusIcon';

const USER_SORTS = ['created-desc', 'created-asc', 'active-desc', 'active-asc'] as const;
type UserSort = (typeof USER_SORTS)[number];
const NO_DATES = { createdFrom: '', createdTo: '', activeFrom: '', activeTo: '' };
const NONE: ReadonlySet<string> = new Set();

interface Outcome {
  kind: BulkKind;
  rows: (BulkResult & { name: string })[];
}

export default function AdminUsers({ locale }: { locale: Locale }) {
  const { t, api, time, game, errorText, userErrorText } = useAdminL(locale);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'banned'>('all');
  const [sort, setSort] = useState<UserSort>('created-desc');
  const [dates, setDates] = useState(NO_DATES);
  const [query, setQuery] = useState({ q: '', status: 'all', sort: 'created-desc' as UserSort, dates: NO_DATES, page: 1 });
  const [data, setData] = useState<Page<AdminUser> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  /** Chỉ chọn trong trang đang xem: đổi trang hay bộ lọc là bỏ chọn, để không xoá thứ không nhìn thấy. */
  const [picked, setPicked] = useState(NONE);
  /** Chốt danh sách lúc mở hộp xác nhận: số phải gõ và tài khoản bị xoá không đổi giữa chừng. */
  const [asking, setAsking] = useState<{ kind: BulkKind; users: AdminUser[]; skipped: number } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const outcomeRef = useRef<HTMLDivElement>(null);
  const qId = useId();
  const statusId = useId();
  const sortId = useId();
  const setDate = (key: keyof typeof NO_DATES) => (value: string) => setDates((d) => ({ ...d, [key]: value }));

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setPicked(NONE);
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
      .then((d) => {
        if (cancelled) return;
        // Xoá hết trang cuối thì lùi về trang cuối còn lại.
        const last = Math.max(1, Math.ceil(d.total / d.pageSize));
        if (d.items.length === 0 && query.page > last) setQuery((x) => ({ ...x, page: last }));
        else setData(d);
      })
      .catch((e: unknown) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [query, reload]);
  useEffect(() => {
    if (outcome) outcomeRef.current?.focus();
  }, [outcome]);

  function onSearch(e: { preventDefault(): void }) {
    e.preventDefault();
    setQuery({ q: q.trim(), status, sort, dates, page: 1 });
  }

  if (opened) {
    return (
      <AdminUserDetail
        locale={locale}
        userId={opened}
        onBack={() => {
          setOpened(null);
          setReload((n) => n + 1);
        }}
      />
    );
  }

  const now = Date.now();
  const items = data?.items ?? [];
  const chosen = items.filter((u) => picked.has(u.id));
  const eligible: Record<BulkKind, AdminUser[]> = {
    ban: chosen.filter((u) => !u.ban),
    delete: chosen.filter((u) => u.ban && banWait(u.ban, now).ready),
  };
  const toggle = (id: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const ask = (kind: BulkKind) => setAsking({ kind, users: eligible[kind], skipped: chosen.length - eligible[kind].length });

  async function run(kind: BulkKind, users: AdminUser[], reason: string) {
    setOutcome(null);
    setProgress({ done: 0, total: users.length });
    const names = new Map(users.map((u) => [u.id, u.displayName]));
    const results = await runBulk(
      users.map((u) => u.id),
      (ids) => api(`/api/admin/users/bulk-${kind}`, { method: 'POST', body: kind === 'ban' ? { ids, reason: reason || undefined } : { ids, confirm: ids.length } }),
      userErrorText,
      (done) => setProgress({ done, total: users.length }),
    );
    setProgress(null);
    setAsking(null);
    setOutcome({ kind, rows: results.map((r) => ({ ...r, name: names.get(r.id) ?? r.id })) });
    setReload((n) => n + 1);
  }

  const dateCount = Object.values(dates).filter(Boolean).length;
  return (
    <div className="admin-stack">
      <h2 className="sr-only">{t.tabUsers}</h2>
      <BanFlow locale={locale} />
      <form className="admin-filters card card-pad" onSubmit={onSearch} role="search">
        <div className="field">
          <label htmlFor={qId}>{t.searchLabel}</label>
          <input id={qId} type="search" value={q} maxLength={100} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={statusId}>{t.statusLabel}</label>
          <select id={statusId} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">{t.all}</option>
            <option value="active">{t.activeUsers}</option>
            <option value="banned">{t.bannedUsers}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={sortId}>{t.sortLabel}</label>
          <select id={sortId} value={sort} onChange={(e) => setSort(e.target.value as UserSort)}>
            {USER_SORTS.map((s) => (
              <option key={s} value={s}>{t.userSorts[s]}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-primary"><Icon name="search" /> {t.search}</button>
        <details className="admin-more">
          <summary><Icon name="filter" size={18} /> {t.dateFilters}{dateCount > 0 && <span className="badge tone-accent">{dateCount}</span>}</summary>
          <div className="admin-filters">
            <DateField label={t.createdFrom} value={dates.createdFrom} onChange={setDate('createdFrom')} />
            <DateField label={t.createdTo} value={dates.createdTo} onChange={setDate('createdTo')} />
            <DateField label={t.activeFrom} value={dates.activeFrom} onChange={setDate('activeFrom')} />
            <DateField label={t.activeTo} value={dates.activeTo} onChange={setDate('activeTo')} />
          </div>
        </details>
      </form>

      {error && <p className="error" role="alert">{error}</p>}
      <div ref={outcomeRef} tabIndex={-1} role="status" className="admin-outcome">
        {outcome && <BulkOutcome locale={locale} outcome={outcome} onClose={() => setOutcome(null)} />}
      </div>
      {!data && !error && <p role="status">{t.loading}</p>}
      {data && (
        <section className="card card-pad" aria-label={t.usersTable}>
          {chosen.length > 0 && (
            <div className="admin-picked">
              <strong aria-live="polite">{fmt(t.nSelected, { n: chosen.length })}</strong>
              <IconButton icon="close" variant="ghost" label={t.clearSelection} onClick={() => setPicked(NONE)} />
              <button type="button" className="btn" disabled={eligible.ban.length === 0} onClick={() => ask('ban')}>
                <Icon name="lock" size={18} /> {fmt(t.bulkBan, { n: eligible.ban.length })}
              </button>
              <button type="button" className="btn btn-danger-solid" disabled={eligible.delete.length === 0} onClick={() => ask('delete')}>
                <Icon name="trash" size={18} /> {fmt(t.bulkDelete, { n: eligible.delete.length })}
              </button>
              {(eligible.ban.length < chosen.length || eligible.delete.length < chosen.length) && <p className="hint">{t.bulkNote}</p>}
            </div>
          )}
          {items.length === 0 ? (
            <p>{t.noMatch}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t.usersTable}>
              <table className="data-table admin-table">
                <thead>
                  <tr>
                    <th scope="col" className="admin-check">
                      <label>
                        <input
                          type="checkbox"
                          aria-label={t.selectAll}
                          title={t.selectAll}
                          checked={chosen.length === items.length}
                          ref={(el) => {
                            if (el) el.indeterminate = chosen.length > 0 && chosen.length < items.length;
                          }}
                          onChange={(e) => setPicked(e.target.checked ? new Set(items.map((u) => u.id)) : NONE)}
                        />
                      </label>
                    </th>
                    <th scope="col">{t.colPlayer}</th>
                    <th scope="col">{t.createdAt}</th>
                    <th scope="col">{t.colLastActive}</th>
                    <th scope="col">{t.colGames}</th>
                    {FEATURES.ranking && <th scope="col">{t.colRating}</th>}
                    <th scope="col">{t.colStatus}</th>
                    <th scope="col">{t.colWait}</th>
                    <th scope="col"><span className="sr-only">{t.colActions}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((u) => (
                    <tr key={u.id} className={picked.has(u.id) ? 'is-picked' : undefined}>
                      <td className="admin-check">
                        <label>
                          <input type="checkbox" aria-label={fmt(t.selectNamed, { name: u.displayName })} checked={picked.has(u.id)} onChange={() => toggle(u.id)} />
                        </label>
                      </td>
                      <th scope="row">
                        <span className="admin-named">
                          <Avatar user={u} />
                          <span>
                            {u.displayName}
                            {u.emails.length > 0 && <span className="admin-note">{u.emails.join(', ')}</span>}
                          </span>
                        </span>
                      </th>
                      <td>{time(u.createdAt)}</td>
                      <td>{time(u.lastActiveAt)}</td>
                      <td>{fmt(t.gamesVerified, { n: u.gamesCount, v: u.verifiedGamesCount })}</td>
                      {FEATURES.ranking && <td>{u.ratings.length ? u.ratings.map((r) => `${game(r.gameId)}: ${r.score}`).join('; ') : '—'}</td>}
                      <td>{u.ban ? <StatusIcon icon="lock" tone="danger" label={t.bannedUsers} /> : <StatusIcon icon="user" tone="ok" label={t.statusActive} />}</td>
                      <td>{u.ban ? <BanWait ban={u.ban} now={now} locale={locale} /> : '—'}</td>
                      <td><IconButton size="sm" icon="eye" label={fmt(t.detailsOf, { name: u.displayName })} onClick={() => setOpened(u.id)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <AdminPager locale={locale} page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => setQuery((x) => ({ ...x, page }))} />
          <p className="hint">{t.gamesNote}</p>
        </section>
      )}
      {asking && (
        <AdminBulkDialog
          locale={locale}
          {...asking}
          progress={progress}
          onCancel={() => setAsking(null)}
          onConfirm={(reason) => void run(asking.kind, asking.users, reason)}
        />
      )}
    </div>
  );
}

const FLOW: { id: 'ban' | 'wait' | 'delete'; icon: IconName }[] = [
  { id: 'ban', icon: 'lock' },
  { id: 'wait', icon: 'clock' },
  { id: 'delete', icon: 'trash' },
];

/** Ba bước để xoá một tài khoản. */
function BanFlow({ locale }: { locale: Locale }) {
  const { banFlow } = useAdminL(locale).t;
  return (
    <ol className="admin-flow card" aria-label={banFlow.label}>
      {FLOW.map((s, i) => (
        <li key={s.id}>
          {i > 0 && <Icon name="arrowRight" size={18} className="admin-dim" />}
          <span className="admin-flow-step">
            <span className="admin-flow-icon"><Icon name={s.icon} size={22} /></span>
            {banFlow[s.id]}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Kết quả thao tác hàng loạt: đủ cả thì một câu, có lỗi thì liệt kê từng tài khoản (lỗi lên trước). */
function BulkOutcome({ locale, outcome: { kind, rows }, onClose }: { locale: Locale; outcome: Outcome; onClose: () => void }) {
  const { t } = useAdminL(locale);
  const failed = rows.filter((r) => !r.ok);
  const done = rows.length - failed.length;
  return (
    <div className="card card-pad">
      <div className="admin-card-head">
        <p className="admin-named">
          <StatusIcon icon={failed.length ? 'warning' : 'check'} tone={failed.length ? 'warn' : 'ok'} label={t.bulkResults} />
          <span>
            {(done > 0 || failed.length === 0) && `${fmt(kind === 'ban' ? t.bulkBanned : t.bulkDeleted, { n: done })} `}
            {failed.length > 0 && fmt(t.bulkFailed, { n: failed.length })}
          </span>
        </p>
        <IconButton size="sm" variant="ghost" icon="close" label={t.dismiss} onClick={onClose} />
      </div>
      {failed.length > 0 && (
        <ul className="admin-results" aria-label={t.bulkResults}>
          {[...failed, ...rows.filter((r) => r.ok)].map((r) => (
            <li key={r.id}>
              <Icon name={r.ok ? 'check' : 'error'} size={18} className={r.ok ? 'admin-ok' : 'admin-bad'} />
              <strong>{r.name}</strong>
              <span>{r.ok ? (kind === 'ban' ? t.rowBanned : t.rowDeleted) : (r.message ?? t.userErrors[r.error ?? ''] ?? r.error ?? t.adminGenericError)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
