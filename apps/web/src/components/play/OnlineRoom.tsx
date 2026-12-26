import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from '../Board';
import Dice from '../Dice';
import LudoBoard, { type PieceOption } from '../LudoBoard';
import MoveHistory from './MoveHistory';
import Icon from '../ui/Icon';
import PlayBar from './PlayBar';
import SeatCards from './SeatCards';
import { gameTitle, variantLabel } from './settings';
import { createEngine, snapshotOf, type GameState, type Move } from '../../engine';
import type { SeatKind } from '../../engine/bots';
import { capitalize, capturedBetween, colorName, dieFace, finishedCounts, pieceRef, piecesPerPlayer, placeText } from '../../engine/ludo';
import { replayMatch, matchesServer, sameMove } from '../../engine/matchReplay';
import { boardOf, MARK, winLineOf } from '../../engine/mnk';
import { effectiveParams, isGameId, type GameId } from '../../engine/specs';
import { buildTurns, type Turn } from '../../engine/turns';
import { fmt, type Locale } from '../../i18n';
import { online } from '../../i18n/online';
import { play } from '../../i18n/play';
import { loginHref, type MeUser } from '../../lib/auth';
import {
  getMatch,
  inviteHref,
  isAuthError,
  isYourTurn,
  joinMatch,
  matchChanged,
  matchErrorText,
  matchParams,
  needsReload,
  pollDelay,
  sendMove,
  type Match,
  type MatchError,
} from '../../lib/matches';

interface Props {
  user: MeUser;
  locale: Locale;
  matchId: string;
  invite: string | null;
  onJoined: () => void;
  onLeave: () => void;
}

interface Synced {
  match: Match;
  states: GameState[];
  turns: Turn[];
}

type Input = { kind: 'place' } | { kind: 'roll'; move: Move } | { kind: 'pieces'; options: PieceOption[]; pass: Move | null } | { kind: 'pass'; move: Move };

const HUMANS = (n: number): SeatKind[] => new Array<SeatKind>(n).fill('human');

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

function useVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== 'hidden');
    on();
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

/** Một ván trực tuyến: tham gia bằng mã mời, chơi từng nước qua API, tự cập nhật bằng polling có backoff. */
export default function OnlineRoom({ user, locale, matchId, invite, onJoined, onLeave }: Props) {
  const L = play[locale];
  const T = online[locale];
  const engine = useMemo(() => createEngine(), []);
  useEffect(() => () => engine.cancel(), [engine]);

  const [synced, setSynced] = useState<Synced | null>(null);
  const syncedRef = useRef<Synced | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<{ text: string; auth: boolean } | null>(null);
  const [status, setStatus] = useState('');
  const [alertText, setAlertText] = useState('');
  const [pending, setPending] = useState<Move | 'join' | null>(null);
  const [input, setInput] = useState<Input | null>(null);
  const [ranked, setRanked] = useState(false);
  const [view, setView] = useState(0);
  const viewRef = useRef(0);
  viewRef.current = view;
  const [showHistory, setShowHistory] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [tick, setTick] = useState(0);
  const idle = useRef(0);
  const seq = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const rollBtn = useRef<HTMLButtonElement>(null);
  const visible = useVisible();

  const seatLabel = useCallback(
    (m: Match, seat: number): string => {
      if (seat === m.yourSeat) return T.you;
      return m.seats[seat]?.displayName ?? T.emptySeat;
    },
    [T],
  );
  const symbol = (g: string, seat: number) => (g === 'mnk' ? (MARK[seat] ?? '?') : capitalize(colorName(seat, locale)));

  /** Nhận một Match từ máy chủ: dựng lại State bằng engine (chỉ áp nước mới), báo lượt vừa xong của người khác. */
  const accept = useCallback(
    async (m: Match, mine = false) => {
      const cur = syncedRef.current;
      // Phản hồi cũ đến muộn (poll chồng với nước vừa đi): bỏ qua.
      if (cur && cur.match.id === m.id && m.moveCount < cur.match.moveCount) return;
      const my = ++seq.current;
      if (!isGameId(m.gameId)) {
        setLoadError(matchErrorText({ status: 422, code: 'unknown_game', message: '' }, locale));
        return;
      }
      const target = { gameId: m.gameId, params: matchParams(m), players: m.players, moves: m.moves };
      let { states } = await replayMatch(engine, target, cur?.states ?? null);
      if (!matchesServer(states[states.length - 1]!, m.state)) {
        states = (await replayMatch(engine, target, null)).states;
        if (!matchesServer(states[states.length - 1]!, m.state)) setStatus(T.outOfSync);
      }
      if (my !== seq.current) return;
      const gameId = m.gameId as GameId;
      const turns = buildTurns(gameId, states, cur?.match.id === m.id && cur.match.gameId === m.gameId ? cur.turns : [], locale);
      const next: Synced = { match: m, states, turns };
      const wasLatest = !cur || viewRef.current >= cur.states.length - 1;
      syncedRef.current = next;
      setSynced(next);
      if (wasLatest) setView(states.length - 1);
      if (!cur || cur.match.id !== m.id) return;
      // Thông báo: các lượt xong kể từ lần trước (của người khác, hoặc kết quả xúc xắc của chính mình).
      const fresh = turns.filter((t) => t.end > cur.states.length - 1);
      const text = fresh.map((t) => `${capitalize(`${seatLabel(m, t.seat)} (${symbol(gameId, t.seat)})`)} ${t.text}.`).join(' ');
      if (cur.match.status === 'waiting' && m.status === 'active') setStatus(T.joinedStatus);
      else if (text) setStatus(mine ? text : fmt(T.matchUpdated, { text }));
      if (m.status === 'finished' && cur.match.status !== 'finished') setAlertText(resultText(m));
    },
    [engine, locale, T, seatLabel],
  );

  function resultText(m: Match): string {
    if (m.result?.abandoned) return T.abandoned;
    const w = m.result?.winner ?? null;
    if (w === null) return m.gameId === 'mnk' ? T.draw : T.noWinner;
    if (w === m.yourSeat) return T.youWin;
    return fmt(T.winner, { who: capitalize(`${seatLabel(m, w)} (${symbol(m.gameId, w)})`) });
  }

  const fail = useCallback(
    (r: MatchError) => {
      const auth = isAuthError(r);
      setError({ text: matchErrorText(r, locale), auth });
      if (auth) setStopped(true);
    },
    [locale],
  );

  const refresh = useCallback(async () => {
    const r = await getMatch(matchId);
    if (!r.ok) {
      if (!syncedRef.current) setLoadError(matchErrorText(r, locale));
      if (isAuthError(r) || r.status === 404) {
        setStopped(true);
        if (syncedRef.current) fail(r);
      }
      return false;
    }
    const changed = matchChanged(syncedRef.current?.match ?? null, r.data);
    idle.current = changed ? 0 : idle.current + 1;
    try {
      await accept(r.data);
    } catch (e) {
      if (!isAbort(e)) setLoadError(L.engineError((e as Error).message));
    }
    return true;
  }, [matchId, locale, accept, fail, L]);

  // Tải lần đầu.
  useEffect(() => {
    void refresh();
  }, [matchId]); // chỉ khi đổi ván; `refresh` đổi theo `accept` nhưng không cần tải lại

  // Polling có backoff: dừng khi tab ẩn, khi đang gửi nước, khi ván kết thúc hoặc phiên hết hạn.
  const m = synced?.match ?? null;
  useEffect(() => {
    if (!m || !visible || pending || stopped) return;
    const d = pollDelay(idle.current, m.status, isYourTurn(m));
    if (d === null) return;
    const t = setTimeout(() => {
      void refresh().finally(() => setTick((x) => x + 1));
    }, d);
    return () => clearTimeout(t);
  }, [m, visible, pending, stopped, tick, refresh]);

  // Tab hiện lại: hỏi ngay, đặt lại backoff.
  const wasVisible = useRef(true);
  useEffect(() => {
    if (visible && !wasVisible.current && !stopped) {
      idle.current = 0;
      void refresh().finally(() => setTick((x) => x + 1));
    }
    wasVisible.current = visible;
  }, [visible, stopped, refresh]);

  // Nước người chơi chọn được ở lượt hiện tại: lấy từ `legalMoves` của máy chủ; engine chỉ tính ghi chú hiển thị.
  // Chỉ tính lại khi ván thật sự đổi (không phải mỗi lần poll trả cùng trạng thái), để nút không mất focus.
  const inputKey = synced
    ? `${synced.match.id}|${synced.match.moveCount}|${synced.match.status}|${synced.match.yourSeat}|${synced.states.length}`
    : '';
  useEffect(() => {
    setInput(null);
    const cur = syncedRef.current;
    if (!cur || !inputKey) return;
    const { match, states } = cur;
    const legal = match.legalMoves;
    if (!isYourTurn(match) || !legal || legal.length === 0) return;
    let live = true;
    const st = states[states.length - 1]!;
    (async () => {
      if (match.gameId === 'mnk') {
        setInput({ kind: 'place' });
        return;
      }
      const roll = legal.find((mv) => mv.action === 'roll');
      const pass = legal.find((mv) => mv.action === 'pass') ?? null;
      if (roll) {
        setInput({ kind: 'roll', move: roll });
        const active = document.activeElement;
        if (!active || active === document.body || stageRef.current?.contains(active)) requestAnimationFrame(() => rollBtn.current?.focus());
        return;
      }
      const snap = snapshotOf(st);
      const seat = match.currentSeat!;
      const options: PieceOption[] = [];
      for (const mv of legal) {
        if (mv.action !== 'enter' && mv.action !== 'move') continue;
        const after = snapshotOf(await engine.apply(st, mv));
        const piece = Number(mv.args['piece']);
        const to = after.pieces?.find((p) => p.owner === seat && p.index === piece)?.progress ?? 0;
        const caps = capturedBetween(snap, after).map((p) => L.noteCapture(pieceRef(p.owner, p.index, locale)));
        const note = [mv.action === 'enter' ? L.noteEnter : L.noteTo(placeText(to, locale)), ...caps].join(', ');
        options.push({ piece, move: mv, to, note });
      }
      if (!live) return;
      if (options.length === 0 && pass) setInput({ kind: 'pass', move: pass });
      else setInput({ kind: 'pieces', options, pass });
    })().catch((e) => {
      if (live && !isAbort(e)) setError({ text: L.engineError((e as Error).message), auth: false });
    });
    return () => {
      live = false;
    };
  }, [inputKey, engine, L, locale]);

  async function send(move: Move) {
    const cur = syncedRef.current;
    if (!cur || pending || !isYourTurn(cur.match)) return;
    // Chặn sớm nước không có trong danh sách của máy chủ (máy chủ vẫn kiểm lại).
    if (!cur.match.legalMoves?.some((x) => sameMove(x, move))) {
      setError({ text: T.errors.illegal_move, auth: false });
      return;
    }
    setPending(move);
    setError(null);
    const r = await sendMove(cur.match.id, move, cur.match.moveCount);
    if (r.ok) {
      idle.current = 0;
      if (r.data.ranked) setRanked(true);
      try {
        await accept(r.data.match, true);
      } catch (e) {
        if (!isAbort(e)) setError({ text: L.engineError((e as Error).message), auth: false });
      }
    } else {
      fail(r);
      if (needsReload(r) || r.code === 'illegal_move') await refresh();
    }
    setPending(null);
  }

  async function join() {
    if (!invite || pending) return;
    setPending('join');
    setError(null);
    const r = await joinMatch(matchId, invite);
    if (r.ok) {
      onJoined();
      idle.current = 0;
      await accept(r.data);
    } else fail(r);
    setPending(null);
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(T.copied);
    } catch {
      setCopied(T.copyFailed);
    }
  }

  const live = (
    <>
      <div className="sr-only" role="status" aria-live="polite">{status}</div>
      <div className="sr-only" role="alert">{alertText}</div>
    </>
  );

  const errorBox = error && (
    <p className="error" role="alert">
      {error.text} {error.auth && <a href={loginHref(location.pathname + location.search, locale)}>{T.loginAgain}</a>}
    </p>
  );

  if (!synced) {
    return (
      <>
        <PlayBar title={T.title} />
        <div className="wrap"><div className="card auth-card online-card" aria-busy={!loadError || undefined}>
          {loadError ? <p className="error" role="alert">{loadError}</p> : <p className="muted" role="status">{T.loadingMatch}</p>}
          <div className="form-actions">
            <button type="button" className="btn" onClick={onLeave}><Icon name="chevronLeft" />{T.back}</button>
          </div>
        </div></div>
      </>
    );
  }

  const match = synced.match;
  const g = match.gameId as GameId;
  const params = matchParams(match);
  const host = match.seats[0]?.displayName ?? '—';
  let variant = '';
  try {
    variant = variantLabel(g, params, match.players, locale);
  } catch {
    variant = '';
  }
  const seated = match.seats.filter((s) => s.userId !== null).length;

  // Được mời nhưng chưa ngồi: xác nhận trước khi vào ghế.
  if (match.yourSeat === null && match.status === 'waiting') {
    return (
      <>
        <PlayBar title={T.invitedTitle} />
        <div className="wrap"><div className="card auth-card online-card">
          <p>{fmt(T.invitedText, { game: gameTitle(g, locale), variant, host })}</p>
          <p className="hint">{fmt(T.seatedOf, { seated, players: match.players })}</p>
          {!invite && <p className="error">{T.needInvite}</p>}
          {errorBox}
          <div className="form-actions">
            {invite && (
              <button type="button" className="btn btn-primary btn-lg" disabled={pending !== null} onClick={() => void join()}>
                {pending === 'join' ? T.joining : T.acceptInvite}
              </button>
            )}
            <button type="button" className="btn" onClick={onLeave}><Icon name="chevronLeft" />{T.back}</button>
          </div>
        </div></div>
        {live}
      </>
    );
  }

  const states = synced.states;
  const latest = states.length - 1;
  const v = Math.min(view, latest);
  const isLatest = v === latest;
  const viewing = states[v]!;
  const snap = snapshotOf(viewing);
  const finished = match.status === 'finished';
  const activeSeat = !snap.terminal && match.status === 'active' ? snap.current_player : null;
  const yourTurn = isYourTurn(match) && isLatest && !pending;
  const canAct = yourTurn && input !== null;
  const seats = HUMANS(match.players);

  const mnkView = (() => {
    if (g !== 'mnk') return null;
    const k = effectiveParams('mnk', params)['k']!;
    return { rows: snap.board.rows, cols: snap.board.cols, k, cells: boardOf(snap), winLine: winLineOf(snap, k) };
  })();
  const lastMove = viewing.moves.length ? viewing.moves[viewing.moves.length - 1]! : null;
  const lastLudoMove = g === 'ludo' ? [...viewing.moves].reverse().find((x) => x.action === 'enter' || x.action === 'move') : undefined;
  const lastLudoMover = (() => {
    if (!lastLudoMove) return null;
    for (let i = viewing.moves.length; i >= 1; i--) {
      if (viewing.moves[i - 1] === lastLudoMove) return snapshotOf(states[i - 1]!).current_player;
    }
    return null;
  })();
  const ludoFace = (() => {
    if (g !== 'ludo') return null;
    for (let i = viewing.moves.length - 1; i >= 0; i--) {
      const f = dieFace(viewing.moves[i]!);
      if (f !== null) return f;
      if (viewing.moves[i]!.action === 'roll') return null;
    }
    return null;
  })();
  const ludoParams = g === 'ludo' ? effectiveParams('ludo', params) : null;
  const done = g === 'ludo' ? finishedCounts(snap) : [];
  const perPlayer = g === 'ludo' ? piecesPerPlayer(snap) : 0;
  const roll = snap.vars.global['roll'] ?? '';

  let turnText = '';
  if (!isLatest) turnText = L.reviewing(v, latest);
  else if (finished) turnText = resultText(match);
  else if (match.status === 'waiting') turnText = fmt(T.seatedOf, { seated, players: match.players });
  else if (pending && pending !== 'join') turnText = pending.action === 'roll' ? T.rollingServer : T.sending;
  else if (isYourTurn(match)) {
    turnText = input?.kind === 'roll' ? T.yourTurnRoll : input?.kind === 'pieces' ? fmt(T.yourTurnChoose, { n: roll }) : T.yourTurn;
  } else if (activeSeat !== null) {
    turnText = fmt(T.theirTurnText, { who: `${seatLabel(match, activeSeat)} (${symbol(g, activeSeat)})` });
  }
  const bannerCls = finished && isLatest && match.result?.winner === match.yourSeat && match.yourSeat !== null ? 'win' : '';
  const link = match.inviteCode ? `${location.origin}${inviteHref(match.id, match.inviteCode, locale)}` : null;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const boardHint = g === 'mnk' ? L.hintMnk(mnkView?.k ?? '') : L.hintLudo;

  return (
    <>
      <PlayBar title={gameTitle(g, locale)} note={variant}>
        <div className="play-tools" role="group" aria-label={L.gameTools}>
          <button type="button" className="btn" title={L.history} aria-expanded={showHistory} aria-controls="online-history" onClick={() => setShowHistory((x) => !x)}>
            <Icon name="list" />
            <span className="bar-label">{L.history}</span>
          </button>
          <button type="button" className="btn" title={T.back} onClick={onLeave}>
            <Icon name="chevronLeft" />
            <span className="bar-label">{T.back}</span>
          </button>
        </div>
      </PlayBar>
      <div className={`wrap play-layout${showHistory ? ' has-side' : ''}`}>
        <div className="stage stage-split" ref={stageRef} tabIndex={-1} aria-busy={pending !== null || undefined} aria-describedby="online-board-hint">
          <div className="stage-info">
          <SeatCards
            gameId={g}
            active={activeSeat}
            seats={match.seats.map((s) => ({
              name: s.seat === match.yourSeat ? user.displayName : (s.displayName ?? T.emptySeat),
              score: g === 'ludo' && perPlayer > 0 ? `${done[s.seat] ?? 0}/${perPlayer}` : null,
              empty: s.userId === null,
            }))}
          />
          <p className={`turn-text ${bannerCls}`}>{turnText}</p>
          {match.yourSeat === null && <p className="hint">{T.notSeated}</p>}

          {match.status === 'waiting' && link && (
            <div className="online-invite">
              <p>{fmt(T.waitingFor, { seated, players: match.players })}</p>
              <div className="online-join-row">
                <input type="text" readOnly value={link} aria-label={T.inviteLink} onFocus={(e) => e.currentTarget.select()} />
                <button type="button" className="btn btn-primary" onClick={() => void copyLink(link)}><Icon name="copy" />{T.copy}</button>
                {canShare && (
                  <button type="button" className="btn" onClick={() => void navigator.share({ title: gameTitle(g, locale), url: link }).catch(() => {})}>
                    <Icon name="send" />
                    {T.share}
                  </button>
                )}
              </div>
              <p className="hint" role="status">{copied ?? fmt(T.inviteCode, { code: match.inviteCode! })}</p>
            </div>
          )}

          {finished && isLatest && (
            <div className="stage-result result-actions">
              {ranked && <p className="hint">{T.ranked}</p>}
              {match.seed && <p className="hint">{fmt(T.seedRevealed, { seed: match.seed })}</p>}
              <button type="button" className="btn btn-primary" onClick={onLeave}><Icon name="plus" />{T.newOnline}</button>
            </div>
          )}

          {g === 'ludo' && (
            <div className="dice-row">
              <Dice face={ludoFace} rolling={pending !== null && pending !== 'join' && pending.action === 'roll'} seat={activeSeat} />
              <button
                ref={rollBtn}
                type="button"
                className="btn btn-primary"
                disabled={!(canAct && input?.kind === 'roll')}
                onClick={() => input?.kind === 'roll' && void send(input.move)}
              >
                {L.roll}
              </button>
              {canAct && (input?.kind === 'pass' || (input?.kind === 'pieces' && input.pass)) && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const mv = input.kind === 'pass' ? input.move : input.kind === 'pieces' ? input.pass : null;
                    if (mv) void send(mv);
                  }}
                >
                  {T.pass}
                </button>
              )}
              <p className="dice-text">{ludoFace !== null ? L.rolled(ludoFace) : L.notRolled}</p>
            </div>
          )}

          </div>
          <div className="stage-board">
          {mnkView && (
            <Board
              rows={mnkView.rows}
              cols={mnkView.cols}
              cells={mnkView.cells}
              winLine={mnkView.winLine}
              lastCell={lastMove ? Number(lastMove.args['cell']) : null}
              interactive={canAct && input?.kind === 'place'}
              onPlace={(cell) => void send({ action: 'place', args: { cell } })}
              turnMark={canAct && input?.kind === 'place' ? activeSeat : null}
              locale={locale}
            />
          )}
          {g === 'ludo' && (
            <LudoBoard
              snap={snap}
              options={canAct && input?.kind === 'pieces' ? input.options : []}
              onChoose={(mv) => void send(mv)}
              safeCells={ludoParams?.['safe_cells'] === 1}
              lastPiece={lastLudoMove && lastLudoMover !== null ? { owner: lastLudoMover, index: Number(lastLudoMove.args['piece']) } : null}
              locale={locale}
            />
          )}
          <p id="online-board-hint" className="sr-only">{boardHint}</p>
          {errorBox}
          {!finished && !stopped && (
            <p className="hint online-sync" aria-hidden="true">{visible ? T.lastUpdate : T.paused}</p>
          )}
          </div>
        </div>

        {showHistory && (
          <div className="side">
            <MoveHistory
              id="online-history"
              gameId={g}
              seats={seats}
              states={states}
              turns={synced.turns}
              view={v}
              cols={mnkView?.cols ?? 1}
              onView={setView}
              locale={locale}
            />
          </div>
        )}
      </div>
      {live}
    </>
  );
}
