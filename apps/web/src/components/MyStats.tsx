import { useEffect, useState } from 'react';
import { isGameId } from '../engine/specs';
import { fmt, type Locale } from '../i18n';
import { myStatsDict } from '../i18n/myStats';
import { play } from '../i18n/play';
import { ArchiveError, listArchive, type ArchivedGame } from '../lib/archive';
import { getMyStats, recentGames, type MyStats as Stats } from '../lib/myStats';
import { botsText, dateFmt, resultText, title } from './GameArchive';
import { gameTitle } from './play/settings';
import Donut, { Legend } from './ui/Donut';
import GameBadge from './ui/GameBadge';
import Icon, { type IconName } from './ui/Icon';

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
    const rate = decided ? `${Math.round((100 * wins) / decided)}%` : '—';
    const tiles: [IconName, string, number][] = [
      ['grid', t.games, stats.games],
      ['trophy', t.wins, wins],
      ['flag', t.losses, losses],
      ['minus', t.draws, draws],
    ];
    const outcomes = [
      { value: wins, color: 'win', label: t.wins },
      { value: draws, color: 'draw', label: t.draws },
      { value: losses, color: 'loss', label: t.losses },
    ] as const;
    return (
      <>
        <dl className="account-tiles">
          {tiles.map(([icon, label, value]) => (
            <div key={label} className="card">
              <dt>
                <Icon name={icon} size={16} />
                {label}
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
          <div className="card">
            <dt>{t.winRate}</dt>
            <dd>
              <Donut size={64} label={`${t.winRate} ${rate}. ${outcomes.map((o) => `${o.label} ${o.value}`).join(', ')}`} segments={outcomes.map(({ value, color }) => ({ value, color }))}>
                {rate}
              </Donut>
            </dd>
          </div>
        </dl>
        <div className="account-note">
          <Legend items={outcomes} />
          <p className="hint">{fmt(t.note, { verified: stats.verifiedGames })}</p>
        </div>
        <div className="card card-pad account-history">
          <table className="data-table">
            <caption className="sr-only">{t.byGame}</caption>
            <thead>
              <tr>
                <th scope="col">{t.game}</th>
                <th scope="col">{t.games}</th>
                <th scope="col">{t.record}</th>
              </tr>
            </thead>
            <tbody>
              {stats.byGame.map((g) => (
                <tr key={g.gameId}>
                  <th scope="row">
                    <span className="account-game">
                      {isGameId(g.gameId) && <GameBadge gameId={g.gameId} size={32} />}
                      {isGameId(g.gameId) ? gameTitle(g.gameId, locale) : g.gameId}
                    </span>
                  </th>
                  <td>{g.games}</td>
                  <td>{`${g.wins} / ${g.draws} / ${g.losses}`}</td>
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
        </div>
      </>
    );
  }

  return (
    <section aria-labelledby="stats-title">
      <h2 id="stats-title" className="sr-only">{t.heading}</h2>
      {body()}
    </section>
  );
}
