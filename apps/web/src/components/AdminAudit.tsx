/** Mục Nhật ký: hành động của các admin, lọc theo người, loại thao tác và ngày. */
import { useEffect, useId, useState } from 'react';
import { fmt, type Locale } from '../i18n';
import { dayRange, type AuditPage } from '../lib/admin';
import { ActionName, DateField, useAdminL } from './adminCommon';
import AdminPager from './AdminPager';
import Icon from './ui/Icon';

const NO_FILTER = { actor: '', action: '', from: '', to: '' };

export default function AdminAudit({ locale }: { locale: Locale }) {
  const { t, api, time, action, errorText } = useAdminL(locale);
  const [draft, setDraft] = useState(NO_FILTER);
  const [query, setQuery] = useState({ ...NO_FILTER, page: 1 });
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
    <div className="admin-stack">
      <form
        className="admin-filters card card-pad"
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
        <button type="submit" className="btn btn-primary"><Icon name="filter" size={18} /> {t.applyFilter}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p role="status">{t.loading}</p>}
      {data && (
        <section className="card card-pad">
          <h2>{t.auditHeading}</h2>
          {data.items.length === 0 ? (
            <p>{query.actor || query.action || query.from || query.to ? t.noMatchingActions : t.noActions}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t.auditLabel}>
              <table className="data-table admin-table">
                <thead>
                  <tr>
                    <th scope="col">{t.colAction}</th>
                    <th scope="col">{t.colTarget}</th>
                    <th scope="col">{t.colTime}</th>
                    <th scope="col">{t.colAdmin}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((a) => {
                    const reason = a.action === 'user.ban' ? (a.details as { reason?: string | null } | null)?.reason : null;
                    return (
                      <tr key={a.id}>
                        <td><ActionName action={a.action} name={action(a.action) + (reason ? fmt(t.reasonInline, { reason }) : '')} /></td>
                        <td>{a.targetType === 'user' ? (a.targetName ?? a.targetId) : a.targetId ?? '—'}</td>
                        <td>{time(a.createdAt)}</td>
                        <td>{a.adminEmail}</td>
                      </tr>
                    );
                  })}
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
