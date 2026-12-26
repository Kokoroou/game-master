import { useCallback, useEffect, useId, useState } from 'react';
import { fmt, localePath, type Locale } from '../../i18n';
import { online } from '../../i18n/online';
import { play } from '../../i18n/play';
import { GAME_IDS, SPECS, type GameId } from '../../engine/specs';
import type { GameParams } from '../../engine/EngineClient';
import type { MeUser } from '../../lib/auth';
import {
  createMatch,
  isAuthError,
  listMyMatches,
  matchErrorText,
  matchParams,
  ONLINE_GAMES,
  parseJoinInput,
  type MatchSummary,
} from '../../lib/matches';
import GameBadge from '../ui/GameBadge';
import Icon from '../ui/Icon';
import IconButton from '../ui/IconButton';
import IconChoice from './IconChoice';
import { GridIcon } from './icons';
import OnlineRoom from './OnlineRoom';
import PlayBar from './PlayBar';
import { gameTitle, ludoPresetDesc, ludoPresetLabel, MNK_PRESETS, variantLabel } from './settings';

/** Ván đang mở: id và (tuỳ chọn) mã mời lấy từ link. */
export interface RoomTarget {
  matchId: string;
  invite: string | null;
}

interface Props {
  user: MeUser;
  locale: Locale;
  /** Ván mở sẵn khi vào trang bằng link mời (`?match=&invite=`). */
  initial: RoomTarget | null;
  /** Nút chuyển chế độ (với bot / trực tuyến), hiện ở sảnh. */
  modeTabs: React.ReactNode;
}

/** Ghi trạng thái vào URL (không thêm lịch sử) để tải lại trang vẫn về đúng chỗ. */
function setUrl(locale: Locale, target: RoomTarget | null) {
  const q = new URLSearchParams();
  if (target) {
    q.set('match', target.matchId);
    if (target.invite) q.set('invite', target.invite);
  } else q.set('mode', 'online');
  history.replaceState(history.state, '', `${localePath(locale, '/play')}?${q.toString()}`);
}

/** Chế độ "Chơi với người" trực tuyến: sảnh (tạo ván, vào ván, ván của mình) hoặc một ván đang mở. */
export default function OnlineMatch({ user, locale, initial, modeTabs }: Props) {
  const [room, setRoom] = useState<RoomTarget | null>(initial);

  const open = useCallback(
    (t: RoomTarget | null) => {
      setUrl(locale, t);
      setRoom(t);
    },
    [locale],
  );

  if (room) {
    return (
      <OnlineRoom
        key={room.matchId}
        user={user}
        locale={locale}
        matchId={room.matchId}
        invite={room.invite}
        onJoined={() => setUrl(locale, { matchId: room.matchId, invite: null })}
        onLeave={() => open(null)}
      />
    );
  }
  return <OnlineLobby locale={locale} modeTabs={modeTabs} onOpen={open} />;
}

type MnkSize = keyof typeof MNK_PRESETS;

function OnlineLobby({ locale, modeTabs, onOpen }: { locale: Locale; modeTabs: React.ReactNode; onOpen: (t: RoomTarget) => void }) {
  const L = play[locale];
  const T = online[locale];
  const uid = useId();
  const games = GAME_IDS.filter((g) => ONLINE_GAMES.includes(g));
  const [gameId, setGameId] = useState<GameId>(games[0] ?? 'mnk');
  const [mnkSize, setMnkSize] = useState<MnkSize>('15x15');
  const [ludoPlayers, setLudoPlayers] = useState(2);
  const [ludoPreset, setLudoPreset] = useState('dan-gian');
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState<{ text: string; auth: boolean } | null>(null);
  const [joinText, setJoinText] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [list, setList] = useState<MatchSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setListError(null);
    const r = await listMyMatches();
    if (r.ok) setList(r.data);
    else setListError(matchErrorText(r, locale));
  }, [locale]);
  useEffect(() => {
    void loadList();
  }, [loadList]);

  const params: GameParams = gameId === 'ludo' ? { preset: ludoPreset } : { preset: MNK_PRESETS[mnkSize].preset };
  const players = gameId === 'ludo' ? ludoPlayers : 2;
  const { min, max } = SPECS[gameId].players;

  async function onCreate(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setCreateError(null);
    const r = await createMatch({ gameId, players, params });
    setBusy(false);
    if (r.ok) onOpen({ matchId: r.data.id, invite: null });
    else setCreateError({ text: matchErrorText(r, locale), auth: isAuthError(r) });
  }

  function onJoin(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const t = parseJoinInput(joinText);
    if (!t) {
      setJoinError(T.joinInvalid);
      return;
    }
    setJoinError(null);
    onOpen(t);
  }

  const summaryBadge = (m: MatchSummary) => {
    if (m.status === 'waiting') return { cls: 'is-waiting', text: fmt(T.seatedOf, { seated: m.seated, players: m.players }) };
    if (m.status === 'finished') return { cls: 'is-finished', text: T.finishedBadge };
    return m.yourTurn ? { cls: 'is-turn', text: T.yourTurnBadge } : { cls: 'is-wait', text: T.theirTurn };
  };

  return (
    <>
      <PlayBar title={T.title}>{modeTabs}</PlayBar>
      <div className="wrap online-lobby">
        <p className="muted online-intro">{T.intro}</p>

        <form className="card card-pad online-create" onSubmit={onCreate} noValidate aria-busy={busy || undefined}>
          <h2 className="online-h">{T.createTitle}</h2>
          <IconChoice
            legend={L.game}
            name={`${uid}-game`}
            value={gameId}
            onChange={setGameId}
            showValue
            look="soft"
            options={games.map((id) => ({ value: id, label: gameTitle(id, locale), icon: <GameBadge gameId={id} size={48} /> }))}
          />
          {gameId === 'mnk' ? (
            <IconChoice
              legend={L.boardSize}
              name={`${uid}-size`}
              value={mnkSize}
              onChange={setMnkSize}
              options={(Object.keys(MNK_PRESETS) as MnkSize[]).map((p) => ({ value: p, label: MNK_PRESETS[p].label, caption: MNK_PRESETS[p].label, icon: <GridIcon n={parseInt(p)} /> }))}
            />
          ) : (
            <>
              <IconChoice
                legend={L.playersLegend}
                name={`${uid}-players`}
                value={ludoPlayers}
                onChange={setLudoPlayers}
                options={[2, 3, 4].filter((n) => n >= min && n <= max).map((n) => ({ value: n, label: L.nPlayers(n), icon: <span className="opt-num">{n}</span> }))}
              />
              <div className="field setup-block setup-select">
                <label htmlFor={`${uid}-variant`}>{L.rules}</label>
                <select id={`${uid}-variant`} value={ludoPreset} aria-describedby={`${uid}-variant-desc`} onChange={(e) => setLudoPreset(e.target.value)}>
                  {Object.keys(SPECS.ludo.presets).map((name) => (
                    <option key={name} value={name}>
                      {ludoPresetLabel(name, locale)}
                    </option>
                  ))}
                </select>
                <p id={`${uid}-variant-desc`} className="hint">{ludoPresetDesc(ludoPreset, locale)}</p>
              </div>
            </>
          )}
          <div className="setup-go">
            <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
              <Icon name="plus" />
              {busy ? T.creating : T.create}
            </button>
          </div>
          {createError && (
            <p className="error" role="alert">
              {createError.text}{' '}
              {createError.auth && <a href={localePath(locale, '/login')}>{T.loginAgain}</a>}
            </p>
          )}
        </form>

        <form className="card card-pad online-join" onSubmit={onJoin} noValidate>
          <h2 className="online-h">{T.joinTitle}</h2>
          <div className="field">
            <label htmlFor={`${uid}-join`}>{T.joinLabel}</label>
            <div className="online-join-row">
              <input
                id={`${uid}-join`}
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={joinText}
                aria-invalid={joinError ? true : undefined}
                aria-describedby={`${uid}-join-hint`}
                onChange={(e) => setJoinText(e.target.value)}
              />
              <button type="submit" className="btn">{T.join}</button>
            </div>
            <p id={`${uid}-join-hint`} className={joinError ? 'error' : 'hint'}>{joinError ?? T.joinHint}</p>
          </div>
        </form>

        <section className="card card-pad online-mine" aria-labelledby={`${uid}-mine`}>
          <div className="online-mine-head">
            <h2 id={`${uid}-mine`} className="online-h">{T.myMatches}</h2>
            <IconButton size="sm" icon="refresh" label={T.refresh} onClick={() => void loadList()} />
          </div>
          {listError && <p className="error" role="alert">{listError}</p>}
          {!listError && list === null && <p className="muted" role="status">{T.loadingMatches}</p>}
          {list !== null && list.length === 0 && <p className="hint">{T.noMatches}</p>}
          {list !== null && list.length > 0 && (
            <ul className="online-list">
              {list.map((m) => {
                const known = (GAME_IDS as readonly string[]).includes(m.gameId);
                const title = known ? gameTitle(m.gameId as GameId, locale) : m.gameId;
                let variant = '';
                try {
                  variant = known ? variantLabel(m.gameId as GameId, matchParams(m), m.players, locale) : '';
                } catch {
                  variant = '';
                }
                const b = summaryBadge(m);
                return (
                  <li key={m.id}>
                    {known && <GameBadge gameId={m.gameId as GameId} size={36} />}
                    <span className="online-list-name">
                      <strong>{title}</strong>
                      {variant && <span className="muted"> · {variant}</span>}
                      <span className="muted"> · {fmt(T.movesCount, { n: m.moveCount })}</span>
                    </span>
                    <span className={`online-badge ${b.cls}`}>{b.text}</span>
                    <button type="button" className="btn btn-sm" onClick={() => onOpen({ matchId: m.id, invite: null })}>
                      {T.open}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
