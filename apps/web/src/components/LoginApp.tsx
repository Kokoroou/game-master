import { useEffect, useId, useRef, useState } from 'react';
import {
  AUTH_ERROR_TEXT,
  cancelSignup,
  checkHandle,
  fetchMe,
  fetchMethods,
  fetchSignup,
  providerLoginHref,
  safeNext,
  submitSignup,
  type AuthMethod,
  type PendingSignup,
} from '../lib/auth';
import { Avatar } from './AuthStatus';

type View =
  | { kind: 'loading' }
  | { kind: 'login'; methods: AuthMethod[] | null }
  | { kind: 'signup'; signup: PendingSignup }
  | { kind: 'signup-expired'; methods: AuthMethod[] | null };

/** Trang /login: đăng nhập (Google; email sẽ thêm sau) và bước tạo tài khoản khi đăng nhập lần đầu. */
export default function LoginApp() {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [next, setNext] = useState('/play');
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const n = safeNext(q.get('next'));
    setNext(n);
    const err = q.get('auth_error');
    if (err) setAuthError(AUTH_ERROR_TEXT[err] ?? 'Đăng nhập không thành công. Hãy thử lại.');
    void (async () => {
      if (q.get('step') === 'signup') {
        const signup = await fetchSignup();
        setView(signup ? { kind: 'signup', signup } : { kind: 'signup-expired', methods: await fetchMethods() });
        return;
      }
      const me = await fetchMe();
      if (me.status === 'signed-in') {
        location.replace(n);
        return;
      }
      setView({ kind: 'login', methods: await fetchMethods() });
    })();
  }, []);

  if (view.kind === 'loading') {
    return (
      <div className="auth-card" aria-busy="true">
        <h1>Đăng nhập</h1>
        <p className="muted" role="status">Đang tải…</p>
      </div>
    );
  }

  if (view.kind === 'signup') return <SignupForm signup={view.signup} />;

  return (
    <div className="auth-card">
      <h1>{view.kind === 'signup-expired' ? 'Hết hạn tạo tài khoản' : 'Đăng nhập'}</h1>
      <p className="muted">
        {view.kind === 'signup-expired'
          ? 'Bước tạo tài khoản chỉ giữ 30 phút. Hãy đăng nhập lại để tiếp tục.'
          : 'Đăng nhập để chơi với bot và với người, lưu ván và có xếp hạng. Lần đầu đăng nhập, bạn sẽ tạo tài khoản người chơi.'}
      </p>
      {authError && (
        <p className="error" role="alert">
          {authError}
        </p>
      )}
      <LoginButtons methods={view.methods} next={next} />
    </div>
  );
}

function LoginButtons({ methods, next }: { methods: AuthMethod[] | null; next: string }) {
  const google = methods?.find((m) => m.id === 'google');
  return (
    <div className="login-methods">
      {google ? (
        <a className="btn btn-lg btn-google" href={providerLoginHref('google', next)}>
          <GoogleLogo />
          Đăng nhập bằng Google
        </a>
      ) : (
        <>
          <button type="button" className="btn btn-lg btn-google" aria-disabled="true" aria-describedby="login-unavailable" onClick={(e) => e.preventDefault()}>
            <GoogleLogo />
            Đăng nhập bằng Google
          </button>
          <p id="login-unavailable" className="hint" role="status">
            {methods === null ? 'Máy chủ đăng nhập tạm chưa dùng được. Hãy thử lại sau.' : 'Đăng nhập bằng Google chưa được cấu hình.'}
          </p>
        </>
      )}
      {/* Chỗ cho đăng nhập bằng email (magic link qua Resend) khi API trả method kind "email". */}
      <p className="login-divider"><span>hoặc</span></p>
      <p className="hint">Đăng nhập bằng email: sắp có.</p>
    </div>
  );
}

function SignupForm({ signup }: { signup: PendingSignup }) {
  const [displayName, setDisplayName] = useState(signup.displayName);
  const [handle, setHandle] = useState(signup.suggestedHandle);
  const [handleMsg, setHandleMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<{ text: string; relogin: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const nameId = useId();
  const handleId = useId();
  const nameRef = useRef<HTMLInputElement>(null);

  // Kiểm handle sau khi ngừng gõ 400 ms.
  useEffect(() => {
    const h = handle.trim();
    if (!h) {
      setHandleMsg(null);
      return;
    }
    const t = setTimeout(async () => {
      const r = await checkHandle(h);
      if (r) setHandleMsg(r.available ? { ok: true, text: 'Handle còn trống.' } : { ok: false, text: r.message ?? 'Không dùng được handle này.' });
    }, 400);
    return () => clearTimeout(t);
  }, [handle]);

  async function onSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (!displayName.trim()) {
      setError({ text: 'Hãy nhập tên hiển thị.', relogin: false });
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    const r = await submitSignup({ displayName, handle });
    if (r.ok) {
      location.assign(safeNext(r.data.next));
      return;
    }
    setBusy(false);
    setError({ text: r.message, relogin: r.code === 'no_pending_signup' || r.code === 'already_registered' });
  }

  async function onCancel() {
    await cancelSignup();
    location.assign('/');
  }

  return (
    <form className="auth-card" onSubmit={onSubmit} noValidate>
      <h1>Tạo tài khoản người chơi</h1>
      <div className="signup-who">
        <Avatar user={signup} size={40} />
        <p>
          Đã xác thực với Google{signup.email ? <> là <strong>{signup.email}</strong></> : ''}. Chọn tên để người chơi khác thấy.
        </p>
      </div>
      <div className="field">
        <label htmlFor={nameId}>Tên hiển thị</label>
        <input
          ref={nameRef}
          id={nameId}
          name="displayName"
          autoComplete="nickname"
          maxLength={40}
          required
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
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
            aria-describedby={`${handleId}-hint ${handleId}-msg`}
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
          />
        </div>
        <p id={`${handleId}-hint`} className="hint">Tên duy nhất 3–20 ký tự: chữ thường không dấu, số, dấu gạch dưới. Để trống nếu chưa cần.</p>
        <p id={`${handleId}-msg`} className={handleMsg?.ok === false ? 'error' : 'hint'} aria-live="polite">
          {handleMsg?.text ?? ''}
        </p>
      </div>
      {error && (
        <p className="error" role="alert">
          {error.text}
          {error.relogin && <> <a href="/login">Đăng nhập lại</a></>}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Đang tạo…' : 'Tạo tài khoản'}
        </button>
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>
          Huỷ
        </button>
      </div>
      <p className="hint">Bạn có thể đổi tên hiển thị và handle sau trong trang Tài khoản.</p>
    </form>
  );
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
