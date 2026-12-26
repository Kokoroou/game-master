import { useEffect, useId, useRef, useState } from 'react';
import { fmt, INTL_TAG, localePath, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { apiKeys } from '../i18n/apiKeys';
import { createApiKey, keyErrorText, listApiKeys, MAX_API_KEYS, MAX_KEY_NAME, renameApiKey, revokeApiKey, type ApiKey } from '../lib/apiKeys';
import { fetchMe, loginHref } from '../lib/auth';
import ApiUsagePanel from './ApiUsagePanel';
import IconButton from './ui/IconButton';
import Icon from './ui/Icon';

type View = 'loading' | 'anonymous' | 'unavailable' | 'ready' | { error: string };

/** Trang /account/api-keys: khoá API, mức dùng và phiên ván của người đang đăng nhập. */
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
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // Đóng ô đổi tên thì trả tiêu điểm về nút "Đổi tên" của khoá đó.
  const focusBack = useRef<string | null>(null);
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
      <div className="card auth-card">
        <p>{a.notSignedIn}</p>
        <a className="btn btn-primary" href={loginHref(localePath(locale, '/account/api-keys'), locale)}>{a.signIn}</a>
      </div>
    );
  }
  if (typeof view === 'object') {
    return (
      <div className="card auth-card">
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

  function closeRename(id: string) {
    focusBack.current = id;
    setEditing(null);
  }

  async function onRename(e: React.SyntheticEvent<HTMLFormElement>, k: ApiKey) {
    e.preventDefault();
    const next = editing?.name.trim();
    if (!next || saving) return;
    if (next === k.name) return closeRename(k.id);
    setSaving(true);
    setMsg(null);
    const r = await renameApiKey(k.id, next);
    setSaving(false);
    if (r.ok) {
      setKeys((list) => list.map((x) => (x.id === k.id ? r.data : x)));
      setFresh((f) => (f?.id === k.id ? { ...f, name: r.data.name } : f));
      setMsg({ ok: true, text: fmt(t.renamed, { name: r.data.name }) });
      return closeRename(k.id);
    }
    if (r.status === 401) return setView('anonymous');
    setMsg({ ok: false, text: keyErrorText(r, locale) });
    // Khoá đã bị thu hồi ở nơi khác.
    if (r.status === 404) {
      setEditing(null);
      await reload();
    }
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
        <section className="card auth-card key-new" aria-labelledby="new-key-title">
          <h2 id="new-key-title">{fmt(t.newHeading, { name: fresh.name })}</h2>
          <p>{t.newWarning}</p>
          <code className="key-value" translate="no">{fresh.key}</code>
          <p className="hint" role="status" aria-live="polite">{copyNote}</p>
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={() => void onCopy(fresh.key)}><Icon name="copy" size={18} />{t.copy}</button>
            <button type="button" className="btn" onClick={() => { setFresh(null); setCopyNote(''); }}>{t.done}</button>
          </div>
        </section>
      )}

      <ApiUsagePanel locale={locale} onSignedOut={() => setView('anonymous')}>
        <section className="card card-pad keys-card" aria-labelledby="key-list-title">
          <h2 id="key-list-title">{fmt(t.listHeading, { n: keys.length, max: MAX_API_KEYS })}</h2>
          {keys.length === 0 ? (
            <p className="muted">{t.empty}</p>
          ) : (
            // Màn hẹp xếp mỗi khoá thành khối; `role` giữ nghĩa bảng khi đổi `display`.
            <table className="data-table key-table" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">{t.nameLabel}</th>
                  <th scope="col" role="columnheader">{t.colHint}</th>
                  <th scope="col" role="columnheader">{t.colCreated}</th>
                  <th scope="col" role="columnheader">{t.lastUsed}</th>
                  <th scope="col" role="columnheader"><span className="sr-only">{t.colActions}</span></th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {keys.map((k) => (
                  <tr key={k.id} role="row">
                    {editing?.id === k.id ? (
                      <td colSpan={5} role="cell">
                        <form className="field" onSubmit={(e) => void onRename(e, k)} noValidate>
                          <label htmlFor={`${nameId}-rename`}>{fmt(t.renameLabel, { name: k.name })}</label>
                          <input
                            id={`${nameId}-rename`}
                            autoFocus
                            autoComplete="off"
                            maxLength={MAX_KEY_NAME}
                            value={editing.name}
                            onChange={(e) => setEditing({ id: k.id, name: e.target.value })}
                            onKeyDown={(e) => { if (e.key === 'Escape') closeRename(k.id); }}
                          />
                          <div className="key-actions">
                            <button type="submit" className="btn btn-sm btn-primary" disabled={saving || !editing.name.trim()}>
                              {saving ? t.saving : t.save}
                            </button>
                            <button type="button" className="btn btn-sm" disabled={saving} onClick={() => closeRename(k.id)}>{t.cancel}</button>
                          </div>
                        </form>
                      </td>
                    ) : (
                      <>
                        <th scope="row" role="rowheader">{k.name}</th>
                        <td role="cell"><span className="cell-label">{t.colHint} </span><code translate="no">{k.hint}</code></td>
                        <td role="cell"><span className="cell-label">{t.colCreated} </span>{new Date(k.createdAt).toLocaleDateString(INTL_TAG[locale])}</td>
                        <td role="cell">
                          <span className="cell-label">{t.lastUsed} </span>
                          <span>
                            {k.lastUsedAt === null
                              ? t.neverUsed
                              : new Date(k.lastUsedAt).toLocaleString(INTL_TAG[locale], { dateStyle: 'short', timeStyle: 'short' })}
                          </span>
                        </td>
                        <td role="cell">
                          <div className="key-actions">
                            <IconButton
                              icon="edit"
                              size="sm"
                              label={fmt(t.renameNamed, { name: k.name })}
                              disabled={saving || revoking !== null}
                              ref={(el: HTMLButtonElement | null) => {
                                if (el && focusBack.current === k.id) {
                                  focusBack.current = null;
                                  el.focus();
                                }
                              }}
                              onClick={() => setEditing({ id: k.id, name: k.name })}
                            />
                            <IconButton
                              icon="trash"
                              size="sm"
                              variant="danger"
                              label={revoking === k.id ? t.revoking : fmt(t.revokeNamed, { name: k.name })}
                              disabled={revoking !== null}
                              onClick={() => void onRevoke(k)}
                            />
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {keys.length > 0 && <p className="hint">{t.lastUsedNote}</p>}

          <p className={msg?.ok === false ? 'error' : 'hint'} role="status" aria-live="polite">{msg?.text ?? ''}</p>

          <form className="key-create" onSubmit={onCreate} noValidate>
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
            </div>
            <button type="submit" className="btn btn-primary" disabled={creating || full || fresh !== null || !trimmed}>
              <Icon name="plus" size={18} />
              {creating ? t.creating : t.create}
            </button>
            <p id={`${nameId}-hint`} className="hint">{full ? fmt(t.limit, { max: MAX_API_KEYS }) : t.nameHint}</p>
          </form>
        </section>
      </ApiUsagePanel>
    </>
  );
}
