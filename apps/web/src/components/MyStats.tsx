import { useEffect, useState } from 'react';
import { isGameId } from '../engine/specs';
import { fmt, type Locale } from '../i18n';
import { myStatsDict } from '../i18n/myStats';
import { play } from '../i18n/play';
import { ArchiveError, listArchive, type ArchivedGame } from '../lib/archive';
import { getMyStats, recentGames, type MyStats as Stats } from '../lib/myStats';
import { botsText, dateFmt, resultText, title } from './GameArchive';
import { gameTitle } from './play/settings';

type State = { stats: Stats; recent: ArchivedGame[]; days: number } | 'loading' | 'failed';

/** Phần thống kê trên trang /account. `onSignedOut` gọi khi máy chủ báo phiên này đã hết. */
export default function MyStats({ userId, locale, onSignedOut }: { userId: string; locale: Locale; onSignedOut: () => void }) {
  const t = myStatsDict[locale];
  const [state, setState] = useState<State>('loading');

  useEffect(() => {
    Promise.all([getMyStats(), listArchive()]).then(
      ([stats, r]) => setState({ stats, recent: recentGames(r.games), days: r.ttlDays }),
      (e: unknown) => {
        if (e instanceof ArchiveError && e.status === 401) onSignedOut();
        else setState('failed');
      },
    );
  }, [userId]);

  function body() {
    if (state === 'loading') return <p className="muted" role="status">…</p>;
    if (state === 'failed') return <p className="error" role="alert">{t.failed}</p>;
    const { stats, recent, days } = state;
    if (stats.games === 0 && recent.length === 0) return <p className="muted">{t.empty}</p>;
    const { wins, losses, draws } = stats.vsBot;
    const decided = wins + losses + draws;
    const tiles: [string, string | number][] = [
      [t.games, stats.games],
      [t.wins, wins],
      [t.losses, losses],
      [t.draws, draws],
      [t.winRate, decided ? `${Math.round((100 * wins) / decided)}%` : '—'],
    ];
    return (
      <>
        <p className="hint">{fmt(t.note, { verified: stats.verifiedGames })}</p>
        <dl className="usage-stats">
          {tiles.map(([label, value]) => (
            <div key={label} className="card">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <table className="data-table usage-table">
          <caption>{t.byGame}</caption>
          <thead>
            <tr>
              <th scope="col">{t.game}</th>
              <th scope="col">{t.games}</th>
              <th scope="col">{t.wins}</th>
              <th scope="col">{t.losses}</th>
              <th scope="col">{t.draws}</th>
            </tr>
          </thead>
          <tbody>
            {stats.byGame.map((g) => (
              <tr key={g.gameId}>
                <th scope="row">{isGameId(g.gameId) ? gameTitle(g.gameId, locale) : g.gameId}</th>
                <td>{g.games}</td>
                <td>{g.wins}</td>
                <td>{g.losses}</td>
                <td>{g.draws}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 id="recent-title">{fmt(t.recent, { days })}</h3>
        <ul className="key-list" aria-labelledby="recent-title">
          {recent.map((g) => (
            <li key={g.id}>
              <div>
                <strong>{title(g, locale)}</strong>
                <span className="muted">
                  {resultText(g, userId, play[locale])}
                  {botsText(g, locale)} · {dateFmt(locale).format(g.createdAt)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <section aria-labelledby="stats-title">
      <h2 id="stats-title" className="section-title">{t.heading}</h2>
      {body()}
    </section>
  );
}
