import { useEffect, useState } from 'react';
import { fetchMe, logout, type AuthState } from '../lib/auth';

export default function AuthStatus() {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMe().then((s) => {
      if (!cancelled) setState(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onLogout() {
    setError(null);
    if (await logout()) setState({ status: 'anonymous' });
    else setError('Không đăng xuất được, thử lại sau.');
  }

  if (state.status === 'loading') {
    return (
      <div className="auth" aria-busy="true">
        <span className="auth-note" role="status">Đang kiểm tra đăng nhập…</span>
      </div>
    );
  }

  if (state.status === 'signed-in') {
    const { user } = state;
    return (
      <div className="auth">
        {user.avatarUrl ? (
          <img className="avatar" src={user.avatarUrl} alt="" width={28} height={28} referrerPolicy="no-referrer" />
        ) : (
          <span className="avatar" aria-hidden="true" />
        )}
        <span className="auth-name wide-only" title={user.displayName}>{user.displayName}</span>
        <button type="button" className="btn btn-sm" onClick={onLogout}>Đăng xuất</button>
        {error && <span className="error" role="alert">{error}</span>}
      </div>
    );
  }

  const disabled = state.status === 'unavailable';
  // Nhãn hiển thị rút gọn trên màn hẹp; tên truy cập luôn chứa nhãn hiển thị (WCAG 2.5.3).
  const label = (
    <>
      Đăng nhập<span className="wide-only"> với Google</span>
    </>
  );
  return (
    <div className="auth">
      <div className="auth-stack">
        {disabled ? (
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Đăng nhập với Google"
            aria-disabled="true"
            aria-describedby="auth-note"
            onClick={(e) => e.preventDefault()}
          >
            {label}
          </button>
        ) : (
          <a className="btn btn-sm" href="/api/auth/google/login" aria-label="Đăng nhập với Google">{label}</a>
        )}
        {disabled && <span id="auth-note" className="auth-note" role="status">Tạm chưa dùng được</span>}
      </div>
    </div>
  );
}
