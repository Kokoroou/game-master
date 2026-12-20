import { useEffect, useId, useRef, useState } from 'react';
import { fetchMe, initials, loginHref, logout, type AuthState, type MeUser } from '../lib/auth';

/** Trạng thái đăng nhập trên header: một nút "Đăng nhập", hoặc avatar mở menu nhỏ (Tài khoản, Đăng xuất). */
export default function AuthStatus(_props: { locale?: 'vi' | 'en' } = {}) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [next, setNext] = useState('/play');

  useEffect(() => {
    let cancelled = false;
    setNext(location.pathname + location.search);
    fetchMe().then((s) => {
      if (!cancelled) setState(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === 'loading') {
    return (
      <div className="auth" aria-busy="true">
        <span className="auth-note" role="status">Đang kiểm tra đăng nhập…</span>
      </div>
    );
  }

  if (state.status === 'signed-in') {
    return <UserMenu user={state.user} onLoggedOut={() => setState({ status: 'anonymous' })} />;
  }

  return (
    <div className="auth">
      <a className="btn btn-sm" href={loginHref(next)}>Đăng nhập</a>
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

function UserMenu({ user, onLoggedOut }: { user: MeUser; onLoggedOut: () => void }) {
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

  async function onLogout() {
    setError(null);
    if (await logout()) {
      onLoggedOut();
      // Trang chơi cần đăng nhập: tải lại để hiện lời mời đăng nhập.
      if (location.pathname.startsWith('/play') || location.pathname.startsWith('/account')) location.assign('/');
    } else setError('Không đăng xuất được, thử lại sau.');
  }

  return (
    <div
      className="auth user-menu"
      ref={root}
      onBlur={(e) => {
        if (open && !root.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className="btn btn-sm user-btn"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
      >
        <Avatar user={user} />
        <span className="auth-name wide-only">{user.displayName}</span>
        <span className="sr-only">: tài khoản</span>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
          <path d="M3 4.5l3 3 3-3" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        </svg>
      </button>
      <div id={menuId} className="menu-panel" hidden={!open}>
        <p className="menu-who">
          <strong>{user.displayName}</strong>
          {user.handle && <span className="muted">@{user.handle}</span>}
        </p>
        <ul className="menu-list">
          <li><a href="/account">Tài khoản</a></li>
          {user.isAdmin && <li><a href="/admin">Quản trị</a></li>}
          <li><button type="button" onClick={onLogout}>Đăng xuất</button></li>
        </ul>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
