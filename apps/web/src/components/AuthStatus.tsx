import { useEffect, useId, useRef, useState } from 'react';
import { localePath, stripLocale, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { initials, leaveAfterSignOut, loginHref, logout, watchMe, watchSignOut, type AuthState, type MeUser } from '../lib/auth';
import Icon from './ui/Icon';

/**
 * Cuối thanh điều hướng: mục "Đăng nhập", hoặc avatar mở menu nhỏ (Tài khoản, Đăng xuất). Quản trị viên có thêm mục
 * "Quản trị" (màn hẹp không đủ chỗ thì nằm trong menu).
 */
export default function AuthStatus({ locale = 'vi' }: { locale?: Locale } = {}) {
  const t = account[locale];
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [next, setNext] = useState(localePath(locale, '/play'));

  useEffect(() => {
    setNext(location.pathname + location.search);
    return watchMe(setState, true);
  }, []);

  // Header có ở mọi trang nên là chỗ canh đăng xuất từ tab khác và trang cũ lấy lại bằng Back.
  const userId = state.status === 'signed-in' ? state.user.id : null;
  useEffect(() => {
    if (userId === null) return;
    return watchSignOut(userId, { onSignedOut: () => leaveAfterSignOut(locale), onStale: () => location.reload() });
  }, [userId, locale]);

  if (state.status === 'loading') {
    return (
      <div className="auth" aria-busy="true">
        {/* Chỗ giữ sẵn cho nút, chỉ trình đọc màn hình đọc chữ. */}
        <span className="nav-item" aria-hidden="true"><Icon name="user" size={24} /></span>
        <span className="sr-only" role="status">{t.checking}</span>
      </div>
    );
  }

  if (state.status === 'signed-in') {
    return <UserMenu locale={locale} user={state.user} />;
  }

  return (
    <div className="auth">
      <a className="nav-item nav-signin" href={loginHref(next, locale)}><Icon name="login" size={24} /><span>{t.signIn}</span></a>
    </div>
  );
}

export function Avatar({ user, size = 28 }: { user: Pick<MeUser, 'avatarUrl' | 'displayName'>; size?: number }) {
  return user.avatarUrl ? (
    <img className="avatar" src={user.avatarUrl} alt="" width={size} height={size} referrerPolicy="no-referrer" />
  ) : (
    <span className="avatar avatar-text" aria-hidden="true" style={{ width: size, height: size }}>
      {initials(user.displayName)}
    </span>
  );
}

function UserMenu({ user, locale }: { user: MeUser; locale: Locale }) {
  const t = account[locale];
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Menu chỉ vẽ ở trình duyệt (trạng thái ban đầu là `loading`), nên đọc được `location`.
  const here = stripLocale(location.pathname).replace(/\/$/, '');
  const current = (path: string) => (here === path ? 'page' : undefined);

  async function onLogout() {
    setError(null);
    if (await logout()) leaveAfterSignOut(locale);
    else setError(t.signOutFailed);
  }

  return (
    <div className="auth">
      {user.isAdmin && (
        <a className="nav-item nav-wide" href={localePath(locale, '/admin')} title={t.admin} aria-current={current('/admin')}>
          <Icon name="shield" size={24} />
          <span>{t.admin}</span>
        </a>
      )}
      <div
        className="user-menu"
        ref={root}
        onBlur={(e) => {
          if (open && !root.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
        }}
      >
        <button
          ref={button}
          type="button"
          className={`nav-item user-btn${here === '/account' ? ' is-current' : ''}`}
          aria-label={`${t.me}: ${user.displayName}`}
          title={user.displayName}
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((o) => !o)}
        >
          <Avatar user={user} size={24} />
          <span>{t.me}</span>
        </button>
        <div id={menuId} className="menu-panel" hidden={!open}>
          <p className="menu-who">
            <strong>{user.displayName}</strong>
            {user.handle && <span className="muted">@{user.handle}</span>}
          </p>
          <ul className="menu-list">
            <li><a href={localePath(locale, '/account')} aria-current={current('/account')}><Icon name="user" />{t.account}</a></li>
            {user.isAdmin && <li className="menu-narrow"><a href={localePath(locale, '/admin')} aria-current={current('/admin')}><Icon name="shield" />{t.admin}</a></li>}
            <li><button type="button" onClick={onLogout}><Icon name="logout" />{t.signOut}</button></li>
          </ul>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      </div>
    </div>
  );
}
