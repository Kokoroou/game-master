/** Lịch sử 7 ngày của một người trên trang quản trị: danh sách, xem lại, xoá (hỏi lại, ghi nhật ký ở server). */
import { useCallback, useEffect, useState } from 'react';
import { isGameId } from '../engine/specs';
import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminHistory } from '../i18n/adminHistory';
import { play } from '../i18n/play';
import { AdminApiError, adminFetch, formatTime, type AdminGame, type AdminGameDetail, type Page } from '../lib/admin';
import AdminPager from './AdminPager';
import AdminReplay, { seatNames } from './AdminReplay';
import { gameTitle } from './play/settings';
import GameBadge from './ui/GameBadge';
import Icon from './ui/Icon';
import IconButton from './ui/IconButton';

interface Props {
  userId: string;
  userName: string;
  locale: Locale;
  /** Gọi sau khi xoá, để tải lại số ván và nhật ký của người này. */
  onDeleted: () => void;
}

export default function AdminHistory({ userId, userName, locale, onDeleted }: Props) {
  const t = adminHistory[locale];
  const a = account[locale];
  const L = play[locale];
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<AdminGame> | null>(null);
  const [open, setOpen] = useState<AdminGameDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/api/admin/users/${encodeURIComponent(userId)}/games`;
  const fail = (e: unknown) => setError(e instanceof AdminApiError ? e.message : a.adminGenericError);

  const load = useCallback(() => {
    adminFetch<Page<AdminGame>>(`${base}?page=${page}&pageSize=20`, { locale })
      .then((d) => {
        // Xoá hết trang cuối thì lùi một trang.
        if (d.items.length === 0 && page > 1) setPage(page - 1);
        else setData(d);
      })
      .catch(fail);
  }, [base, page, locale]);
  useEffect(load, [load]);

  const title = (g: AdminGame) => `${isGameId(g.gameId) ? gameTitle(g.gameId, locale) : g.gameId}, ${formatTime(g.createdAt, locale)}`;
  const result = (g: AdminGame) => {
    if (!g.finished) return L.unfinished;
    return g.winner === null ? L.draw : fmt(t.winner, { name: seatNames(g, userName, locale)[g.winner] ?? String(g.winner + 1) });
  };

  async function view(g: AdminGame) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      setOpen(await adminFetch<AdminGameDetail>(`${base}/${encodeURIComponent(g.id)}`, { locale }));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove(g: AdminGame) {
    if (!window.confirm(fmt(t.confirmRemove, { name: title(g), user: userName }))) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await adminFetch(`${base}/${encodeURIComponent(g.id)}`, { method: 'DELETE', locale });
      setOpen(null);
      setNotice(t.removed);
      load();
      onDeleted();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  const deleteButton = (g: AdminGame) => (
    <IconButton size="sm" variant="danger" icon="trash" label={fmt(t.removeNamed, { name: title(g) })} disabled={busy} onClick={() => void remove(g)} />
  );

  return (
    <section className="card card-pad" aria-label={t.heading}>
      <h3>{t.heading}</h3>
      {error && <p className="error" role="alert">{error}</p>}
      <p role="status" className="admin-notice">{notice}</p>
      {open ? (
        <>
          <p className="btn-row">
            <button type="button" className="btn btn-sm" onClick={() => setOpen(null)}><Icon name="arrowLeft" size={18} /> {t.back}</button>
            {deleteButton(open)}
          </p>
          <p>
            <strong>{title(open)}</strong> · {seatNames(open, userName, locale).join(' · ')} · {result(open)}
          </p>
          <AdminReplay key={open.id} game={open} names={seatNames(open, userName, locale)} locale={locale} />
        </>
      ) : !data ? (
        !error && <p role="status">{a.loading}</p>
      ) : data.items.length === 0 ? (
        <p>{t.empty}</p>
      ) : (
        <>
          <ul className="admin-games">
            {data.items.map((g) => (
              <li key={g.id}>
                {isGameId(g.gameId) && <GameBadge gameId={g.gameId} size={36} />}
                <span className="admin-grow">
                  <strong>{title(g)}</strong> · {g.seats ? seatNames(g, userName, locale).join(' · ') : t.imported} · {result(g)} · {L.nMoves(g.moveCount)}
                </span>
                <span className="btn-row">
                  <IconButton size="sm" icon="eye" label={fmt(t.openNamed, { name: title(g) })} disabled={busy} onClick={() => void view(g)} />
                  {deleteButton(g)}
                </span>
              </li>
            ))}
          </ul>
          <AdminPager locale={locale} page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </section>
  );
}
