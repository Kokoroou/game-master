import { useEffect, useId, useState } from 'react';
import { fmt, INTL_TAG, localePath, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { apiKeys } from '../i18n/apiKeys';
import { createApiKey, keyErrorText, listApiKeys, MAX_API_KEYS, MAX_KEY_NAME, revokeApiKey, type ApiKey } from '../lib/apiKeys';
import { fetchMe, loginHref } from '../lib/auth';

type View = 'loading' | 'anonymous' | 'unavailable' | 'ready' | { error: string };

/** Trang /account/api-keys: liệt kê, tạo, thu hồi khoá API của người đang đăng nhập. */
export default function ApiKeysApp({ locale = 'vi' }: { locale?: Locale }) {
  const t = apiKeys[locale];
  const a = account[locale];
  const [view, setView] = useState<View>('loading');
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [name, setName] = useState('');
  // Khoá đầy đủ chỉ nằm trong state của trang: không ghi vào storage, URL hay log.
  const [fresh, setFresh] = useState<{ name: string; id: string; key: string } | null>(null);
  const [copyNote, setCopyNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const nameId = useId();

  async function reload() {
    const r = await listApiKeys();
    if (r.ok) {
      setKeys(r.data);
      setView('ready');
    } else if (r.status === 401) setView('anonymous');
    else setView({ error: keyErrorText(r, locale) });
  }

  useEffect(() => {
    void fetchMe().then((s) => {
      if (s.status === 'signed-in') void reload();
      else setView(s.status === 'anonymous' ? 'anonymous' : 'unavailable');
    });
    // Trang quay lại từ bộ đệm lui/tới giữ nguyên state: bỏ khoá ngay khi rời trang.
    const forget = () => setFresh(null);
    window.addEventListener('pagehide', forget);
    return () => window.removeEventListener('pagehide', forget);
  }, []);

  if (view === 'loading') return <p className="muted" role="status">{a.loading}</p>;
  if (view === 'unavailable') return <p className="error">{a.serverDown}</p>;
  if (view === 'anonymous') {
    return (
      <div className="auth-card">
        <p>{a.notSignedIn}</p>
        <a className="btn btn-primary" href={loginHref(localePath(locale, '/account/api-keys'), locale)}>{a.signIn}</a>
      </div>
    );
  }
  if (typeof view === 'object') {
    return (
      <div className="auth-card">
        <p className="error" role="alert">{view.error}</p>
        <button type="button" className="btn" onClick={() => { setView('loading'); void reload(); }}>{t.retry}</button>
      </div>
    );
  }

  const full = keys.length >= MAX_API_KEYS;
  const trimmed = name.trim();

  async function onCreate(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!trimmed || full || creating || fresh) return;
    setCreating(true);
    setMsg(null);
    setCopyNote('');
    const r = await createApiKey(trimmed);
    setCreating(false);
    if (r.ok) {
      const { apiKey, key } = r.data;
      setFresh({ id: apiKey.id, name: apiKey.name, key });
      setKeys((list) => [apiKey, ...list]);
      setName('');
      return;
    }
    if (r.status === 401) return setView('anonymous');
    setMsg({ ok: false, text: keyErrorText(r, locale) });
    // Tab khác có thể đã tạo khoá: lấy lại danh sách cho đúng.
    if (r.status === 409) await reload();
  }

  async function onRevoke(k: ApiKey) {
    if (!window.confirm(fmt(t.confirmRevoke, { name: k.name, hint: k.hint }))) return;
    setRevoking(k.id);
    setMsg(null);
    const r = await revokeApiKey(k.id);
    setRevoking(null);
    if (!r.ok && r.status === 401) return setView('anonymous');
    if (!r.ok && r.status !== 404) return setMsg({ ok: false, text: keyErrorText(r, locale) });
    setKeys((list) => list.filter((x) => x.id !== k.id));
    setFresh((f) => (f?.id === k.id ? null : f));
    setMsg(r.ok ? { ok: true, text: fmt(t.revoked, { name: k.name }) } : { ok: false, text: keyErrorText(r, locale) });
  }

  async function onCopy(key: string) {
    try {
      await navigator.clipboard.writeText(key);
      setCopyNote(t.copied);
    } catch {
      setCopyNote(t.copyFailed);
    }
  }

  return (
    <>
      {fresh && (
        <section className="auth-card key-new" aria-labelledby="new-key-title">
          <h2 id="new-key-title">{fmt(t.newHeading, { name: fresh.name })}</h2>
          <p>{t.newWarning}</p>
          <code className="key-value" translate="no">{fresh.key}</code>
          <p className="hint" role="status" aria-live="polite">{copyNote}</p>
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={() => void onCopy(fresh.key)}>{t.copy}</button>
            <button type="button" className="btn" onClick={() => { setFresh(null); setCopyNote(''); }}>{t.done}</button>
          </div>
        </section>
      )}

      <section aria-labelledby="key-list-title">
        <h2 id="key-list-title" className="section-title">{fmt(t.listHeading, { n: keys.length, max: MAX_API_KEYS })}</h2>
        {keys.length === 0 ? (
          <p className="muted">{t.empty}</p>
        ) : (
          <ul className="key-list">
            {keys.map((k) => (
              <li key={k.id}>
                <div>
                  <strong>{k.name}</strong>
                  <span className="muted">{fmt(t.keyMeta, { hint: k.hint, date: new Date(k.createdAt).toLocaleDateString(INTL_TAG[locale]) })}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label={fmt(t.revokeNamed, { name: k.name })}
                  disabled={revoking !== null}
                  onClick={() => void onRevoke(k)}
                >
                  {revoking === k.id ? t.revoking : t.revoke}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className={msg?.ok === false ? 'error' : 'hint'} role="status" aria-live="polite">{msg?.text ?? ''}</p>

      <form className="auth-card" onSubmit={onCreate} noValidate>
        <div className="field">
          <label htmlFor={nameId}>{t.nameLabel}</label>
          <input
            id={nameId}
            name="keyName"
            autoComplete="off"
            maxLength={MAX_KEY_NAME}
            aria-describedby={`${nameId}-hint`}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <p id={`${nameId}-hint`} className="hint">{full ? fmt(t.limit, { max: MAX_API_KEYS }) : t.nameHint}</p>
        </div>
        <button type="submit" className="btn btn-primary" disabled={creating || full || fresh !== null || !trimmed}>
          {creating ? t.creating : t.create}
        </button>
      </form>
    </>
  );
}
