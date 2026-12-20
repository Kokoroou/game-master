import { useEffect, useId, useState } from 'react';
import { fetchMe, loginHref, logout, updateProfile, type MeUser } from '../lib/auth';
import { Avatar } from './AuthStatus';

const PROVIDER_LABEL: Record<string, string> = { google: 'Google' };

/** Trang /account: xem và sửa tên hiển thị, handle; đăng xuất. */
export default function AccountApp() {
  const [user, setUser] = useState<MeUser | null | 'loading' | 'unavailable'>('loading');
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const nameId = useId();
  const handleId = useId();

  useEffect(() => {
    void fetchMe().then((s) => {
      if (s.status === 'signed-in') {
        setUser(s.user);
        setDisplayName(s.user.displayName);
        setHandle(s.user.handle ?? '');
      } else setUser(s.status === 'anonymous' ? null : 'unavailable');
    });
  }, []);

  if (user === 'loading') return <p className="muted" role="status">Đang tải…</p>;
  if (user === 'unavailable') return <p className="error">Máy chủ tạm chưa dùng được. Hãy thử lại sau.</p>;
  if (user === null) {
    return (
      <div className="auth-card">
        <p>Bạn chưa đăng nhập.</p>
        <a className="btn btn-primary" href={loginHref('/account')}>Đăng nhập</a>
      </div>
    );
  }

  const dirty = displayName !== user.displayName || handle.trim().replace(/^@/, '').toLowerCase() !== (user.handle ?? '');

  async function onSave(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (user === null || typeof user === 'string') return;
    setBusy(true);
    setMsg(null);
    const r = await updateProfile({ displayName, handle: handle.trim() === '' ? null : handle });
    setBusy(false);
    if (!r.ok) {
      setMsg({ ok: false, text: r.message });
      return;
    }
    const next = { ...user, displayName: r.data.user.displayName, handle: r.data.user.handle ?? null };
    setUser(next);
    setDisplayName(next.displayName);
    setHandle(next.handle ?? '');
    setMsg({ ok: true, text: 'Đã lưu.' });
  }

  async function onLogout() {
    if (await logout()) location.assign('/');
    else setMsg({ ok: false, text: 'Không đăng xuất được, thử lại sau.' });
  }

  return (
    <form className="auth-card" onSubmit={onSave} noValidate>
      <div className="signup-who">
        <Avatar user={user} size={48} />
        <p>
          <strong>{user.displayName}</strong>
          {user.handle && <span className="muted"> @{user.handle}</span>}
          <br />
          <span className="muted">Đăng nhập bằng {user.providers.map((p) => PROVIDER_LABEL[p] ?? p).join(', ') || '—'}</span>
        </p>
      </div>
      <div className="field">
        <label htmlFor={nameId}>Tên hiển thị</label>
        <input id={nameId} name="displayName" autoComplete="nickname" maxLength={40} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={handleId}>Handle (tuỳ chọn)</label>
        <div className="input-prefix">
          <span aria-hidden="true">@</span>
          <input
            id={handleId}
            name="handle"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={21}
            aria-describedby={`${handleId}-hint`}
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
          />
        </div>
        <p id={`${handleId}-hint`} className="hint">3–20 ký tự: chữ thường không dấu, số, dấu gạch dưới. Để trống để bỏ handle.</p>
      </div>
      <p className={msg?.ok === false ? 'error' : 'hint'} role="status" aria-live="polite">{msg?.text ?? ''}</p>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>
          {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
        </button>
        <button type="button" className="btn" onClick={onLogout}>Đăng xuất</button>
      </div>
    </form>
  );
}
