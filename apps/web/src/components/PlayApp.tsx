import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from './Board';
import Dice from './Dice';
import LudoBoard, { type PieceOption } from './LudoBoard';
import GameSetup from './play/GameSetup';
import MoveHistory from './play/MoveHistory';
import { ICON, seatSymbol, StepIcon } from './play/icons';
import {
  GAME_TITLE,
  loadSettings,
  paramErrorOf,
  playersOf,
  saveSettings,
  seatsOf,
  setupParams,
  SPEED_LABEL,
  variantLabel,
  DEFAULT_SETTINGS,
  type Settings,
  type Speed,
} from './play/settings';
import { createEngine, snapshotOf, type GameParams, type GameState, type Move, type Snapshot } from '../engine';
import { LEVEL_LABEL, loadBotConfig, type SeatKind } from '../engine/bots';
import { capitalize, capturedBetween, colorName, dieFace, finishedCounts, piecesPerPlayer, placeText } from '../engine/ludo';
import { boardOf, winLineOf } from '../engine/mnk';
import { API_MAX_MOVES, apiPayload, buildRecord, parseRecord, type CoreRecord } from '../engine/record';
import { effectiveParams, isGameId, type GameId } from '../engine/specs';
import { buildTurns, turnSentence, whoName, type Turn } from '../engine/turns';
import { AUTH_ERROR_TEXT, fetchMe, loginHref, type AuthState, type MeUser } from '../lib/auth';

/** Độ trễ (ms) trước nước của bot / kết quả xúc xắc, để mắt kịp theo. */
const DELAY: Record<Speed, { bot: number; chance: number; pass: number }> = {
  normal: { bot: 350, chance: 450, pass: 1200 },
  fast: { bot: 60, chance: 80, pass: 600 },
  instant: { bot: 0, chance: 0, pass: 250 },
};

interface Session {
  gameId: GameId;
  params: GameParams;
  players: number;
  seats: SeatKind[];
  seed: number;
  specHash: string;
  /** states[i] = trạng thái sau i nước. */
  states: GameState[];
  turns: Turn[];
  terminal: boolean;
  result: number[] | null;
}

type HumanStep =
  | { kind: 'place' }
  | { kind: 'roll'; move: Move }
  | { kind: 'pieces'; options: PieceOption[] }
  | { kind: 'pass' };

function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

function resultText(gameId: GameId, snap: Snapshot, seats: readonly SeatKind[]): string {
  if (snap.winner === null) return gameId === 'mnk' ? 'Hoà: bàn đã đầy.' : 'Ván kết thúc, không ai thắng.';
  const who = whoName(gameId, snap.winner, seats);
  return who.startsWith('bạn') ? `Bạn thắng!` : `${capitalize(who)} thắng.`;
}

/** /play: bắt buộc đăng nhập; đã đăng nhập thì vào trang chơi. */
export default function PlayApp() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });
  const [next, setNext] = useState('/play');
  const [authError, setAuthError] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const err = q.get('auth_error');
    if (err) {
      setAuthError(AUTH_ERROR_TEXT[err] ?? 'Đăng nhập không thành công. Hãy thử lại.');
      q.delete('auth_error');
    }
    const qs = q.toString();
    setNext(location.pathname + (qs ? `?${qs}` : ''));
    void fetchMe().then(setAuth);
  }, []);

  if (auth.status === 'signed-in') return <PlayGame user={auth.user} />;
  if (auth.status === 'loading') {
    return (
      <div className="play-gate" aria-busy="true">
        <h1>Chơi</h1>
        <p className="muted" role="status">Đang kiểm tra đăng nhập…</p>
      </div>
    );
  }
  return (
    <div className="play-gate auth-card">
      <h1>Đăng nhập để chơi</h1>
      {authError && <p className="error" role="alert">{authError}</p>}
      {auth.status === 'unavailable' ? (
        <>
          <p className="error">Không kiểm tra được đăng nhập: máy chủ tạm chưa dùng được.</p>
          <button type="button" className="btn" onClick={() => location.reload()}>Thử lại</button>
        </>
      ) : (
        <>
          <p>Chơi cờ caro và cờ cá ngựa với bot hoặc với người. Cần có tài khoản để lưu ván và tính xếp hạng; tạo tài khoản chỉ mất một bước sau khi đăng nhập bằng Google.</p>
          <a className="btn btn-primary btn-lg" href={loginHref(next)}>Đăng nhập</a>
        </>
      )}
    </div>
  );
}

function PlayGame({ user }: { user: MeUser }) {
  const engine = useMemo(() => createEngine(), []);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [session, setSession] = useState<Session | null>(null);
  const [view, setView] = useState(0);
  const [human, setHuman] = useState<HumanStep | null>(null);
  const [thinking, setThinking] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [paused, setPaused] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [alertText, setAlertText] = useState('');
  const [save, setSave] = useState<{ state: 'idle' | 'saving' | 'done' | 'error'; text: string }>({ state: 'idle', text: '' });
  const [rolling, setRolling] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  /** Bản nháp thiết lập trong hộp thoại "Ván mới" (chỉ ghi vào settings khi bắt đầu). */
  const [draft, setDraft] = useState<Settings>(DEFAULT_SETTINGS);
  const token = useRef(0);
  const sessionRef = useRef<Session | null>(null);
  const rollBtn = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const newGameBtn = useRef<HTMLButtonElement>(null);
  const settingsLoaded = useRef(false);

  const commit = useCallback((s: Session | null) => {
    sessionRef.current = s;
    setSession(s);
  }, []);

  // Đọc thiết lập đã lưu và ?game= sau khi hydrate (tránh lệch HTML tĩnh); chờ cấu hình bot của server (mức bật,
  // mức mặc định) để form thiết lập hiện đúng ngay từ đầu.
  const [configReady, setConfigReady] = useState(false);
  useEffect(() => {
    let live = true;
    void loadBotConfig().finally(() => {
      if (!live) return;
      const s = loadSettings();
      const g = new URLSearchParams(location.search).get('game');
      setSettings(isGameId(g) ? { ...s, gameId: g } : s);
      settingsLoaded.current = true;
      setConfigReady(true);
    });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (settingsLoaded.current) saveSettings(settings);
  }, [settings]);
  useEffect(() => () => engine.cancel(), [engine]);

  const startGame = useCallback(
    async (g: GameId, p: GameParams, players: number, seatKinds: SeatKind[]) => {
      token.current += 1;
      const my = token.current;
      engine.cancel();
      setError(null);
      setHuman(null);
      setThinking(null);
      setPaused(false);
      setStarting(true);
      setSave({ state: 'idle', text: '' });
      setAlertText('');
      try {
        const seed = newSeed();
        const [s0, specHash] = await Promise.all([engine.newGame(g, p, seed, players), engine.specHash(g, p)]);
        if (my !== token.current) return;
        commit({ gameId: g, params: p, players, seats: seatKinds, seed, specHash, states: [s0], turns: [], terminal: false, result: null });
        setView(0);
        setStatus(`Ván mới: ${GAME_TITLE[g]}, ${players} người.`);
        requestAnimationFrame(() => stageRef.current?.focus());
      } catch (e) {
        if (!isAbort(e)) setError((e as Error).message);
      } finally {
        if (my === token.current) setStarting(false);
      }
    },
    [engine, commit],
  );

  function startFrom(s: Settings) {
    if (paramErrorOf(s)) return;
    setSettings(s);
    void startGame(s.gameId, setupParams(s), playersOf(s), seatsOf(s));
  }

  function openNewGame() {
    setDraft(session ? { ...settings, gameId: session.gameId } : settings);
    setDialogOpen(true);
    dialogRef.current?.showModal();
  }

  function closeNewGame() {
    dialogRef.current?.close();
  }

  /** Áp một nước lên state mới nhất của ván (nếu ván chưa đổi) rồi cập nhật lượt và thông báo. */
  const push = useCallback(
    async (move: Move, my: number) => {
      const cur = sessionRef.current;
      if (!cur || my !== token.current) return;
      const last = cur.states[cur.states.length - 1]!;
      const next = await engine.apply(last, move);
      if (my !== token.current || sessionRef.current !== cur) return;
      const snap = snapshotOf(next);
      const states = [...cur.states, next];
      const turns = buildTurns(cur.gameId, states, cur.turns);
      const terminal = snap.terminal;
      const updated: Session = { ...cur, states, turns, terminal, result: terminal ? (snap.returns ?? null) : null };
      commit(updated);
      setView((v) => (v === cur.states.length - 1 ? states.length - 1 : v));
      setHuman(null);
      // Thông báo: gom cả lượt của bot (hoặc người chơi khác trên cùng máy) thành một câu khi lượt đó xong.
      const done = turns.length > cur.turns.length || terminal ? turns[terminal ? turns.length - 1 : turns.length - 2] : undefined;
      const humans = cur.seats.filter((k) => k === 'human').length;
      if (done && (cur.seats[done.seat] !== 'human' || humans > 1)) {
        const nextSeat = snap.current_player;
        const tail = !terminal && nextSeat !== null && cur.seats[nextSeat] === 'human' ? ` Đến lượt ${whoName(cur.gameId, nextSeat, cur.seats)}.` : '';
        setStatus(turnSentence(cur.gameId, done, cur.seats) + tail);
      }
      if (terminal) setAlertText(`Ván kết thúc. ${resultText(cur.gameId, snap, cur.seats)}`);
    },
    [engine, commit],
  );

  const delays = DELAY[settings.speed];

  // Vòng lượt: xúc xắc, bot, hoặc chờ người.
  useEffect(() => {
    if (!session || session.terminal || paused) return;
    const st = session.states[session.states.length - 1]!;
    const snap = snapshotOf(st);
    const seat = st.currentPlayer;
    const my = token.current;
    let live = true;
    const ok = () => live && my === token.current;
    const run = async () => {
      if (snap.chance !== null) {
        setRolling(true);
        await sleep(delays.chance);
        if (!ok()) return;
        const mv = await engine.sampleChance(st);
        setRolling(false);
        if (mv && ok()) await push(mv, my);
        return;
      }
      const kind = session.seats[seat] ?? 'human';
      if (kind !== 'human') {
        setThinking(Date.now());
        await sleep(delays.bot);
        if (!ok()) return;
        const mv = await engine.botMove(st, kind);
        if (!ok()) return;
        setThinking(null);
        await push(mv, my);
        return;
      }
      if (session.gameId === 'mnk') {
        setHuman({ kind: 'place' });
        return;
      }
      const legal = await engine.legalMoves(st);
      if (!ok()) return;
      const who = capitalize(whoName('ludo', seat, session.seats));
      const lastMove = st.moves[st.moves.length - 1];
      const face = lastMove ? dieFace(lastMove) : null;
      if (legal.length === 1 && legal[0]!.action === 'roll') {
        setHuman({ kind: 'roll', move: legal[0]! });
        const active = document.activeElement;
        if (!active || active === document.body || stageRef.current?.contains(active)) {
          requestAnimationFrame(() => rollBtn.current?.focus());
        }
        return;
      }
      if (legal.length === 1 && legal[0]!.action === 'pass') {
        setHuman({ kind: 'pass' });
        setStatus(`${who} gieo được ${face ?? snap.vars.global['roll']}, không có nước đi nên bỏ lượt.`);
        await sleep(delays.pass);
        if (ok()) await push(legal[0]!, my);
        return;
      }
      const options: PieceOption[] = [];
      for (const mv of legal) {
        if (mv.action !== 'enter' && mv.action !== 'move') continue;
        const after = snapshotOf(await engine.apply(st, mv));
        const piece = Number(mv.args['piece']);
        const to = after.pieces?.find((p) => p.owner === seat && p.index === piece)?.progress ?? 0;
        const caps = capturedBetween(snap, after).map((p) => `đá ngựa ${colorName(p.owner)} số ${p.index + 1}`);
        const note = [mv.action === 'enter' ? 'ra ô xuất quân' : `tới ${placeText(to)}`, ...caps].join(', ');
        options.push({ piece, move: mv, to, note });
      }
      if (!ok()) return;
      setHuman({ kind: 'pieces', options });
      setStatus(`${who} gieo được ${snap.vars.global['roll']}. ${options.length === 1 ? 'Có 1 ngựa đi được' : `Có ${options.length} ngựa đi được`}: chọn ngựa trên bàn.`);
    };
    run().catch((e) => {
      if (isAbort(e) || !ok()) return;
      setThinking(null);
      setRolling(false);
      setError((e as Error).message);
      setAlertText(`Lỗi engine: ${(e as Error).message}`);
    });
    return () => {
      live = false;
    };
  }, [session, paused, engine, push, delays]);

  // Đồng hồ cho chỉ báo "bot đang nghĩ" (hiện nút Dừng sau 1 giây).
  useEffect(() => {
    if (thinking === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [thinking]);

  function onHumanMove(move: Move) {
    if (!session || view !== session.states.length - 1) return;
    setHuman(null);
    void push(move, token.current).catch((e) => setError((e as Error).message));
  }

  function togglePause() {
    if (paused) {
      setPaused(false);
      return;
    }
    token.current += 1;
    engine.cancel();
    setThinking(null);
    setRolling(false);
    setPaused(true);
    setStatus('Đã tạm dừng ván.');
  }

  /** Rẽ nhánh: bỏ các nước sau vị trí đang xem rồi chơi tiếp. */
  function continueFromHere() {
    if (!session) return;
    token.current += 1;
    engine.cancel();
    const states = session.states.slice(0, view + 1);
    const snap = snapshotOf(states[states.length - 1]!);
    commit({ ...session, states, turns: buildTurns(session.gameId, states), terminal: snap.terminal, result: snap.terminal ? snap.returns : null });
    setThinking(null);
    setHuman(null);
    setPaused(false);
    setSave({ state: 'idle', text: '' });
    setStatus(`Chơi tiếp từ sau nước thứ ${view}.`);
  }

  function currentRecord(): CoreRecord | null {
    if (!session) return null;
    const last = session.states[session.states.length - 1]!;
    const snap = snapshotOf(last);
    return buildRecord({
      gameId: session.gameId,
      params: session.params,
      specHash: session.specHash,
      seed: session.seed,
      players: session.players,
      moves: last.moves,
      result: snap.terminal ? { winner: snap.winner, returns: snap.returns ?? [] } : null,
      seats: session.seats,
    });
  }

  function exportJson() {
    const rec = currentRecord();
    if (!rec) return;
    const blob = new Blob([JSON.stringify(rec, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `van-${rec.game}-${rec.seed}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importJson(file: File) {
    token.current += 1;
    const my = token.current;
    engine.cancel();
    setError(null);
    try {
      const rec = parseRecord(await file.text());
      const hash = await engine.specHash(rec.gameId, rec.params);
      if (hash !== rec.specHash) throw new Error('Mã băm luật trong tệp không khớp với luật hiện có (spec_hash khác).');
      let s = await engine.newGame(rec.gameId, rec.params, rec.seed, rec.players);
      const states = [s];
      for (const [i, mv] of rec.moves.entries()) {
        try {
          s = await engine.apply(s, mv);
        } catch (e) {
          throw new Error(`Nước thứ ${i + 1} không hợp lệ: ${(e as Error).message}`);
        }
        states.push(s);
      }
      if (my !== token.current) return;
      const snap = snapshotOf(s);
      const seatKinds = rec.seats ?? new Array<SeatKind>(rec.players).fill('human');
      commit({
        gameId: rec.gameId,
        params: rec.params,
        players: rec.players,
        seats: seatKinds,
        seed: rec.seed,
        specHash: hash,
        states,
        turns: buildTurns(rec.gameId, states),
        terminal: snap.terminal,
        result: snap.terminal ? snap.returns : null,
      });
      setView(0);
      setPaused(!snap.terminal);
      setHuman(null);
      setSave({ state: 'idle', text: '' });
      setSettings((x) => ({ ...x, showHistory: true }));
      closeNewGame();
      setStatus(`Đã mở ván ${GAME_TITLE[rec.gameId]} ${rec.moves.length} nước; đang xem từ đầu ván.`);
    } catch (e) {
      if (!isAbort(e)) setError((e as Error).message);
    }
  }

  async function saveToServer() {
    const rec = currentRecord();
    if (!rec || !session) return;
    setSave({ state: 'saving', text: 'Đang lưu…' });
    try {
      const res = await fetch('/api/games', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(apiPayload(rec, session.seats, user.id)),
      });
      const body = (await res.json().catch(() => null)) as { id?: string; ranked?: boolean; error?: { message?: string } } | null;
      if (!res.ok) throw new Error(body?.error?.message ?? `Máy chủ trả lỗi ${res.status}`);
      const hasBot = session.seats.some((k) => k !== 'human');
      setSave({ state: 'done', text: `Đã lưu ván${hasBot ? ' (ván có bot nên không tính hạng)' : ''}.` });
    } catch (e) {
      setSave({ state: 'error', text: `Không lưu được: ${(e as Error).message}` });
    }
  }

  const fileButton = (
    <>
      <button type="button" className="btn btn-sm" onClick={() => fileInput.current?.click()}>Mở ván từ tệp…</button>
      <input
        ref={fileInput}
        className="sr-only"
        type="file"
        accept="application/json,.json"
        tabIndex={-1}
        aria-label="Mở ván từ tệp JSON"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void importJson(f);
        }}
      />
    </>
  );

  const dialog = (
    <dialog
      ref={dialogRef}
      className="setup-dialog"
      aria-labelledby="newgame-title"
      onClose={() => {
        setDialogOpen(false);
        newGameBtn.current?.focus();
      }}
    >
      <div className="dialog-head">
        <h2 id="newgame-title">Ván mới</h2>
        <button type="button" className="btn btn-sm icon-btn" aria-label="Đóng" onClick={closeNewGame}>
          <StepIcon d={ICON.close} />
        </button>
      </div>
      {dialogOpen && (
        <GameSetup
          value={draft}
          onChange={setDraft}
          onCancel={closeNewGame}
          onStart={() => {
            closeNewGame();
            startFrom(draft);
          }}
        />
      )}
    </dialog>
  );

  const live = (
    <>
      <div className="sr-only" role="status" aria-live="polite">{status}</div>
      <div className="sr-only" role="alert">{alertText}</div>
    </>
  );

  // ---------- Bước 1: trước ván ----------
  if (!session) {
    return (
      <div className="play-setup">
        <h1>Ván mới</h1>
        <p className="muted">Chọn trò chơi và đối thủ. Bot chạy ngay trên máy bạn bằng tìm kiếm Monte Carlo (MCTS).</p>
        <div className="auth-card setup-card" aria-busy={starting || !configReady || undefined}>
          {configReady ? (
            <GameSetup value={settings} onChange={setSettings} onStart={() => startFrom(settings)} extra={fileButton} />
          ) : (
            <p className="muted" role="status">Đang tải…</p>
          )}
          {starting && <p className="hint" role="status">Đang tải engine…</p>}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
        {live}
      </div>
    );
  }

  // ---------- Bước 2: trong ván ----------
  const sg = session.gameId;
  const latest = session.states.length - 1;
  const isLatest = view === latest;
  const viewing = session.states[Math.min(view, latest)]!;
  const snap = snapshotOf(viewing);
  const activeSeat = !snap.terminal ? snap.current_player : null;
  const humanTurn = isLatest && !session.terminal && !paused && human !== null;
  const thinkingLong = thinking !== null && now - thinking > 1000;
  const shownSeats = session.seats;
  const humans = shownSeats.filter((x) => x === 'human').length;

  let turnText = starting ? 'Đang bày ván…' : '';
  if (!isLatest) turnText = `Đang xem lại: sau nước thứ ${view}/${latest}`;
  else if (session.terminal) turnText = resultText(sg, snap, session.seats);
  else if (paused) turnText = 'Đã tạm dừng';
  else if (activeSeat !== null) {
    const who = capitalize(whoName(sg, activeSeat, session.seats));
    if (session.seats[activeSeat] !== 'human') turnText = `${who} đang nghĩ…`;
    else if (human?.kind === 'roll') turnText = `Lượt của ${whoName(sg, activeSeat, session.seats)}: gieo xúc xắc`;
    else if (human?.kind === 'pieces') turnText = `${who} gieo được ${snap.vars.global['roll']}: chọn ngựa`;
    else if (human?.kind === 'pass') turnText = `${who}: không có nước đi, bỏ lượt`;
    else turnText = sg === 'mnk' ? `Lượt ${whoName(sg, activeSeat, session.seats)}` : `Lượt của ${whoName(sg, activeSeat, session.seats)}`;
  }
  const bannerCls = session.terminal && isLatest && snap.winner !== null && session.seats[snap.winner] === 'human' ? 'win' : '';

  const lastMoveOfView = viewing.moves.length ? viewing.moves[viewing.moves.length - 1]! : null;
  const lastLudoMove = sg === 'ludo' ? [...viewing.moves].reverse().find((m) => m.action === 'enter' || m.action === 'move') : undefined;
  const lastLudoMover = (() => {
    if (!lastLudoMove) return null;
    for (let i = viewing.moves.length; i >= 1; i--) {
      if (viewing.moves[i - 1] === lastLudoMove) return snapshotOf(session.states[i - 1]!).current_player;
    }
    return null;
  })();
  const mnkView = (() => {
    if (sg !== 'mnk') return null;
    const k = effectiveParams('mnk', session.params)['k']!;
    return { rows: snap.board.rows, cols: snap.board.cols, k, cells: boardOf(snap), winLine: winLineOf(snap, k) };
  })();
  const ludoFace = (() => {
    if (sg !== 'ludo') return null;
    for (let i = viewing.moves.length - 1; i >= 0; i--) {
      const f = dieFace(viewing.moves[i]!);
      if (f !== null) return f;
      if (viewing.moves[i]!.action === 'roll') return null;
    }
    return null;
  })();
  const streak = snap.vars.global['streak'] ?? 0;
  const done = sg === 'ludo' ? finishedCounts(snap) : [];
  const perPlayer = sg === 'ludo' ? piecesPerPlayer(snap) : 0;
  const ludoParams = sg === 'ludo' ? effectiveParams('ludo', session.params) : null;
  const hasBot = shownSeats.some((k) => k !== 'human');
  const boardHint =
    sg === 'mnk'
      ? `Nối ${mnkView?.k ?? ''} quân để thắng. Bàn phím: mũi tên, Home, End để di chuyển; Enter hoặc phím cách để đặt quân.`
      : 'Gieo xúc xắc rồi chọn ngựa được tô viền. Bàn phím: Tab tới ngựa, mũi tên đổi ngựa, Enter hoặc phím cách để đi.';
  const { showSettings, showHistory } = settings;
  const toggle = (key: 'showSettings' | 'showHistory') => setSettings((s) => ({ ...s, [key]: !s[key] }));

  return (
    <>
      <div className="play-bar">
        <h1 className="play-title">
          {GAME_TITLE[sg]} <span className="play-variant">{variantLabel(sg, session.params, session.players)}</span>
        </h1>
        <div className="play-tools" role="group" aria-label="Công cụ ván">
          <button type="button" className="btn btn-sm" aria-expanded={showSettings} aria-controls="play-settings" onClick={() => toggle('showSettings')}>
            <StepIcon d={ICON.gear} />
            <span className="tool-label">Cài đặt</span>
          </button>
          <button type="button" className="btn btn-sm" aria-expanded={showHistory} aria-controls="play-history" onClick={() => toggle('showHistory')}>
            <StepIcon d={ICON.list} />
            <span className="tool-label">Lịch sử</span>
          </button>
          <button ref={newGameBtn} type="button" className="btn btn-sm btn-primary" aria-haspopup="dialog" onClick={openNewGame}>
            <StepIcon d={ICON.plus} />
            Ván mới
          </button>
        </div>
      </div>
      <div className={`play-layout${showSettings || showHistory ? ' has-side' : ''}`}>
        <div className="stage" ref={stageRef} tabIndex={-1} aria-busy={starting || undefined} aria-describedby="board-hint">
          <div className="turn" aria-hidden="true">
            {shownSeats.map((k, p) => (
              <span key={p} className={`seat p${p + 1}${activeSeat === p ? ' is-active' : ''}`}>
                {seatSymbol(sg, p)}
                {k === 'human' ? (humans > 1 ? `Người ${p + 1}` : user.displayName) : `Bot ${LEVEL_LABEL[k]}`}
                {sg === 'ludo' && perPlayer > 0 && <span className="seat-done">{done[p] ?? 0}/{perPlayer}</span>}
              </span>
            ))}
          </div>
          <p className={`turn-text ${bannerCls}`}>{turnText}</p>

          {session.terminal && isLatest && (
            <div className="result-actions">
              <button type="button" className="btn btn-primary" onClick={() => void startGame(sg, session.params, session.players, session.seats)}>
                Chơi lại
              </button>
              <button type="button" className="btn" onClick={openNewGame}>Đổi thiết lập…</button>
            </div>
          )}

          {sg === 'ludo' && (
            <div className="dice-row">
              <Dice face={ludoFace} rolling={rolling && isLatest} seat={activeSeat} />
              <button
                ref={rollBtn}
                type="button"
                className="btn btn-primary"
                disabled={!(humanTurn && human?.kind === 'roll')}
                onClick={() => human?.kind === 'roll' && onHumanMove(human.move)}
              >
                Gieo xúc xắc
              </button>
              <p className="dice-text">
                {ludoFace !== null ? `Gieo được ${ludoFace}` : 'Chưa gieo'}
                {streak >= 2 && ludoFace === 6 ? ` · 6 lần thứ ${streak} liên tiếp` : ''}
              </p>
            </div>
          )}

          {mnkView && (
            <Board
              rows={mnkView.rows}
              cols={mnkView.cols}
              cells={mnkView.cells}
              winLine={mnkView.winLine}
              lastCell={lastMoveOfView ? Number(lastMoveOfView.args['cell']) : null}
              interactive={humanTurn && human?.kind === 'place'}
              onPlace={(cell) => onHumanMove({ action: 'place', args: { cell } })}
              turnMark={humanTurn && human?.kind === 'place' ? activeSeat : null}
            />
          )}
          {sg === 'ludo' && (
            <LudoBoard
              snap={snap}
              options={humanTurn && human?.kind === 'pieces' ? human.options : []}
              onChoose={onHumanMove}
              safeCells={ludoParams?.['safe_cells'] === 1}
              lastPiece={lastLudoMove && lastLudoMover !== null ? { owner: lastLudoMover, index: Number(lastLudoMove.args['piece']) } : null}
            />
          )}
          <p id="board-hint" className="sr-only">{boardHint}</p>
          {!session.terminal && hasBot && (thinkingLong || paused || shownSeats.every((k) => k !== 'human')) && (
            <div className="stage-actions">
              <button type="button" className="btn btn-sm" onClick={togglePause}>
                {paused ? 'Tiếp tục' : thinkingLong ? 'Dừng bot' : 'Tạm dừng'}
              </button>
              {thinkingLong && <span className="hint" role="progressbar" aria-label="Bot đang nghĩ">Bot đang nghĩ…</span>}
            </div>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        {(showSettings || showHistory) && (
          <div className="side">
            {showSettings && (
              <section id="play-settings" className="panel" aria-labelledby="play-settings-title">
                <h2 id="play-settings-title">Cài đặt ván</h2>
                {hasBot && (
                  <fieldset className="seg">
                    <legend>Tốc độ bot</legend>
                    {(['normal', 'fast', 'instant'] as const).map((sp) => (
                      <label key={sp}>
                        <input type="radio" name="speed" checked={settings.speed === sp} onChange={() => setSettings((s) => ({ ...s, speed: sp }))} />
                        <span>{SPEED_LABEL[sp]}</span>
                      </label>
                    ))}
                  </fieldset>
                )}
                {hasBot && !session.terminal && (
                  <button type="button" className="btn btn-sm" onClick={togglePause}>
                    {paused ? 'Tiếp tục ván' : 'Tạm dừng ván'}
                  </button>
                )}
                <p className="hint">{boardHint}</p>
                <p className="hint">Seed ván: <span className="num">{session.seed}</span>.</p>
              </section>
            )}
            {showHistory && (
              <MoveHistory
                id="play-history"
                gameId={sg}
                seats={session.seats}
                states={session.states}
                turns={session.turns}
                view={view}
                cols={mnkView?.cols ?? 1}
                onView={setView}
                onContinue={continueFromHere}
              >
                <div className="file-actions">
                  <button type="button" className="btn btn-sm" onClick={exportJson}>Tải ván (JSON)</button>
                  {fileButton}
                </div>
                {session.terminal && (
                  <div className="save-box">
                    {session.states[latest]!.moves.length > API_MAX_MOVES ? (
                      <p className="hint">Ván dài hơn {API_MAX_MOVES.toLocaleString('vi-VN')} nước nên chưa lưu lên máy chủ được; hãy tải tệp JSON.</p>
                    ) : (
                      <button type="button" className="btn btn-sm" onClick={saveToServer} disabled={save.state === 'saving' || save.state === 'done'}>
                        Lưu ván vào tài khoản
                      </button>
                    )}
                    {save.text && <p className={save.state === 'error' ? 'error' : 'hint'}>{save.text}</p>}
                  </div>
                )}
              </MoveHistory>
            )}
          </div>
        )}
      </div>
      {dialog}
      {live}
    </>
  );
}
