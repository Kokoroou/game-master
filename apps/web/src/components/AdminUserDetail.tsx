/** Chi tiết một người chơi: thông tin, khoá / mở khoá, xoá hẳn (đủ 30 ngày sau khi khoá), API, ván và nhật ký. */
import { useCallback, useEffect, useId, useState } from 'react';
import { LEVELS } from '../engine/bots';
import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminApi } from '../i18n/adminApi';
import { adminHistory } from '../i18n/adminHistory';
import { banWait, type UserDetail } from '../lib/admin';
import { FEATURES } from '../lib/features';
import { ActionName, BanWait, GameName, useAdminL } from './adminCommon';
import AdminHistory from './AdminHistory';
import { UserApi } from './ApiPanel';
import { Avatar } from './AuthStatus';
import ConfirmDelete from './ConfirmDelete';
import Icon from './ui/Icon';
import StatusIcon from './ui/StatusIcon';

type Dict = (typeof account)[Locale];

function seatLabel(seat: { userId: string | null; botLevel: number | null }, userId: string, t: Dict): string {
  if (seat.botLevel !== null) return fmt(t.botPrefix, { level: t.levels[LEVELS[seat.botLevel] ?? 'random'] ?? seat.botLevel });
  if (seat.userId === userId) return t.seatThis;
  return seat.userId ? t.seatOther : t.seatGuest;
}

function outcome(g: UserDetail['recentGames'][number], userId: string, t: Dict): string {
  const seatIdx = g.seats?.findIndex((s) => s.userId === userId) ?? -1;
  const ret = g.result?.returns;
  if (seatIdx < 0 || !ret || ret[seatIdx] === undefined) return '—';
  const mine = ret[seatIdx]!;
  const best = Math.max(...ret);
  if (mine < best) return t.lose;
  return ret.filter((r) => r === best).length > 1 ? t.draw : t.win;
}

export default function AdminUserDetail({ locale, userId, onBack }: { locale: Locale; userId: string; onBack: () => void }) {
  const { t, api, time, game, action, errorText, userErrorText } = useAdminL(locale);
  const [showApi, setShowApi] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [data, setData] = useState<UserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const reasonId = useId();
  const base = `/api/admin/users/${encodeURIComponent(userId)}`;

  const load = useCallback(() => {
    api<UserDetail>(base)
      .then(setData)
      .catch((e: unknown) => setError(errorText(e)));
  }, [base]);
  useEffect(load, [load]);

  async function change(run: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await run();
    } catch (e) {
      setError(userErrorText(e));
      // Lỗi thường do nơi khác vừa đổi tài khoản này (đã khoá, đã mở, chưa đủ 30 ngày): vẽ lại theo máy chủ.
      load();
    } finally {
      setBusy(false);
    }
  }

  const ban = (name: string) => {
    if (!window.confirm(fmt(t.confirmBan, { name }))) return;
    void change(async () => {
      const r = await api<{ revokedSessions: number }>(`${base}/ban`, { method: 'POST', body: { reason: reason.trim() || undefined } });
      setNotice(fmt(t.banned, { n: r.revokedSessions }));
      setReason('');
      load();
    });
  };
  const unban = () =>
    void change(async () => {
      await api(`${base}/unban`, { method: 'POST', body: {} });
      setNotice(t.unbanned);
      load();
    });
  const remove = (confirm: string) =>
    void change(async () => {
      await api(base, { method: 'DELETE', body: { confirm } });
      setData(null);
      setDeleted(true);
      setNotice(t.userDeleted);
    });

  const now = Date.now();
  const user = data?.user;
  return (
    <div className="admin-stack">
      <p className="btn-row">
        <button type="button" className="btn btn-sm" onClick={onBack}><Icon name="arrowLeft" size={18} /> {t.backToList}</button>
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <p role="status" className="admin-notice">{notice}</p>
      {!data && !error && !deleted && <p role="status">{t.loading}</p>}
      {data && user && (
        <>
          <div className="admin-columns">
            <section className="card card-pad" aria-labelledby="user-title">
              <div className="admin-card-head">
                <span className="admin-named">
                  <Avatar user={user} size={44} />
                  <h2 id="user-title">{user.displayName}</h2>
                </span>
                {user.ban ? <StatusIcon icon="lock" tone="danger" label={t.bannedUsers} /> : user.isAdmin ? <StatusIcon icon="shield" tone="accent" label={t.adminRole} /> : <StatusIcon icon="user" tone="ok" label={t.statusActive} />}
              </div>
              <dl className="admin-facts">
                <dt>{t.id}</dt>
                <dd><code>{user.id}</code></dd>
                <dt>{t.accounts}</dt>
                <dd>{user.accounts.map((a) => `${a.provider}: ${a.email ?? '—'}${a.emailVerified ? '' : t.unverified}`).join('; ') || '—'}</dd>
                <dt>{t.createdAt}</dt>
                <dd>{time(user.createdAt)}</dd>
                <dt>{t.colLastActive}</dt>
                <dd>{time(user.lastActiveAt)}</dd>
                <dt>{t.activeSessions}</dt>
                <dd>{user.activeSessions}</dd>
                <dt>{t.colGames}</dt>
                <dd>{fmt(t.gamesVerified, { n: user.gamesCount, v: user.verifiedGamesCount })}</dd>
                {FEATURES.ranking && (
                  <>
                    <dt>{t.colRating}</dt>
                    <dd>{user.ratings.length ? user.ratings.map((r) => fmt(t.ratingGames, { label: game(r.gameId), score: r.score, n: r.gamesPlayed })).join('; ') : '—'}</dd>
                  </>
                )}
                <dt>{t.colStatus}</dt>
                <dd>
                  {user.ban
                    ? fmt(t.bannedSince, { time: time(user.ban.at) }) + (user.ban.reason ? fmt(t.banReason, { reason: user.ban.reason }) : '')
                    : user.isAdmin ? t.adminRole : t.statusActive}
                </dd>
              </dl>
            </section>

            {user.ban ? (
              <section className="card card-pad" aria-labelledby="delete-user-title">
                <div className="admin-card-head">
                  <h3 id="delete-user-title">{t.deleteHeading}</h3>
                  <BanWait ban={user.ban} now={now} locale={locale} />
                </div>
                {!user.isAdmin && (banWait(user.ban, now).ready ? (
                  <>
                    <p>{t.adminDeleteIntro}</p>
                    <ConfirmDelete locale={locale} name={user.displayName} busy={busy} onDelete={remove} />
                  </>
                ) : (
                  <p>{fmt(t.deletableFrom, { time: time(user.ban.deletableAt) })}</p>
                ))}
                <button type="button" className="btn" disabled={busy} onClick={unban}><Icon name="unlock" size={18} /> {t.unban}</button>
              </section>
            ) : (
              !user.isAdmin && (
                <section className="card card-pad" aria-labelledby="ban-user-title">
                  <h3 id="ban-user-title">{t.ban}</h3>
                  <form
                    className="admin-filters"
                    onSubmit={(e) => {
                      e.preventDefault();
                      ban(user.displayName);
                    }}
                  >
                    <div className="field">
                      <label htmlFor={reasonId}>{t.banReasonLabel}</label>
                      <input id={reasonId} value={reason} maxLength={500} autoComplete="off" onChange={(e) => setReason(e.target.value)} />
                    </div>
                    <button type="submit" className="btn btn-danger" disabled={busy}><Icon name="lock" size={18} /> {t.ban}</button>
                  </form>
                </section>
              )
            )}
          </div>

          <div className="btn-row">
            <button type="button" className="btn" aria-expanded={showApi} onClick={() => setShowApi((v) => !v)}>
              <Icon name="key" size={18} /> {adminApi[locale].userApi} <Icon name={showApi ? 'chevronUp' : 'chevronDown'} size={16} />
            </button>
            <button type="button" className="btn" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
              <Icon name="clock" size={18} /> {adminHistory[locale].toggle} <Icon name={showHistory ? 'chevronUp' : 'chevronDown'} size={16} />
            </button>
          </div>
          {showApi && <UserApi locale={locale} userId={userId} />}
          {showHistory && <AdminHistory locale={locale} userId={userId} userName={user.displayName} onDeleted={load} />}

          <section className="card card-pad">
            <h3>{t.recentGames}</h3>
            {data.recentGames.length === 0 ? (
              <p>{t.noGames}</p>
            ) : (
              <div className="table-scroll" tabIndex={0} role="region" aria-label={t.recentGames}>
                <table className="data-table admin-table">
                  <thead>
                    <tr>
                      <th scope="col">{t.colGame}</th>
                      <th scope="col">{t.colTime}</th>
                      <th scope="col">{t.colSeats}</th>
                      <th scope="col">{t.colResult}</th>
                      <th scope="col">{t.colVerified}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentGames.map((g) => (
                      <tr key={g.id}>
                        <td><GameName id={g.gameId} name={game(g.gameId)} /></td>
                        <td>{time(g.createdAt)}</td>
                        <td>{g.seats ? g.seats.map((s) => seatLabel(s, userId, t)).join(' · ') : fmt(t.nPlayers, { n: g.players })}</td>
                        <td>{outcome(g, userId, t)}</td>
                        <td>{g.verified ? <StatusIcon icon="check" tone="ok" label={t.yes} /> : <StatusIcon icon="minus" label={t.no} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="hint">{t.gamesNote}</p>
          </section>

          {data.recentMatches.length > 0 && (
            <section className="card card-pad">
              <h3>{t.recentMatches}</h3>
              <ul className="admin-rows">
                {data.recentMatches.map((m) => (
                  <li key={m.id}>
                    <GameName id={m.gameId} name={game(m.gameId)} />
                    <span>{fmt(t.matchSeat, { players: m.players, seat: m.seat + 1 })}</span>
                    <span className="badge">{m.status === 'finished' ? t.matchFinished : m.status === 'active' ? t.matchActive : t.matchWaiting}</span>
                    <span className="muted">{time(m.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.audit.length > 0 && (
            <section className="card card-pad">
              <h3>{t.auditForUser}</h3>
              <ul className="admin-rows">
                {data.audit.map((a) => (
                  <li key={a.id}>
                    <ActionName action={a.action} name={action(a.action)} />
                    <span>{a.adminEmail}</span>
                    <span className="muted">{time(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
