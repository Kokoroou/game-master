import { useEffect, useState } from 'react';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { leaveAfterSignOut } from '../lib/auth';
import ConfirmDelete from './ConfirmDelete';
import Icon from './ui/Icon';
import { deleteMyAccount, exportMyData, listSessions, myDataErrorText, signOutOtherSessions, signOutSession, type LoginSession } from '../lib/myData';

type Msg = { ok: boolean; text: string } | null;

/** Phần dưới trang /account: phiên đăng nhập, tải dữ liệu và xoá tài khoản. `onSignedOut` gọi khi máy chủ báo phiên này đã hết. */
export default function AccountData({
  locale,
  displayName,
  isAdmin,
  onSignedOut,
}: {
  locale: Locale;
  displayName: string;
  isAdmin: boolean;
  onSignedOut: () => void;
}) {
  const t = account[locale];
  const [sessions, setSessions] = useState<LoginSession[] | 'loading' | { error: string }>('loading');
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [exportMsg, setExportMsg] = useState<Msg>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState<string | null>(null);
  const [showDelete, setShowDelete] = useState(false);
  const when = (ms: number) => new Date(ms).toLocaleString(INTL_TAG[locale], { dateStyle: 'medium', timeStyle: 'short' });

  async function reload() {
    const r = await listSessions();
    if (r.ok) setSessions(r.data);
    else if (r.status === 401) onSignedOut();
    else setSessions({ error: myDataErrorText(r, locale) });
  }

  useEffect(() => {
    void reload();
  }, []);

  async function onSignOut(s: LoginSession) {
    if (!window.confirm(fmt(t.confirmSignOutSession, { date: when(s.createdAt) }))) return;
    setBusy(true);
    setMsg(null);
    const r = await signOutSession(s.id);
    setBusy(false);
    if (!r.ok && r.status === 401) return onSignedOut();
    // 404: phiên đã bị đăng xuất ở nơi khác, chỉ cần tải lại danh sách.
    setMsg(r.ok || r.status === 404 ? { ok: true, text: t.sessionSignedOut } : { ok: false, text: myDataErrorText(r, locale) });
    await reload();
  }

  async function onSignOutOthers() {
    if (!window.confirm(t.confirmSignOutOthers)) return;
    setBusy(true);
    setMsg(null);
    const r = await signOutOtherSessions();
    setBusy(false);
    if (!r.ok && r.status === 401) return onSignedOut();
    setMsg(r.ok ? { ok: true, text: t.othersSignedOut } : { ok: false, text: myDataErrorText(r, locale) });
    await reload();
  }

  async function onDownload() {
    setDownloading(true);
    setExportMsg(null);
    const r = await exportMyData();
    setDownloading(false);
    if (!r.ok) {
      if (r.status === 401) return onSignedOut();
      return setExportMsg({ ok: false, text: myDataErrorText(r, locale) });
    }
    const url = URL.createObjectURL(r.data.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = r.data.filename;
    a.click();
    // Thu hồi sau một nhịp: có trình duyệt đọc URL sau khi click trả về.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function onDelete(typed: string) {
    setDeleting(true);
    setDeleteMsg(null);
    const r = await deleteMyAccount(typed);
    if (r.ok) return leaveAfterSignOut(locale);
    setDeleting(false);
    if (r.status === 401) return onSignedOut();
    setDeleteMsg(myDataErrorText(r, locale));
  }

  return (
    <>
      <section className="card card-pad" aria-labelledby="sessions-title">
        <h2 id="sessions-title">{t.sessionsHeading}</h2>
        {sessions === 'loading' ? (
          <p className="muted" role="status">{t.loading}</p>
        ) : !Array.isArray(sessions) ? (
          <p className="error" role="alert">{sessions.error}</p>
        ) : (
          <>
            <ul className="key-list" aria-labelledby="sessions-title">
              {sessions.map((s) => (
                <li key={s.id}>
                  <div>
                    <strong>{fmt(t.sessionSince, { date: when(s.createdAt) })}</strong>
                    <span className="muted">{fmt(t.sessionExpires, { date: when(s.expiresAt) })}</span>
                  </div>
                  {s.current ? (
                    <span className="badge tone-ok">{t.thisSession}</span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={fmt(t.signOutSessionNamed, { date: when(s.createdAt) })}
                      disabled={busy}
                      onClick={() => void onSignOut(s)}
                    >
                      <Icon name="logout" size={18} />
                      {t.signOut}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {sessions.some((s) => !s.current) && (
              <div className="form-actions">
                <button type="button" className="btn" disabled={busy} onClick={() => void onSignOutOthers()}>{t.signOutOthers}</button>
              </div>
            )}
          </>
        )}
        <p className={msg?.ok === false ? 'error' : 'hint'} role="status" aria-live="polite">{msg?.text ?? ''}</p>
      </section>

      <section className="card card-pad" aria-labelledby="export-title">
        <h2 id="export-title">{t.exportHeading}</h2>
        <p className="hint">{t.exportIntro}</p>
        <div className="account-actions">
          <button type="button" className="btn" disabled={downloading} onClick={() => void onDownload()}>
            <Icon name="download" />
            {downloading ? t.exporting : t.exportButton}
          </button>
          {!isAdmin && (
            <button type="button" className="btn btn-danger" aria-expanded={showDelete} aria-controls="delete-panel" onClick={() => setShowDelete((v) => !v)}>
              <Icon name="trash" />
              {t.deleteHeading}
            </button>
          )}
        </div>
        <p className={exportMsg?.ok === false ? 'error' : 'hint'} role="status" aria-live="polite">{exportMsg?.text ?? ''}</p>
        {isAdmin ? (
          <p className="muted">{t.deleteAdminNote}</p>
        ) : (
          <div id="delete-panel" className="account-delete" hidden={!showDelete}>
            <p>{t.deleteIntro}</p>
            <ConfirmDelete locale={locale} name={displayName} busy={deleting} onDelete={(typed) => void onDelete(typed)} />
          </div>
        )}
        {deleteMsg && <p className="error" role="alert">{deleteMsg}</p>}
      </section>
    </>
  );
}
