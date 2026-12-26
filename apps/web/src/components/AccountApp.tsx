import { useEffect, useId, useState } from 'react';
import { localePath, fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { apiKeys } from '../i18n/apiKeys';
import { apiErrorText, fetchMe, leaveAfterSignOut, loginHref, logout, updateProfile, type MeUser } from '../lib/auth';
import AccountData from './AccountData';
import Icon from './ui/Icon';
import { Avatar } from './AuthStatus';
import MyStats from './MyStats';

/** Trang /account: xem và sửa tên hiển thị, handle; đăng xuất; thống kê, phiên đăng nhập và tải dữ liệu. */
export default function AccountApp({ locale = 'vi' }: { locale?: Locale }) {
  const t = account[locale];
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

  if (user === 'loading') return <p className="muted" role="status">{t.loading}</p>;
  if (user === 'unavailable') return <p className="error">{t.serverDown}</p>;
  if (user === null) {
    return (
      <div className="card card-pad account-alone">
        <p>{t.notSignedIn}</p>
        <a className="btn btn-primary" href={loginHref(localePath(locale, '/account'), locale)}>{t.signIn}</a>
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
      setMsg({ ok: false, text: apiErrorText(r, locale) });
      return;
    }
    const next = { ...user, displayName: r.data.user.displayName, handle: r.data.user.handle ?? null };
    setUser(next);
    setDisplayName(next.displayName);
    setHandle(next.handle ?? '');
    setMsg({ ok: true, text: t.saved });
  }

  async function onLogout() {
    if (await logout()) leaveAfterSignOut(locale);
    else setMsg({ ok: false, text: t.signOutFailed });
  }

  return (
    <div className="account-grid">
      <section className="card card-pad account-profile" aria-labelledby="profile-title">
        <h2 id="profile-title">{t.profileHeading}</h2>
        <form onSubmit={onSave} noValidate>
          <div className="signup-who">
            <Avatar user={user} size={48} />
            <p>
              <strong>{user.displayName}</strong>
              {user.handle && <span className="muted"> @{user.handle}</span>}
              <br />
              <span className="muted">{fmt(t.signedInWith, { providers: user.providers.map((p) => t.providers[p] ?? p).join(', ') || '—' })}</span>
            </p>
          </div>
          <div className="field">
            <label htmlFor={nameId}>{t.displayName}</label>
            <input id={nameId} name="displayName" autoComplete="nickname" maxLength={40} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={handleId}>{t.handleOptional}</label>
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
            <p id={`${handleId}-hint`} className="hint">{t.handleHintAccount}</p>
          </div>
          <p className={msg?.ok === false ? 'error' : 'hint'} role="status" aria-live="polite">{msg?.text ?? ''}</p>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>
              <Icon name="check" />
              {busy ? t.saving : t.saveChanges}
            </button>
            <button type="button" className="btn" onClick={onLogout}>
              <Icon name="logout" />
              {t.signOut}
            </button>
          </div>
        </form>
        <a className="btn account-keys" href={localePath(locale, '/account/api-keys')}>
          <Icon name="key" />
          {apiKeys[locale].link}
        </a>
      </section>
      <div className="account-main">
        <MyStats userId={user.id} locale={locale} onSignedOut={() => setUser(null)} />
        <AccountData locale={locale} displayName={user.displayName} isAdmin={user.isAdmin === true} onSignedOut={() => setUser(null)} />
      </div>
    </div>
  );
}
