import { useEffect, useState, type ReactNode } from 'react';
import { fmt, localePath, type Locale } from '../i18n';
import { adminApi } from '../i18n/adminApi';
import { adminOverview } from '../i18n/adminOverview';
import { AdminApiError } from '../lib/admin';
import { loginHref } from '../lib/auth';
import { useAdminL } from './adminCommon';
import AdminAudit from './AdminAudit';
import AdminBots from './AdminBots';
import AdminStudio from './AdminStudio';
import AdminUsers from './AdminUsers';
import ApiPanel from './ApiPanel';
import LotsPanel from './LotsPanel';
import OverviewPanel from './OverviewPanel';
import Icon from './ui/Icon';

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

export default function AdminApp({ locale = 'vi' }: { locale?: Locale }) {
  const { t, api, errorText } = useAdminL(locale);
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

  const frame = (badge: ReactNode, tabs: ReactNode, body: ReactNode) => (
    <>
      <div className="page-bar">
        <div className="wrap">
          <div className="page-bar-row">
            <h1>{t.adminHeading}</h1>
            {badge}
          </div>
          {tabs}
        </div>
      </div>
      <div className="wrap admin">{body}</div>
    </>
  );

  if (gate.status === 'loading') return frame(null, null, <p role="status">{t.checkingAccess}</p>);
  if (gate.status === 'denied') {
    return frame(
      null,
      null,
      <div className="admin-denied card card-pad" role="alert">
        <h2>{t.noAccess}</h2>
        <p>{gate.message}</p>
        <p className="btn-row">
          {gate.reason === 'login' && (
            <a className="btn btn-primary" href={loginHref(localePath(locale, '/admin') + window.location.hash, locale)}>{t.signIn}</a>
          )}
          <a className="btn" href={localePath(locale, '/')}>{t.home}</a>
        </p>
      </div>,
    );
  }

  return frame(
    <span className="badge admin-who" title={fmt(t.adminAs, { email: gate.email })}>
      <Icon name="shield" size={16} />
      <span className="sr-only">{fmt(t.adminAs, { email: '' })}</span>
      <span>{gate.email}</span>
    </span>,
    <>
      {/* Tên nhóm chỉ để đọc kèm từng tab (aria-describedby); trên màn hình, vạch ngăn tách các nhóm. */}
      {GROUPS.map((g) => <span key={g.id} id={`group-${g.id}`} hidden>{t.sectionGroups[g.id]}</span>)}
      <div className="subnav admin-tabs" role="tablist" aria-label={t.sections}>
        {GROUPS.flatMap((g, n) => g.tabs.map((id, i) => (
          <a
            key={id}
            href={`#${id}`}
            className={n > 0 && i === 0 ? 'admin-tab-start' : undefined}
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
        )))}
      </div>
    </>,
    <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="admin-panel">
      {tab === 'overview' && <OverviewPanel locale={locale} />}
      {tab === 'users' && <AdminUsers locale={locale} />}
      {tab === 'bots' && <AdminBots locale={locale} path={route.split('/').slice(1)} />}
      {tab === 'lots' && <LotsPanel locale={locale} />}
      {tab === 'studio' && <AdminStudio locale={locale} />}
      {tab === 'api' && <ApiPanel locale={locale} />}
      {tab === 'audit' && <AdminAudit locale={locale} />}
    </section>,
  );
}
