import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from './Board';
import Dice from './Dice';
import HarvestBoard, { type HarvestChoices, type HarvestOption } from './HarvestBoard';
import LudoBoard, { type PieceOption } from './LudoBoard';
import KalahBoard from './KalahBoard';
import NimBoard from './NimBoard';
import OAnQuanBoard from './OAnQuanBoard';
import RaceDice from './RaceDice';
import SquareRaceBoard from './SquareRaceBoard';
import UrBoard from './UrBoard';
import DotsBoard from './DotsBoard';
import MorrisBoard from './MorrisBoard';
import ReversiBoard from './ReversiBoard';
import DraughtsBoard from './DraughtsBoard';
import HuntBoard from './HuntBoard';
import StepBoard from './StepBoard';
import ChessLikeBoard from './ChessLikeBoard';
import GameArchive, { SAVED_HASH, type SavedRef } from './GameArchive';
import GamePicker from './play/GamePicker';
import GameSetup from './play/GameSetup';
import MoveHistory from './play/MoveHistory';
import ModeTabs, { type PlayMode } from './play/ModeTabs';
import OnlineMatch, { type RoomTarget } from './play/OnlineMatch';
import BoardPreview from './play/BoardPreview';
import IconChoice from './play/IconChoice';
import { SpeedIcon } from './play/icons';
import PlayBar from './play/PlayBar';
import SeatCards from './play/SeatCards';
import { useWide } from './play/useWide';
import { isStepped, playSteps, type SowStep } from '../engine/playback';
import Icon from './ui/Icon';
import IconButton from './ui/IconButton';
import {
  applyPlayQuery,
  gameTitle,
  loadSettings,
  paramErrorOf,
  playersOf,
  saveSettings,
  seatsOf,
  setupParams,
  variantLabel,
  DEFAULT_SETTINGS,
  type Settings,
  type Speed,
  SPEEDS,
} from './play/settings';
import { createEngine, snapshotOf, type GameParams, type GameState, type Move, type Snapshot } from '../engine';
import { levelLabel, loadBotConfig, type SeatKind } from '../engine/bots';
import { capitalize, capturedBetween, dieFace, finishedCounts, pieceRef, piecesPerPlayer, placeText } from '../engine/ludo';
import { dropTargets } from '../engine/drop';
import { deltaOf, deltaText, harvestView, moveLabel } from '../engine/harvest';
import { boardOf, cellText, winLineOf } from '../engine/mnk';
import { buildRecord, parseRecord } from '../engine/record';
import { effectiveParams, isBoardGame, isGameId, isGridGame, type GameId } from '../engine/specs';
import { kalahTargets, kalahView } from '../engine/kalah';
import { nimStart } from '../engine/nim';
import { isRaceGame, progressOf, rollOf, rollTotal, urHomeCount, waitOf } from '../engine/race';
import { oAnQuanTargets, oAnQuanView } from '../engine/oAnQuan';
import { dotsTargets, dotsView } from '../engine/dots';
import { chessLikeTargets, isChessLike, pieceCount } from '../engine/chessLike';
import { sideName, sideOf } from '../engine/sides';
import { DRAUGHTS_SIZE, draughtsTargets, draughtsView } from '../engine/draughts';
import { morrisTargets, morrisView } from '../engine/morris';
import { reversiTargets, reversiView } from '../engine/reversi';
import { mustFeed, owareView } from '../engine/oware';
import { HUNT_SIZE, huntTargets, huntView, isHuntGame } from '../engine/hunt';
import { isStepGame, stepTargets, stepView } from '../engine/steps';
import { buildTurns, isYou, symbolOf, turnSentence, whoName, type Turn } from '../engine/turns';
import type { Locale } from '../i18n';
import { play, type PlayDict } from '../i18n/play';
import { loginHref, watchMe, type AuthState, type MeUser } from '../lib/auth';
import { exportUrl, savePayload, saveToArchive } from '../lib/archive';
import { AutoSaver, type SaveStatus } from '../lib/autosave';
import { FEATURES } from '../lib/features';
import { parseMatchQuery } from '../lib/matches';
import { online } from '../i18n/online';

/**
 * Độ trễ (ms) để mắt kịp theo: trước nước của bot / kết quả xúc xắc / bỏ lượt, mỗi bước rải hạt (`step`) và thời gian
 * trượt một quân (`move`).
 */
const DELAY: Record<Speed, { bot: number; chance: number; pass: number; step: number; move: number }> = {
  slow: { bot: 1400, chance: 1100, pass: 2200, step: 700, move: 800 },
  normal: { bot: 700, chance: 700, pass: 1500, step: 360, move: 450 },
  fast: { bot: 150, chance: 150, pass: 700, step: 130, move: 180 },
  instant: { bot: 0, chance: 0, pass: 250, step: 0, move: 0 },
};
/** Bước bốc và bước ăn dừng lâu hơn bước rải. */
const PAUSE: Record<SowStep['kind'], number> = { pickup: 1.4, drop: 1, capture: 2, hop: 0.8 };

/** Nước đang được phát lại; `at`: chỉ số thế trước nước đó. */
type Playback = SowStep & { at: number; before: Snapshot; move: Move };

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
  /** Mã của ván trong lịch sử trên máy chủ; ván mới và nhánh rẽ có mã mới. */
  saveId: string;
  /** Số nước có sẵn khi mở ván hoặc rẽ nhánh; chỉ ván có thêm nước sau đó mới được lưu. */
  openedAt: number;
  /** Thời gian nghĩ (ms) của từng nước; `priorThinkMs`: tổng mỗi ghế trước khi mở lại ván từ lịch sử. */
  thinkMs: number[];
  priorThinkMs: number[];
}

type HumanStep =
  | { kind: 'place' }
  /** Caro thả quân: cột → ô đích, từ nước hợp lệ của engine. */
  | { kind: 'drop'; targets: Map<number, number> }
  /** Mùa vụ: tung xúc xắc, hoặc xây/đổi/kết thúc lượt. */
  | { kind: 'harvest'; choices: HarvestChoices }
  /** Game bàn cờ (`BOARD_GAME_IDS`): nước hợp lệ của engine; bàn tự ánh xạ hố/ô/cạnh/quân → nước đi. */
  | { kind: 'board'; legal: Move[] }
  | { kind: 'roll'; move: Move }
  | { kind: 'pieces'; options: PieceOption[] }
  | { kind: 'pass' };

function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/** Người chơi đã đi nước nào từ khi mở ván chưa (ván dở không có nước nào của người thì không đáng lưu). */
function humanMoved(s: Session): boolean {
  return s.states.slice(s.openedAt, -1).some((st) => s.seats[st.currentPlayer] === 'human' && snapshotOf(st).chance === null);
}

function saveBody(s: Session, userId: string): string {
  const last = s.states[s.states.length - 1]!;
  const snap = snapshotOf(last);
  const record = buildRecord({
    gameId: s.gameId,
    params: s.params,
    specHash: s.specHash,
    seed: s.seed,
    players: s.players,
    moves: last.moves,
    result: snap.terminal ? { winner: snap.winner, returns: snap.returns ?? [] } : null,
    seats: s.seats,
  });
  const think = s.seats.map((_, p) => s.thinkMs.reduce((sum, ms, i) => (s.states[i]!.currentPlayer === p ? sum + ms : sum), s.priorThinkMs[p] ?? 0));
  // `states[i]` là thế trận trước nước `i`.
  const counts = s.seats.map((_, p) =>
    last.moves.filter((m, i) => m.action !== 'chance' && m.action !== 'pass' && s.states[i]!.currentPlayer === p).length,
  );
  return JSON.stringify(savePayload(s.saveId, record, snap.terminal, s.seats, think, userId, counts));
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

/** Lý do hoà của game bàn cờ. */
function boardDrawText(gameId: GameId, params: GameParams, snap: Snapshot, L: PlayDict): string {
  if (gameId === 'reversi') return L.drawEqualPieces;
  if (gameId !== 'nine-mens-morris' && gameId !== 'draughts' && gameId !== 'co-ganh' && !isHuntGame(gameId) && !isChessLike(gameId)) return L.drawScore;
  const seen = snap.history ?? [];
  const now = seen[seen.length - 1];
  if (gameId === 'co-ganh' && snap.move_count >= effectiveParams('co-ganh', {})['max_moves']!) return L.drawMaxMoves(snap.move_count);
  if (seen.filter((k) => k === now).length >= 3) return L.drawRepetition;
  const quiet = snap.vars.global['quiet'] ?? 0;
  const { counting, count, count_limit: limit } = snap.vars.global;
  if (gameId === 'makruk' && counting && count! > limit! && !snap.royal?.stuck && pieceCount(snap, 0) + pieceCount(snap, 1) > 2) return L.drawCount(limit!);
  if (isChessLike(gameId) && quiet < effectiveParams(gameId, params)['quiet_limit']!) return snap.royal?.stuck ? L.drawStalemate : L.drawMaterial;
  return L.drawQuiet(quiet);
}

/** Dòng nhắc việc cần làm của các game bàn cờ; `must`: việc bắt buộc cần báo cả cho trình đọc màn hình. */
function pieceTurnText(gameId: GameId, snap: Snapshot, legal: readonly Move[], who: string, locale: Locale): { text: string; must: boolean } | null {
  const L = play[locale];
  if (gameId === 'nine-mens-morris') {
    if (snap.phase === 'remove') return { text: capitalize(L.morrisRemove(who)), must: true };
    return { text: morrisView(snap).hand[(snap.current_player ?? 0) as 0 | 1] > 0 ? L.morrisPlace(who) : L.morrisMove(who), must: false };
  }
  if (gameId === 'reversi') {
    return reversiTargets(legal).pass ? { text: capitalize(L.reversiMustPass(who)), must: true } : { text: L.reversiTurn(who), must: false };
  }
  if (gameId === 'draughts') {
    const { chain } = draughtsView(snap);
    if (chain !== null) return { text: capitalize(L.draughtsChain(who, cellText(chain, DRAUGHTS_SIZE, locale))), must: true };
    return draughtsTargets(legal).mustCapture ? { text: L.draughtsMust(who), must: true } : { text: L.draughtsTurn(who), must: false };
  }
  if (gameId === 'nim') return { text: L.nimTurn(who), must: false };
  if (gameId === 'congkak') return { text: L.kalahTurn(who), must: false };
  if (gameId === 'royal-game-of-ur') return snap.phase === 'move' ? { text: capitalize(L.raceChoose(who, snap.vars.global['roll'] ?? 0)), must: true } : null;
  if (gameId === 'oware') return mustFeed(snap) ? { text: L.owareFeed(who), must: true } : { text: L.kalahTurn(who), must: false };
  if (gameId === 'co-ganh' && snap.phase === 'forced') return { text: L.ganhForced(who), must: true };
  if (isStepGame(gameId)) return { text: L.draughtsTurn(who), must: false };
  if (isHuntGame(gameId)) {
    const { chain, hand } = huntView(snap);
    const t = huntTargets(gameId, legal);
    if (chain !== null && t.stop) return { text: L.huntMayGoOn(capitalize(who)), must: true };
    if (chain !== null) return { text: capitalize(L.draughtsChain(who, cellText(chain, HUNT_SIZE[gameId].cols, locale))), must: true };
    if (t.places.size) return { text: L.huntPlace(who, hand), must: false };
    return t.mustCapture ? { text: L.draughtsMust(who), must: true } : { text: L.draughtsTurn(who), must: false };
  }
  if (isChessLike(gameId)) {
    const inCheck = (snap.royal?.check ?? null) !== null;
    // Makruk: số đang đếm là một phần của thế cờ nên luôn hiện khi đã bắt đầu.
    const v = snap.vars.global;
    const count = gameId === 'makruk' && v['counting'] ? ` · ${L.makrukCount(sideName(sideOf(gameId, v['counter']!)!, locale), v['count']!, v['count_limit']!)}` : '';
    return { text: (inCheck ? L.turnInCheck(who) : L.draughtsTurn(who)) + count, must: inCheck };
  }
  return null;
}

function resultText(gameId: GameId, params: GameParams, snap: Snapshot, seats: readonly SeatKind[], locale: Locale): string {
  const L = play[locale];
  if (snap.winner === null) return isGridGame(gameId) ? L.drawFull : isBoardGame(gameId) ? boardDrawText(gameId, params, snap, L) : L.noWinner;
  if (isYou(snap.winner, seats)) return L.youWin;
  return L.wins(capitalize(whoName(gameId, snap.winner, seats, locale)));
}

type SetupStep = 'pick' | 'setup';
/** Khoá trong `history.state` của mục "đã chọn game" (bước thiết lập). */
const PICKED = 'gmPicked';

function pickedGame(state: unknown): GameId | null {
  const id = (state as Record<string, unknown> | null)?.[PICKED];
  return typeof id === 'string' && isGameId(id) ? id : null;
}

/** Địa chỉ trang luật theo game (dựng từ nội dung Hướng dẫn lúc build). */
export type GuideLinks = Partial<Record<GameId, string>>;

/** /play (vi) và /en/play (en): bắt buộc đăng nhập; đã đăng nhập thì vào trang chơi. */
export default function PlayApp({ locale = 'vi', guides = {} }: { locale?: Locale; guides?: GuideLinks }) {
  const L = play[locale];
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });
  const [next, setNext] = useState('/play');
  const [authError, setAuthError] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const err = q.get('auth_error');
    if (err) {
      setAuthError(L.authError(err) ?? L.loginFailed);
      q.delete('auth_error');
    }
    const qs = q.toString();
    setNext(location.pathname + (qs ? `?${qs}` : ''));
    return watchMe(setAuth);
  }, []);

  if (auth.status === 'signed-in') return <PlayGame key={auth.user.id} user={auth.user} guides={guides} locale={locale} />;
  if (auth.status === 'loading') {
    return (
      <div className="wrap play-gate" aria-busy="true">
        <h1>{L.play}</h1>
        <p className="muted" role="status">{L.checkingLogin}</p>
      </div>
    );
  }
  return (
    <div className="wrap play-gate"><div className="card auth-card">
      <h1>{L.loginToPlay}</h1>
      {authError && <p className="error" role="alert">{authError}</p>}
      {auth.status === 'unavailable' ? (
        <>
          <p className="error">{L.serverUnavailable}</p>
          <button type="button" className="btn" onClick={() => location.reload()}>{L.retry}</button>
        </>
      ) : (
        <>
          <p>{L.loginPitch}</p>
          <a className="btn btn-primary btn-lg" href={loginHref(next, locale)}>{L.login}</a>
        </>
      )}
    </div></div>
  );
}

function PlayGame({ user, guides, locale }: { user: MeUser; guides: GuideLinks; locale: Locale }) {
  const L: PlayDict = play[locale];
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
  const [rolling, setRolling] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  /** Bản nháp thiết lập trong hộp thoại "Ván mới" (chỉ ghi vào settings khi bắt đầu). */
  const [draft, setDraft] = useState<Settings>(DEFAULT_SETTINGS);
  /** Màn rộng hiện cả danh sách game, thế mở đầu và thiết lập cùng lúc; màn hẹp đi hai bước `step`. */
  const wide = useWide();
  const pickerRef = useRef<HTMLFieldSetElement>(null);
  /** Hai bước của "Ván mới": chọn game (`pick`) rồi thiết lập (`setup`); trang và hộp thoại có bước riêng. */
  const [step, setStep] = useState<SetupStep>('pick');
  const [dialogStep, setDialogStep] = useState<SetupStep>('setup');
  /** Chỉ chuyển focus khi người chơi đổi bước, không phải lúc mở trang hay mở hộp thoại. */
  const stepMoved = useRef(false);
  const dialogMoved = useRef(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus | null>(null);
  const [savedKey, setSavedKey] = useState(0);
  const saver = useMemo(
    () =>
      new AutoSaver(saveToArchive, (s) => {
        setSaveStatus((cur) => (s.id === sessionRef.current?.saveId ? s : cur));
        if (s.state === 'saved') setSavedKey((n) => n + 1);
      }),
    [],
  );
  const humanSince = useRef(0);
  const token = useRef(0);
  const sessionRef = useRef<Session | null>(null);
  const [playback, setPlayback] = useState<Playback | null>(null);
  /** Đang phát lại: vòng lượt chờ, không tính nước mới. */
  const busy = useRef(false);
  /** Dừng phát lại đang chạy (bỏ qua, hoặc đổi ván). */
  const skip = useRef<(() => void) | null>(null);
  const speedRef = useRef<Speed>(DEFAULT_SETTINGS.speed);
  speedRef.current = settings.speed;

  const stopPlayback = useCallback(() => {
    skip.current?.();
    busy.current = false;
    setPlayback(null);
  }, []);

  /** Phát từng bước của nước `move` đi từ `from` (thế thứ `at`); đổi tốc độ có tác dụng ngay ở bước sau. */
  const animate = useCallback(
    async (from: GameState, move: Move, at: number, my: number, replay = false) => {
      const gameId = sessionRef.current?.gameId;
      if (!gameId || !isStepped(gameId) || (!replay && speedRef.current === 'instant')) return;
      busy.current = true;
      let stopped = false;
      let wake = () => {};
      const stop = () => {
        stopped = true;
        wake();
      };
      skip.current = stop;
      try {
        const before = snapshotOf(from);
        for (const step of playSteps(gameId, before, await engine.trace(from, move))) {
          if (stopped || my !== token.current) break;
          setPlayback({ ...step, at, before, move });
          const speed = speedRef.current;
          if (speed === 'instant' && !replay) break;
          await new Promise<void>((resolve) => {
            wake = resolve;
            setTimeout(resolve, DELAY[speed === 'instant' ? 'fast' : speed].step * PAUSE[step.kind]);
          });
        }
      } finally {
        if (skip.current === stop) {
          skip.current = null;
          busy.current = false;
          setPlayback(null);
        }
      }
    },
    [engine],
  );
  const rollBtn = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const newGameBtn = useRef<HTMLButtonElement>(null);
  const settingsLoaded = useRef(false);
  /** Chế độ ở bước "trước ván": với bot / trên máy này, hoặc trực tuyến (`?mode=online`, link mời `?match=`). */
  const [mode, setMode] = useState<PlayMode>('local');
  const [room, setRoom] = useState<RoomTarget | null>(null);
  useEffect(() => {
    if (!FEATURES.online) return;
    const q = parseMatchQuery(location.search);
    if (q.matchId) setRoom({ matchId: q.matchId, invite: q.invite });
    if (q.matchId || new URLSearchParams(location.search).get('mode') === 'online') setMode('online');
  }, []);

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
      // Link sâu (?game=&rule=&vs=&level=..., xem lib/playLink.ts) thắng thiết lập đã lưu.
      const saved = loadSettings();
      let next = applyPlayQuery(saved, location.search);
      // Link đã chỉ game, hoặc tải lại trang đang ở bước thiết lập: vào thẳng bước 2.
      // Chỉ khi tải lại hoặc Back/Forward: bấm lại link "Chơi" (cùng địa chỉ) thì trình duyệt giữ `history.state` nhưng
      // người chơi muốn về danh sách.
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const kept = nav && nav.type !== 'navigate' ? pickedGame(history.state) : null;
      if (kept) next = { ...next, gameId: kept };
      // Dấu "đã chọn" còn sót thì xoá, không thì Back từ bước 2 lại nhảy sang game cũ.
      if (!kept && pickedGame(history.state)) history.replaceState({ ...history.state, [PICKED]: null }, '');
      if (kept || next !== saved) setStep('setup');
      setSettings(next);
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

  // Nút Back/Forward của trình duyệt đi giữa hai bước.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const id = pickedGame(e.state);
      stepMoved.current = true;
      if (id) setSettings((s) => ({ ...s, gameId: id }));
      setStep(id ? 'setup' : 'pick');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Mục "Đã lưu" ở thanh điều hướng khi đang trong ván: mở cột biên bản, nơi có danh sách ván đã lưu.
  useEffect(() => {
    const onHash = () => location.hash === SAVED_HASH && setSettings((s) => ({ ...s, showMoves: true }));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  function pickGame(gameId: GameId) {
    if (wide) {
      // Không thêm mục lịch sử cho mỗi lần đổi game; link sâu thì bỏ tham số để tải lại không quay về game cũ.
      history.replaceState(pickedGame(history.state) ? { ...history.state, [PICKED]: gameId } : history.state, '', location.pathname);
      setSettings((s) => ({ ...s, gameId }));
      setStep('setup');
      return;
    }
    stepMoved.current = true;
    history.pushState({ ...history.state, [PICKED]: gameId }, '');
    setSettings((s) => ({ ...s, gameId }));
    setStep('setup');
  }

  function changeGame() {
    if (wide) {
      // Danh sách đang hiện sẵn: đưa focus về game đang chọn (hoặc ô tìm nếu game đó đang bị lọc).
      const list = pickerRef.current;
      (list?.querySelector<HTMLElement>('[aria-current]') ?? list?.querySelector('input'))?.focus();
      return;
    }
    stepMoved.current = true;
    // Đã tới bước 2 từ danh sách thì lùi lại; vào thẳng bằng link thì bỏ tham số để tải lại không nhảy về bước 2.
    if (pickedGame(history.state)) history.back();
    else {
      history.replaceState(history.state, '', location.pathname);
      setStep('pick');
    }
  }

  /** Ghi ván hiện tại vào lịch sử nếu đã xong, hoặc đang dở và người chơi đã đi. Gọi nhiều lần không tạo bản trùng. */
  const saveCurrent = useCallback(
    (keepalive = false) => {
      const s = sessionRef.current;
      if (!s || !saver.pending(s.saveId, s.states.length - 1) || !(s.terminal || humanMoved(s))) return;
      void saver.save({ id: s.saveId, moves: s.states.length - 1, body: saveBody(s, user.id) }, keepalive);
    },
    [saver, user.id],
  );
  useEffect(() => {
    if (session?.terminal) saveCurrent();
  }, [session?.terminal, session?.saveId, saveCurrent]);
  // Rời trang: `visibilitychange` là sự kiện cuối chắc chắn có trên điện thoại; `pagehide` cho trình duyệt cũ.
  useEffect(() => {
    const leave = () => saveCurrent(true);
    const hidden = () => document.visibilityState === 'hidden' && leave();
    const online = () => saver.retryFailed();
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', leave);
    window.addEventListener('online', online);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('online', online);
    };
  }, [saver, saveCurrent]);
  useEffect(() => {
    if (human) humanSince.current = performance.now();
  }, [human]);

  const startGame = useCallback(
    async (g: GameId, p: GameParams, players: number, seatKinds: SeatKind[]) => {
      saveCurrent();
      token.current += 1;
      const my = token.current;
      engine.cancel();
      stopPlayback();
      setError(null);
      setHuman(null);
      setThinking(null);
      setPaused(false);
      setStarting(true);
      setAlertText('');
      try {
        const seed = newSeed();
        const [s0, specHash] = await Promise.all([engine.newGame(g, p, seed, players), engine.specHash(g, p)]);
        if (my !== token.current) return;
        commit({
          gameId: g,
          params: p,
          players,
          seats: seatKinds,
          seed,
          specHash,
          states: [s0],
          turns: [],
          terminal: false,
          result: null,
          saveId: crypto.randomUUID(),
          openedAt: 0,
          thinkMs: [],
          priorThinkMs: [],
        });
        setView(0);
        setStatus(L.newGameStatus(gameTitle(g, locale), players));
        requestAnimationFrame(() => stageRef.current?.focus());
      } catch (e) {
        if (!isAbort(e)) setError((e as Error).message);
      } finally {
        if (my === token.current) setStarting(false);
      }
    },
    [engine, commit, saveCurrent, stopPlayback, L, locale],
  );

  function startFrom(s: Settings) {
    if (paramErrorOf(s)) return;
    setSettings(s);
    void startGame(s.gameId, setupParams(s), playersOf(s), seatsOf(s));
  }

  function openNewGame() {
    setDraft(session ? { ...settings, gameId: session.gameId } : settings);
    setDialogOpen(true);
    setDialogStep('setup');
    dialogMoved.current = false;
    dialogRef.current?.showModal();
  }

  function closeNewGame() {
    dialogRef.current?.close();
  }

  /** Bỏ ván với bot đang chơi, chuyển sang sảnh chơi trực tuyến. */
  function goOnline() {
    saveCurrent();
    token.current += 1;
    engine.cancel();
    stopPlayback();
    closeNewGame();
    commit(null);
    setRoom(null);
    setMode('online');
  }

  function changeMode(m: PlayMode) {
    setMode(m);
    if (m === 'local') history.replaceState(history.state, '', location.pathname);
  }

  const modeTabs = FEATURES.online ? <ModeTabs mode={mode} onChange={changeMode} locale={locale} /> : null;

  /** Áp một nước lên state mới nhất của ván (nếu ván chưa đổi) rồi cập nhật lượt và thông báo. */
  const push = useCallback(
    async (move: Move, my: number, thinkMs = 0) => {
      const cur = sessionRef.current;
      if (!cur || my !== token.current) return;
      const last = cur.states[cur.states.length - 1]!;
      const next = await engine.apply(last, move);
      if (my !== token.current || sessionRef.current !== cur) return;
      setHuman(null);
      await animate(last, move, cur.states.length - 1, my);
      if (my !== token.current || sessionRef.current !== cur) return;
      const snap = snapshotOf(next);
      const states = [...cur.states, next];
      const turns = buildTurns(cur.gameId, states, cur.turns, locale);
      const terminal = snap.terminal;
      const updated: Session = {
        ...cur,
        states,
        turns,
        terminal,
        result: terminal ? (snap.returns ?? null) : null,
        thinkMs: [...cur.thinkMs, thinkMs],
      };
      commit(updated);
      setView((v) => (v === cur.states.length - 1 ? states.length - 1 : v));
      setHuman(null);
      // Thông báo: gom cả lượt của bot (hoặc người chơi kia khi chơi người với người) thành một câu khi lượt đó xong.
      const done = turns.length > cur.turns.length || terminal ? turns[terminal ? turns.length - 1 : turns.length - 2] : undefined;
      const humans = cur.seats.filter((k) => k === 'human').length;
      if (done && (cur.seats[done.seat] !== 'human' || humans > 1)) {
        const nextSeat = snap.current_player;
        const tail = !terminal && nextSeat !== null && cur.seats[nextSeat] === 'human' ? L.nextTurn(whoName(cur.gameId, nextSeat, cur.seats, locale)) : '';
        setStatus(turnSentence(cur.gameId, done, cur.seats, locale) + tail);
      }
      if (terminal) setAlertText(L.gameOver(resultText(cur.gameId, cur.params, snap, cur.seats, locale)));
    },
    [engine, commit, animate, L, locale],
  );

  const delays = DELAY[settings.speed];

  /** Game rải hạt: ô hạt cuối sẽ rơi vào nếu đi nước đang rê chuột hoặc focus; engine tính (biến `pos`). */
  const [preview, setPreview] = useState<number | null>(null);
  const previewSeq = useRef(0);
  const previewMove = useCallback(
    (move: Move | null) => {
      const seq = ++previewSeq.current;
      const cur = sessionRef.current;
      if (!move || !cur) return setPreview(null);
      engine
        .apply(cur.states[cur.states.length - 1]!, move)
        .then((next) => seq === previewSeq.current && setPreview(snapshotOf(next).vars.global['pos'] ?? null))
        .catch(() => undefined);
    },
    [engine],
  );
  // Sang thế khác thì bỏ xem trước.
  useEffect(() => previewMove(null), [session, view, human, previewMove]);

  // Vòng lượt: xúc xắc, bot, hoặc chờ người.
  useEffect(() => {
    if (!session || session.terminal || paused || busy.current) return;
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
        const t0 = performance.now();
        const mv = await engine.botMove(st, kind);
        if (!ok()) return;
        setThinking(null);
        await push(mv, my, performance.now() - t0);
        return;
      }
      if (session.gameId === 'mnk') {
        setHuman({ kind: 'place' });
        return;
      }
      const legal = await engine.legalMoves(st);
      if (!ok()) return;
      /** Chờ người chơi gieo xúc xắc; đưa focus tới nút gieo nếu đang ở trong bàn. */
      const waitForRoll = (move: Move) => {
        setHuman({ kind: 'roll', move });
        const active = document.activeElement;
        if (!active || active === document.body || stageRef.current?.contains(active)) {
          requestAnimationFrame(() => rollBtn.current?.focus());
        }
      };
      /** Không đi được: báo, chờ một nhịp rồi tự bỏ lượt. */
      const passTurn = async (move: Move, rolled: number | string) => {
        setHuman({ kind: 'pass' });
        setStatus(L.passStatus(capitalize(whoName(session.gameId, seat, session.seats, locale)), rolled));
        await sleep(delays.pass);
        if (ok()) await push(move, my);
      };
      if (session.gameId === 'mnk-gravity') {
        setHuman({ kind: 'drop', targets: dropTargets(legal, snap.board.cols) });
        return;
      }
      if (isRaceGame(session.gameId) && legal.length === 1 && legal[0]!.action === 'roll') {
        waitForRoll(legal[0]!);
        return;
      }
      if (isRaceGame(session.gameId) && legal.length === 1 && legal[0]!.action === 'pass') {
        await passTurn(legal[0]!, snap.vars.global['roll'] ?? '');
        return;
      }
      if (isBoardGame(session.gameId)) {
        setHuman({ kind: 'board', legal });
        const note = pieceTurnText(session.gameId, snap, legal, whoName(session.gameId, seat, session.seats, locale), locale);
        // Việc bắt buộc (bắt quân, ăn, bỏ lượt): đọc lên; vẫn là người vừa đi thì chưa có câu tả lượt nào để nối vào.
        if (note?.must) setStatus((s) => (snap.last_mover === seat ? `${note.text}.` : `${s} ${note.text}.`));
        return;
      }
      if (session.gameId === 'harvest') {
        const who = capitalize(whoName('harvest', seat, session.seats, locale));
        const roll = legal.find((m) => m.action === 'roll') ?? null;
        const end = legal.find((m) => m.action === 'end') ?? null;
        const options: HarvestOption[] = [];
        for (const mv of legal) {
          if (mv.action !== 'build' && mv.action !== 'trade') continue;
          // Tác dụng của nước do engine tính: áp thử rồi so State.
          const ds = deltaOf(snap, snapshotOf(await engine.apply(st, mv)), seat);
          options.push({ move: mv, label: moveLabel(mv, locale, ds), effect: deltaText(ds, locale), group: mv.action === 'build' ? 'build' : 'trade' });
        }
        if (!ok()) return;
        setHuman({ kind: 'harvest', choices: { roll, end, options } });
        if (roll) {
          const active = document.activeElement;
          if (!active || active === document.body || stageRef.current?.contains(active)) {
            requestAnimationFrame(() => stageRef.current?.querySelector<HTMLButtonElement>('.harvest .dice-row .btn-primary')?.focus());
          }
        } else {
          const perTurn = effectiveParams('harvest', session.params)['actions_per_turn']!;
          setStatus(L.harvestChoose(who, Math.max(0, perTurn - harvestView(snap).actions)));
        }
        return;
      }
      const who = capitalize(whoName('ludo', seat, session.seats, locale));
      const lastMove = st.moves[st.moves.length - 1];
      const face = lastMove ? dieFace(lastMove) : null;
      if (legal.length === 1 && legal[0]!.action === 'roll') {
        waitForRoll(legal[0]!);
        return;
      }
      if (legal.length === 1 && legal[0]!.action === 'pass') {
        await passTurn(legal[0]!, face ?? snap.vars.global['roll'] ?? '');
        return;
      }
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
      if (!ok()) return;
      setHuman({ kind: 'pieces', options });
      setStatus(L.choosePiece(who, snap.vars.global['roll'] ?? '', options.length));
    };
    run().catch((e) => {
      if (isAbort(e) || !ok()) return;
      setThinking(null);
      setRolling(false);
      setError((e as Error).message);
      setAlertText(L.engineError((e as Error).message));
    });
    return () => {
      live = false;
    };
  }, [session, paused, engine, push, delays, L, locale]);

  // Đồng hồ cho chỉ báo "bot đang nghĩ" (hiện nút Dừng sau 1 giây).
  useEffect(() => {
    if (thinking === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [thinking]);

  function onHumanMove(move: Move) {
    if (!session || view !== session.states.length - 1) return;
    setHuman(null);
    void push(move, token.current, performance.now() - humanSince.current).catch((e) => !isAbort(e) && setError((e as Error).message));
  }

  function togglePause() {
    if (paused) {
      setPaused(false);
      return;
    }
    // Nước đang rải thì cho rải xong rồi mới dừng.
    if (!busy.current) {
      token.current += 1;
      engine.cancel();
    }
    setThinking(null);
    setRolling(false);
    setPaused(true);
    setStatus(L.pausedStatus);
  }

  /** Rẽ nhánh: bỏ các nước sau vị trí đang xem rồi chơi tiếp. */
  function continueFromHere() {
    if (!session) return;
    token.current += 1;
    engine.cancel();
    stopPlayback();
    const states = session.states.slice(0, view + 1);
    const snap = snapshotOf(states[states.length - 1]!);
    // Nhánh mới là một ván khác: ván gốc trong lịch sử (nếu đã lưu) giữ nguyên.
    const saveId = crypto.randomUUID();
    saver.mark(saveId, view);
    commit({
      ...session,
      states,
      turns: buildTurns(session.gameId, states, [], locale),
      terminal: snap.terminal,
      result: snap.terminal ? snap.returns : null,
      saveId,
      openedAt: view,
      thinkMs: session.thinkMs.slice(0, view),
      priorThinkMs: [],
    });
    setThinking(null);
    setHuman(null);
    setPaused(false);
    setStatus(L.continuedFrom(view));
  }

  /** Mở ván để xem lại từ JSON `CoreRecord` (tệp JSON cũ, hoặc ván GMN1 do GameArchive đổi sang). */
  async function openRecordText(text: string, saved?: SavedRef) {
    saveCurrent();
    token.current += 1;
    const my = token.current;
    engine.cancel();
    stopPlayback();
    setError(null);
    try {
      const rec = parseRecord(text);
      const hash = await engine.specHash(rec.gameId, rec.params);
      if (hash !== rec.specHash) throw new Error(L.specMismatch);
      let s = await engine.newGame(rec.gameId, rec.params, rec.seed, rec.players);
      const states = [s];
      for (const [i, mv] of rec.moves.entries()) {
        try {
          s = await engine.apply(s, mv);
        } catch (e) {
          throw new Error(L.badMove(i + 1, (e as Error).message));
        }
        states.push(s);
      }
      if (my !== token.current) return;
      const snap = snapshotOf(s);
      const seatKinds = rec.seats ?? new Array<SeatKind>(rec.players).fill('human');
      const saveId = saved?.id ?? crypto.randomUUID();
      saver.mark(saveId, rec.moves.length);
      commit({
        gameId: rec.gameId,
        params: rec.params,
        players: rec.players,
        seats: seatKinds,
        seed: rec.seed,
        specHash: hash,
        states,
        turns: buildTurns(rec.gameId, states, [], locale),
        terminal: snap.terminal,
        result: snap.terminal ? snap.returns : null,
        saveId,
        openedAt: rec.moves.length,
        thinkMs: rec.moves.map(() => 0),
        priorThinkMs: saved?.thinkMs ?? [],
      });
      setView(0);
      setPaused(!snap.terminal && seatKinds.some((k) => k !== 'human'));
      setHuman(null);
      setSettings((x) => ({ ...x, showMoves: true }));
      closeNewGame();
      setStatus(L.opened(gameTitle(rec.gameId, locale), rec.moves.length));
    } catch (e) {
      if (!isAbort(e)) setError((e as Error).message);
    }
  }

  const archive = (
    <GameArchive userId={user.id} savedKey={savedKey} onOpen={(text, saved) => void openRecordText(text, saved)} locale={locale} />
  );

  const dialog = (
    <dialog
      ref={dialogRef}
      className={`setup-dialog${dialogStep === 'pick' ? ' is-picking' : ''}`}
      aria-labelledby="newgame-title"
      onClose={() => {
        setDialogOpen(false);
        newGameBtn.current?.focus();
      }}
    >
      <div className="dialog-head">
        <h2 id="newgame-title">{L.newGame}</h2>
        <IconButton icon="close" variant="ghost" label={L.close} onClick={closeNewGame} />
      </div>
      {dialogOpen &&
        (dialogStep === 'pick' ? (
          <GamePicker
            value={draft.gameId}
            locale={locale}
            focusOnMount={dialogMoved.current}
            onPick={(gameId) => {
              dialogMoved.current = true;
              setDraft((d) => ({ ...d, gameId }));
              setDialogStep('setup');
            }}
          />
        ) : (
          <GameSetup
            key={draft.gameId}
            value={draft}
            onChange={setDraft}
            locale={locale}
            focusOnMount={dialogMoved.current}
            onChangeGame={() => {
              dialogMoved.current = true;
              setDialogStep('pick');
            }}
            onStart={() => {
              closeNewGame();
              startFrom(draft);
            }}
          />
        ))}
      {FEATURES.online && (
        <p className="dialog-alt">
          <button type="button" className="btn btn-sm" onClick={goOnline}>{online[locale].playOnline}</button>
        </p>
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
  if (FEATURES.online && !session && mode === 'online') return <OnlineMatch user={user} locale={locale} initial={room} modeTabs={modeTabs} />;
  if (!session) {
    return (
      <>
        <PlayBar title={L.newGame}>
          {modeTabs}
          {archive}
        </PlayBar>
        <div className="wrap">
          {starting && <p className="hint new-game-note" role="status">{L.loadingEngine}</p>}
          {error && <p className="error new-game-note" role="alert">{error}</p>}
          <div className="new-game" aria-busy={starting || !configReady || undefined}>
            {!configReady && <p className="muted" role="status">{L.loading}</p>}
            {configReady && (wide || step === 'pick') && (
              <GamePicker ref={pickerRef} value={settings.gameId} onPick={pickGame} focusOnMount={!wide && stepMoved.current} locale={locale} />
            )}
            {configReady && (wide || step === 'setup') && (
              <GameSetup
                key={settings.gameId}
                value={settings}
                onChange={setSettings}
                onStart={() => startFrom(settings)}
                onChangeGame={changeGame}
                focusOnMount={!wide && stepMoved.current}
                guideHref={guides[settings.gameId]}
                preview={
                  wide && (
                    <BoardPreview
                      engine={engine}
                      gameId={settings.gameId}
                      params={paramErrorOf(settings) ? null : setupParams(settings)}
                      names={seatsOf(settings).map((_, p) => capitalize(symbolOf(settings.gameId, p, locale)))}
                      locale={locale}
                    />
                  )
                }
                locale={locale}
              />
            )}
          </div>
        </div>
        {live}
      </>
    );
  }

  // ---------- Bước 2: trong ván ----------
  const sg = session.gameId;
  const latest = session.states.length - 1;
  const isLatest = view === latest;
  const viewing = session.states[Math.min(view, latest)]!;
  const frame = playback && (playback.at === view || playback.at < view) ? playback : null;
  const snap = frame?.snap ?? snapshotOf(viewing);
  // Xúc xắc hiện mặt của nước đang phát, không phải của thế đang xem.
  const diceMoves = frame ? [...session.states[frame.at]!.moves, frame.move] : viewing.moves;
  const activeSeat = !snap.terminal ? snap.current_player : null;
  const humanTurn = isLatest && !session.terminal && !paused && !playback && human !== null;
  const thinkingLong = thinking !== null && now - thinking > 1000;
  const shownSeats = session.seats;
  const humans = shownSeats.filter((x) => x === 'human').length;

  let turnText = starting ? L.settingUp : '';
  if (frame && activeSeat !== null) {
    const who = capitalize(whoName(sg, activeSeat, session.seats, locale));
    turnText = frame.kind === 'hop' ? L.moving(who) : frame.hand > 0 ? L.sowingHand(who, frame.hand) : L.sowing(who);
  } else if (!isLatest) turnText = L.reviewing(view, latest);
  else if (session.terminal) turnText = resultText(sg, session.params, snap, session.seats, locale);
  else if (paused) turnText = L.paused;
  else if (activeSeat !== null) {
    const name = whoName(sg, activeSeat, session.seats, locale);
    const who = capitalize(name);
    if (session.seats[activeSeat] !== 'human') turnText = L.isThinking(who);
    else if (human?.kind === 'roll') turnText = L.turnRoll(name);
    else if (human?.kind === 'pieces') turnText = L.rolledChoose(who, snap.vars.global['roll'] ?? '');
    else if (human?.kind === 'pass') turnText = L.noMoveTurn(who);
    else if (sg === 'harvest') turnText = snap.phase === 'roll' ? L.harvestTurnRoll(name) : L.harvestTurnBuild(name);
    else if (sg === 'kalah') turnText = L.kalahTurn(name);
    else if (sg === 'o-an-quan') turnText = L.oaqTurn(name);
    else if (sg === 'dots-and-boxes') turnText = L.dotsTurn(name);
    else turnText = isGridGame(sg) ? L.turnMnk(name) : (pieceTurnText(sg, snap, human?.kind === 'board' ? human.legal : [], name, locale)?.text ?? L.turnLudo(name));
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
    if (!isGridGame(sg)) return null;
    const k = effectiveParams(sg, session.params)['k']!;
    return { rows: snap.board.rows, cols: snap.board.cols, k, cells: boardOf(snap), winLine: winLineOf(snap, k) };
  })();
  const ludoFace = (() => {
    if (sg !== 'ludo') return null;
    for (let i = diceMoves.length - 1; i >= 0; i--) {
      const f = dieFace(diceMoves[i]!);
      if (f !== null) return f;
      if (diceMoves[i]!.action === 'roll') return null;
    }
    return null;
  })();
  const raceFaces = isRaceGame(sg) ? rollOf(sg, diceMoves) : null;
  const rolledTotal = raceFaces ? rollTotal(raceFaces) : ludoFace;
  const streak = snap.vars.global['streak'] ?? 0;
  const nimParams = sg === 'nim' ? effectiveParams('nim', session.params) : null;
  const done = sg === 'ludo' ? finishedCounts(snap) : [];
  const perPlayer = sg === 'ludo' ? piecesPerPlayer(snap) : 0;
  const ludoParams = sg === 'ludo' ? effectiveParams('ludo', session.params) : null;
  const hasBot = shownSeats.some((k) => k !== 'human');
  const BOARD_HINT: Partial<Record<GameId, string>> = {
    harvest: L.hintHarvest,
    ludo: L.hintLudo,
    kalah: L.hintKalah,
    'o-an-quan': L.hintOAnQuan,
    'dots-and-boxes': L.hintDots,
    'nine-mens-morris': L.hintMorris,
    reversi: L.hintReversi,
    draughts: L.hintDraughts,
    'co-ganh': L.hintCoGanh,
    oware: L.hintOware,
    breakthrough: L.hintBreakthrough,
    'fox-and-hounds': L.hintFox,
    chess: L.hintChess,
    xiangqi: L.hintXiangqi,
    shatranj: L.hintShatranj,
    makruk: L.hintMakruk,
    nim: L.hintNim,
    congkak: L.hintCongkak,
    'snakes-and-ladders': L.hintSnakes,
    'royal-game-of-ur': L.hintUr,
    'game-of-the-goose': L.hintGoose,
  };
  // Câu tả lượt vừa xong của người khác (bot, hoặc người chơi kia), đặt ngay cạnh bàn.
  const shownTurn = session.turns.find((t) => t.end === view);
  const lastTurnText = shownTurn && (session.seats[shownTurn.seat] !== 'human' || humans > 1) ? turnSentence(sg, shownTurn, session.seats, locale) : null;
  const boardHint = sg === 'mnk' ? L.hintMnk(mnkView?.k ?? '') : sg === 'mnk-gravity' ? L.hintGravity(mnkView?.k ?? '') : isHuntGame(sg) ? `${L.huntHint[sg]} ${L.huntKeys}` : (BOARD_HINT[sg] ?? '');
  // Game bàn cờ: State trước nước cuối của vị trí đang xem (hoạt ảnh), nước hợp lệ cho bàn.
  const prevSnap = frame ? frame.before : view > 0 ? snapshotOf(session.states[Math.min(view, latest) - 1]!) : null;
  // Đã xem từng bước thì không chạy lại hoạt ảnh rải cả nước khi ván cập nhật.
  const still = settings.speed !== 'instant';
  // Nước gần nhất có hạt hoặc quân đổi chỗ (bỏ qua gieo xúc xắc, bỏ lượt).
  const replayPly = (() => {
    if (!isStepped(sg)) return 0;
    const layout = (i: number) => {
      const s = snapshotOf(session.states[i]!);
      return JSON.stringify([s.vars.arrays, s.pieces?.map((p) => p.progress)]);
    };
    for (let i = view; i > 0; i--) if (layout(i) !== layout(i - 1)) return i;
    return 0;
  })();
  const canReplay = replayPly > 0 && (!isLatest || humanTurn || paused || session.terminal);
  const replayMove = () => void animate(session.states[replayPly - 1]!, session.states[replayPly]!.moves[replayPly - 1]!, replayPly - 1, token.current, true).catch((e) => !isAbort(e) && setError((e as Error).message));
  // Khi phát lại nước thứ `view`, vẽ từ thế trước nó.
  const showMove = (i: number) => {
    stopPlayback();
    setView(i);
  };
  const boardLegal = humanTurn && human?.kind === 'board' ? human.legal : null;
  const owners = shownSeats.map((_, p) => whoName(sg, p, session.seats, locale));
  const dotsSize = sg === 'dots-and-boxes' ? effectiveParams('dots-and-boxes', session.params) : null;
  const boardScore = (p: number): string | null => {
    if (sg === 'royal-game-of-ur') return L.urHome(urHomeCount(snap, p), piecesPerPlayer(snap));
    if (isRaceGame(sg)) {
      const at = progressOf(snap, p);
      const wait = waitOf(snap, p);
      return [at < 0 ? '' : L.raceSquare(at + 1), wait > 0 ? L.raceWait(wait) : ''].filter(Boolean).join(', ') || null;
    }
    if (sg === 'kalah' || sg === 'congkak') return L.seeds(kalahView(snap).stores[p as 0 | 1]);
    if (sg === 'o-an-quan') {
      const o = oAnQuanView(snap);
      return snap.terminal ? L.oaqScore(o.score[p as 0 | 1]) : `${L.oaqDan(o.dan[p as 0 | 1])}, ${L.oaqQuan(o.quanWon[p as 0 | 1])}`;
    }
    if (sg === 'dots-and-boxes' && dotsSize) return L.dotsBoxes(dotsView(snap, dotsSize['rows']!, dotsSize['cols']!).score[p as 0 | 1]);
    if (sg === 'nine-mens-morris') {
      const m = morrisView(snap);
      return L.morrisHand(m.hand[p as 0 | 1], m.onBoard[p as 0 | 1]);
    }
    if (sg === 'reversi') return L.pieces(reversiView(snap).count[p as 0 | 1]);
    if (sg === 'oware') return L.seeds(owareView(snap).stores[p as 0 | 1]);
    if (sg === 'co-ganh' || sg === 'breakthrough') return L.pieces(stepView(snap).count[p as 0 | 1]);
    if (isHuntGame(sg)) {
      const h = huntView(snap);
      if (sg !== 'bagh-chal') return L.pieces(h.count[p as 0 | 1]);
      return p === 0 ? L.morrisHand(h.hand, h.count[0]) : L.huntEaten(h.eaten);
    }
    if (isChessLike(sg)) return L.pieces(pieceCount(snap, p));
    if (sg === 'draughts') {
      const d = draughtsView(snap);
      return L.draughtsCount(d.men[p as 0 | 1], d.kings[p as 0 | 1]);
    }
    return null;
  };
  const harvestParams = sg === 'harvest' ? effectiveParams('harvest', session.params) : null;
  const harvestPoints = sg === 'harvest' ? harvestView(snap).players.map((p) => p.points) : [];
  const seatName = (p: number) => {
    const k = shownSeats[p]!;
    return k === 'human' ? (humans > 1 ? L.playerN(p + 1) : user.displayName) : L.botName(levelLabel(k, locale));
  };
  const seatScore = (p: number): string | null => {
    if (sg === 'ludo') return perPlayer > 0 ? `${done[p] ?? 0}/${perPlayer}` : null;
    if (sg === 'harvest') return harvestParams && `${harvestPoints[p] ?? 0}/${harvestParams['target']}`;
    return isBoardGame(sg) ? boardScore(p) : null;
  };
  const { showSettings, showMoves } = settings;
  const toggle = (key: 'showSettings' | 'showMoves') => setSettings((s) => ({ ...s, [key]: !s[key] }));

  return (
    <>
      <PlayBar title={gameTitle(sg, locale)} note={variantLabel(sg, session.params, session.players, locale)}>
        <div className="play-tools" role="group" aria-label={L.gameTools}>
          <button type="button" className="btn" title={L.settings} aria-expanded={showSettings} aria-controls="play-settings" onClick={() => toggle('showSettings')}>
            <Icon name="settings" />
            <span className="bar-label">{L.settings}</span>
          </button>
          <button type="button" className="btn" title={L.history} aria-expanded={showMoves} aria-controls="play-history" onClick={() => toggle('showMoves')}>
            <Icon name="list" />
            <span className="bar-label">{L.history}</span>
          </button>
          <button ref={newGameBtn} type="button" className="btn btn-primary" title={L.newGame} aria-haspopup="dialog" onClick={openNewGame}>
            <Icon name="plus" />
            <span className="bar-label">{L.newGame}</span>
          </button>
        </div>
      </PlayBar>
      <div className={`wrap play-layout${showSettings || showMoves ? ' has-side' : ''}`}>
        <div className="stage stage-split" ref={stageRef} tabIndex={-1} aria-busy={starting || undefined} aria-describedby="board-hint">
          <div className="stage-info">
          <SeatCards gameId={sg} active={activeSeat} seats={shownSeats.map((_, p) => ({ name: seatName(p), score: seatScore(p) }))} />
          <p className={`turn-text ${bannerCls}`}>{turnText}</p>
          <div className="stage-actions">
            <button
              type="button"
              className="btn btn-sm speed-btn"
              title={L.gameSpeed}
              onClick={() => setSettings((s) => ({ ...s, speed: SPEEDS[(SPEEDS.indexOf(s.speed) + 1) % SPEEDS.length]! }))}
            >
              <SpeedIcon n={SPEEDS.indexOf(settings.speed) + 1} />
              <span className="sr-only">{L.gameSpeed}: </span>
              {L.speed[settings.speed]}
            </button>
          </div>
          {lastTurnText && <p className="last-turn hint">{lastTurnText}</p>}

          {isStepped(sg) && (playback || latest > 0) && (
            <div className="stage-actions">
              {playback ? (
                <button type="button" className="btn btn-sm" onClick={() => skip.current?.()}>
                  <Icon name="play" size={18} />
                  {L.skipMove}
                </button>
              ) : (
                <button type="button" className="btn btn-sm" disabled={!canReplay} onClick={replayMove}>
                  <Icon name="refresh" size={18} />
                  {L.replayMove}
                </button>
              )}
            </div>
          )}

          {session.terminal && isLatest && (
            <div className="stage-result">
              <div className="result-actions">
              <button type="button" className="btn btn-primary" onClick={() => void startGame(sg, session.params, session.players, session.seats)}>
                <Icon name="refresh" />
                {L.playAgain}
              </button>
              <button type="button" className="btn" onClick={openNewGame}>
                <Icon name="sliders" />
                {L.changeSetup}
              </button>
            </div>

          {session.terminal && isLatest && saveStatus?.id === session.saveId && (
            <p className={saveStatus.state === 'error' ? 'error' : 'hint'} role="status">
              {saveStatus.state === 'saving' && L.saving}
              {saveStatus.state === 'saved' && (
                <>
                  {L.savedFor(Math.ceil((saveStatus.expiresAt - Date.now()) / 86_400_000))}{' '}
                  <a className="btn btn-sm" href={exportUrl(session.saveId)} download><Icon name="download" size={18} />{L.downloadGmnFile}</a>
                </>
              )}
              {saveStatus.state === 'error' && (
                <>
                  {L.saveFailed(saveStatus.message)}{' '}
                  <button type="button" className="btn btn-sm" onClick={() => saver.retry(session.saveId)}>{L.retry}</button>
                </>
              )}
            </p>
          )}
            </div>
          )}

          {(sg === 'ludo' || isRaceGame(sg)) && (
            <div className="dice-row">
              {isRaceGame(sg) ? (
                <RaceDice game={sg} faces={raceFaces ?? []} rolling={rolling && isLatest} seat={activeSeat} />
              ) : (
                <Dice face={ludoFace} rolling={rolling && isLatest} seat={activeSeat} />
              )}
              <button
                ref={rollBtn}
                type="button"
                className="btn btn-primary"
                disabled={!(humanTurn && human?.kind === 'roll')}
                onClick={() => human?.kind === 'roll' && onHumanMove(human.move)}
              >
                {L.roll}
              </button>
              <p className="dice-text">
                {rolledTotal !== null ? L.rolled(rolledTotal) : L.notRolled}
                {streak >= 2 && ludoFace === 6 ? L.sixStreak(streak) : ''}
              </p>
            </div>
          )}

          {!session.terminal && hasBot && (thinkingLong || paused || shownSeats.every((k) => k !== 'human')) && (
            <div className="stage-actions">
              <button type="button" className="btn btn-sm" onClick={togglePause}>
                <Icon name={paused ? 'play' : 'pause'} size={18} />
                {paused ? L.resume : thinkingLong ? L.stopBot : L.pause}
              </button>
              {thinkingLong && <span className="hint" role="progressbar" aria-label={L.botThinking}>{L.botThinking}</span>}
            </div>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          </div>
          <div className="stage-board" style={{ ['--move-ms' as string]: `${frame ? delays.step : delays.move}ms` }}>
          {mnkView && (
            <Board
              rows={mnkView.rows}
              cols={mnkView.cols}
              cells={mnkView.cells}
              winLine={mnkView.winLine}
              lastCell={lastMoveOfView ? Number(lastMoveOfView.args['cell']) : null}
              interactive={humanTurn && (human?.kind === 'place' || human?.kind === 'drop')}
              onPlace={(cell) => onHumanMove({ action: 'place', args: { cell } })}
              turnMark={humanTurn && (human?.kind === 'place' || human?.kind === 'drop') ? activeSeat : null}
              dropTargets={sg === 'mnk-gravity' ? (humanTurn && human?.kind === 'drop' ? human.targets : new Map<number, number>()) : null}
              locale={locale}
            />
          )}
          {sg === 'harvest' && harvestParams && (
            <HarvestBoard
              snap={snap}
              params={harvestParams}
              names={shownSeats.map((_, p) => seatName(p))}
              choices={humanTurn && human?.kind === 'harvest' ? human.choices : null}
              onChoose={onHumanMove}
              rolling={rolling && isLatest}
              locale={locale}
            />
          )}
          {nimParams && (
            <NimBoard snap={snap} prev={prevSnap} start={nimStart(nimParams)} misere={nimParams['misere'] === 1} legal={boardLegal} onMove={onHumanMove} locale={locale} />
          )}
          {(sg === 'snakes-and-ladders' || sg === 'game-of-the-goose') && <SquareRaceBoard game={sg} snap={snap} prev={prevSnap} locale={locale} />}
          {sg === 'royal-game-of-ur' && <UrBoard snap={snap} prev={prevSnap} legal={boardLegal} onMove={onHumanMove} locale={locale} />}
          {(sg === 'kalah' || sg === 'oware' || sg === 'congkak') && (
            <KalahBoard
              game={sg}
              snap={snap}
              prev={prevSnap}
              lastMove={frame ? null : lastMoveOfView}
              step={frame}
              still={still}
              targets={boardLegal && activeSeat !== null ? kalahTargets(boardLegal, activeSeat, (sg === 'oware' ? owareView : kalahView)(snap).pits) : null}
              onMove={onHumanMove}
              onPreview={previewMove}
              previewCell={boardLegal ? preview : null}
              owners={owners}
              locale={locale}
            />
          )}
          {sg === 'o-an-quan' && (
            <OAnQuanBoard
              snap={snap}
              prev={prevSnap}
              lastMove={frame ? null : lastMoveOfView}
              step={frame}
              still={still}
              targets={boardLegal && activeSeat !== null ? oAnQuanTargets(boardLegal, activeSeat) : null}
              onMove={onHumanMove}
              onPreview={previewMove}
              previewCell={boardLegal ? preview : null}
              names={shownSeats.map((_, p) => seatName(p))}
              owners={owners}
              locale={locale}
            />
          )}
          {sg === 'dots-and-boxes' && dotsSize && (
            <DotsBoard
              snap={snap}
              prev={prevSnap}
              lastMove={lastMoveOfView}
              rows={dotsSize['rows']!}
              cols={dotsSize['cols']!}
              targets={boardLegal ? dotsTargets(boardLegal) : null}
              onMove={onHumanMove}
              owners={owners}
              locale={locale}
            />
          )}
          {sg === 'nine-mens-morris' && (
            <MorrisBoard
              snap={snap}
              lastMove={lastMoveOfView}
              targets={boardLegal ? morrisTargets(boardLegal) : null}
              onMove={onHumanMove}
              locale={locale}
            />
          )}
          {sg === 'reversi' && (
            <ReversiBoard
              snap={snap}
              prev={prevSnap}
              lastMove={lastMoveOfView}
              targets={boardLegal ? reversiTargets(boardLegal) : null}
              onMove={onHumanMove}
              locale={locale}
            />
          )}
          {sg === 'draughts' && (
            <DraughtsBoard
              snap={snap}
              prev={prevSnap}
              lastMove={lastMoveOfView}
              targets={boardLegal ? draughtsTargets(boardLegal) : null}
              onMove={onHumanMove}
              locale={locale}
            />
          )}
          {isStepGame(sg) && (
            <StepBoard
              game={sg}
              snap={snap}
              prev={prevSnap}
              lastMove={lastMoveOfView}
              targets={boardLegal ? stepTargets(sg, boardLegal) : null}
              onMove={onHumanMove}
              locale={locale}
            />
          )}
          {isHuntGame(sg) && (
            <HuntBoard
              game={sg}
              snap={snap}
              prev={prevSnap}
              lastMove={lastMoveOfView}
              targets={boardLegal ? huntTargets(sg, boardLegal) : null}
              onMove={onHumanMove}
              locale={locale}
            />
          )}
          {isChessLike(sg) && (
            <ChessLikeBoard
              game={sg}
              snap={snap}
              prev={prevSnap}
              lastMove={lastMoveOfView}
              targets={boardLegal ? chessLikeTargets(boardLegal) : null}
              onMove={onHumanMove}
              locale={locale}
            />
          )}
          {sg === 'ludo' && (
            <LudoBoard
              snap={snap}
              options={humanTurn && human?.kind === 'pieces' ? human.options : []}
              onChoose={onHumanMove}
              safeCells={ludoParams?.['safe_cells'] === 1}
              lastPiece={lastLudoMove && lastLudoMover !== null ? { owner: lastLudoMover, index: Number(lastLudoMove.args['piece']) } : null}
              locale={locale}
            />
          )}
          <p id="board-hint" className="sr-only">{boardHint}</p>
          </div>
        </div>

        {(showSettings || showMoves) && (
          <div className="side">
            {showSettings && (
              <section id="play-settings" className="card panel" aria-labelledby="play-settings-title">
                <h2 id="play-settings-title">{L.settingsTitle}</h2>
                <IconChoice
                  legend={L.gameSpeed}
                  name="speed"
                  value={settings.speed}
                  onChange={(speed) => setSettings((s) => ({ ...s, speed }))}
                  options={SPEEDS.map((sp, i) => ({ value: sp, label: L.speed[sp], caption: L.speed[sp], icon: <SpeedIcon n={i + 1} /> }))}
                />
                {hasBot && !session.terminal && (
                  <button type="button" className="btn btn-sm" onClick={togglePause}>
                    <Icon name={paused ? 'play' : 'pause'} size={18} />
                    {paused ? L.resumeGame : L.pauseGame}
                  </button>
                )}
                <p className="hint">{boardHint}</p>
                <p className="hint">{L.seed} <span className="num">{session.seed}</span>.</p>
              </section>
            )}
            {showMoves && (
              <MoveHistory
                id="play-history"
                gameId={sg}
                seats={session.seats}
                states={session.states}
                turns={session.turns}
                view={view}
                cols={mnkView?.cols ?? 1}
                onView={showMove}
                onContinue={continueFromHere}
                locale={locale}
              >
                {archive}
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
