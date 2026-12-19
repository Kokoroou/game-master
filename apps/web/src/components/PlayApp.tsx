import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from './Board';
import Dice from './Dice';
import LudoBoard, { SeatSymbol, type PieceOption } from './LudoBoard';
import { createEngine, snapshotOf, type GameParams, type GameState, type Move, type Snapshot } from '../engine';
import {
  clampLevel,
  DEFAULT_LEVEL,
  estimateMs,
  formatSeconds,
  LEVEL_LABEL,
  LEVELS,
  levelAllowed,
  seatKindLabel,
  type SeatKind,
} from '../engine/bots';
import { capitalize, capturedBetween, colorName, dieFace, finishedCounts, piecesPerPlayer, placeText } from '../engine/ludo';
import { boardOf, cellText, MARK, MNK_LIMITS, mnkParamError, winLineOf } from '../engine/mnk';
import { API_MAX_MOVES, apiPayload, buildRecord, parseRecord, type CoreRecord } from '../engine/record';
import { effectiveParams, isGameId, SPECS, type GameId } from '../engine/specs';
import { buildTurns, turnSentence, whoName, type Turn } from '../engine/turns';
import { fetchMe, type MeUser } from '../lib/auth';

type MnkPreset = '3x3' | '15x15' | 'custom';
type Speed = 'normal' | 'fast' | 'instant';

const MNK_PRESETS: Record<Exclude<MnkPreset, 'custom'>, { preset: string; label: string }> = {
  '3x3': { preset: 'tictactoe', label: '3×3' },
  '15x15': { preset: 'gomoku-freestyle', label: '15×15' },
};
const LUDO_PRESET_LABEL: Record<string, string> = {
  'dan-gian': 'Luật gốc (dân gian)',
  've-dich-tu-do': 'Về đích tự do',
  'ra-quan-1-6': 'Ra quân bằng 1 hoặc 6',
  'nhay-qua-o-an-toan': 'Nhảy qua đầu, có ô an toàn',
  'nhanh-2-ngua': 'Ván nhanh: 2 ngựa',
};
const GAME_TITLE: Record<GameId, string> = { mnk: 'Cờ caro', ludo: 'Cờ cá ngựa' };
/** Độ trễ (ms) trước nước của bot / kết quả xúc xắc, để mắt kịp theo. */
const DELAY: Record<Speed, { bot: number; chance: number; pass: number }> = {
  normal: { bot: 350, chance: 450, pass: 1200 },
  fast: { bot: 60, chance: 80, pass: 600 },
  instant: { bot: 0, chance: 0, pass: 250 },
};
const STORAGE_KEY = 'gm.play.v1';

interface Settings {
  mnkPreset: MnkPreset;
  custom: { m: number; n: number; k: number };
  ludoPlayers: number;
  ludoPreset: string;
  mnkSeats: SeatKind[];
  ludoSeats: SeatKind[];
  speed: Speed;
}
const DEFAULT_SETTINGS: Settings = {
  mnkPreset: '3x3',
  custom: { m: 10, n: 10, k: 5 },
  ludoPlayers: 4,
  ludoPreset: 'dan-gian',
  mnkSeats: ['human', DEFAULT_LEVEL],
  ludoSeats: ['human', DEFAULT_LEVEL, DEFAULT_LEVEL, DEFAULT_LEVEL],
  speed: 'normal',
};

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Settings> | null;
    if (!raw) return DEFAULT_SETTINGS;
    const kinds = (a: unknown, n: number, d: SeatKind[]) =>
      Array.isArray(a) && a.length === n && a.every((k) => k === 'human' || (LEVELS as readonly string[]).includes(k)) ? (a as SeatKind[]) : d;
    return {
      ...DEFAULT_SETTINGS,
      ...raw,
      mnkSeats: kinds(raw.mnkSeats, 2, DEFAULT_SETTINGS.mnkSeats),
      ludoSeats: kinds(raw.ludoSeats, 4, DEFAULT_SETTINGS.ludoSeats),
      ludoPreset: raw.ludoPreset && raw.ludoPreset in SPECS.ludo.presets ? raw.ludoPreset : 'dan-gian',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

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

function setupParams(gameId: GameId, s: Settings): GameParams {
  if (gameId === 'ludo') return { preset: s.ludoPreset };
  return s.mnkPreset === 'custom' ? { ...s.custom } : { preset: MNK_PRESETS[s.mnkPreset].preset };
}

function resultText(gameId: GameId, snap: Snapshot, seats: readonly SeatKind[]): string {
  if (snap.winner === null) return gameId === 'mnk' ? 'Hoà: bàn đã đầy.' : 'Ván kết thúc, không ai thắng.';
  const who = whoName(gameId, snap.winner, seats);
  return who.startsWith('bạn') ? `Bạn thắng!` : `${capitalize(who)} thắng.`;
}

export default function PlayApp() {
  const engine = useMemo(() => createEngine(), []);
  const [gameId, setGameId] = useState<GameId>('mnk');
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [session, setSession] = useState<Session | null>(null);
  const [view, setView] = useState(0);
  const [human, setHuman] = useState<HumanStep | null>(null);
  const [thinking, setThinking] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [alertText, setAlertText] = useState('');
  const [user, setUser] = useState<MeUser | null>(null);
  const [save, setSave] = useState<{ state: 'idle' | 'saving' | 'done' | 'error'; text: string }>({ state: 'idle', text: '' });
  const [rolling, setRolling] = useState(false);
  const token = useRef(0);
  const sessionRef = useRef<Session | null>(null);
  const rollBtn = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const settingsLoaded = useRef(false);

  const commit = useCallback((s: Session | null) => {
    sessionRef.current = s;
    setSession(s);
  }, []);

  // Đọc thiết lập đã lưu và ?game= sau khi hydrate (tránh lệch HTML tĩnh).
  useEffect(() => {
    setSettings(loadSettings());
    settingsLoaded.current = true;
    const g = new URLSearchParams(location.search).get('game');
    if (isGameId(g)) setGameId(g);
    void fetchMe().then((s) => setUser(s.status === 'signed-in' ? s.user : null));
  }, []);
  useEffect(() => {
    if (settingsLoaded.current) localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  }, [settings]);

  const setupPlayers = gameId === 'ludo' ? settings.ludoPlayers : 2;
  const params = setupParams(gameId, settings);
  const paramError = gameId === 'mnk' && settings.mnkPreset === 'custom' ? mnkParamError(settings.custom) : null;
  const rawSeats = (gameId === 'ludo' ? settings.ludoSeats : settings.mnkSeats).slice(0, setupPlayers);
  const seats: SeatKind[] = paramError ? rawSeats : rawSeats.map((k) => (k === 'human' ? k : clampLevel(k, gameId, params, setupPlayers)));

  const startGame = useCallback(
    async (g: GameId, p: GameParams, players: number, seatKinds: SeatKind[]) => {
      token.current += 1;
      const my = token.current;
      engine.cancel();
      setError(null);
      setHuman(null);
      setThinking(null);
      setPaused(false);
      setSave({ state: 'idle', text: '' });
      setAlertText('');
      try {
        const seed = newSeed();
        const [s0, specHash] = await Promise.all([engine.newGame(g, p, seed, players), engine.specHash(g, p)]);
        if (my !== token.current) return;
        commit({ gameId: g, params: p, players, seats: seatKinds, seed, specHash, states: [s0], turns: [], terminal: false, result: null });
        setView(0);
        setStatus(`Ván mới: ${GAME_TITLE[g]}, ${players} người.`);
      } catch (e) {
        if (!isAbort(e)) setError((e as Error).message);
      } finally {
        if (my === token.current) setLoading(false);
      }
    },
    [engine, commit],
  );

  const onStart = () => {
    if (!paramError) void startGame(gameId, params, setupPlayers, seats);
  };

  // Ván đầu tiên tự bày khi vào trang; đổi game cũng bày ván mới.
  const lastAutoGame = useRef<GameId | null>(null);
  useEffect(() => {
    if (lastAutoGame.current === gameId) return;
    const t = setTimeout(() => {
      lastAutoGame.current = gameId;
      if (!paramError) void startGame(gameId, params, setupPlayers, seats);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, startGame]);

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
      setGameId(rec.gameId);
      lastAutoGame.current = rec.gameId;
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
      setStatus(`Đã mở ván ${GAME_TITLE[rec.gameId]} ${rec.moves.length} nước; đang xem từ đầu ván.`);
    } catch (e) {
      if (!isAbort(e)) setError((e as Error).message);
    }
  }

  async function saveToServer() {
    const rec = currentRecord();
    if (!rec || !user || !session) return;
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

  // ---------- Hiển thị ----------
  const latest = session ? session.states.length - 1 : 0;
  const isLatest = view === latest;
  const viewing = session ? session.states[Math.min(view, latest)]! : null;
  const snap = viewing ? snapshotOf(viewing) : null;
  const sg = session?.gameId ?? gameId;
  const activeSeat = session && snap && !snap.terminal ? snap.current_player : null;
  const humanTurn = !!session && isLatest && !session.terminal && !paused && human !== null;
  const thinkingLong = thinking !== null && now - thinking > 1000;
  const viewTurnIndex = session ? session.turns.findIndex((t) => t.end >= view) : -1;

  let turnText = loading ? 'Đang tải engine…' : '';
  if (session && snap) {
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
  }
  const bannerCls = session?.terminal && isLatest && snap?.winner !== null && session.seats[snap?.winner ?? -1] === 'human' ? 'win' : '';

  const lastMoveOfView = viewing && viewing.moves.length ? viewing.moves[viewing.moves.length - 1]! : null;
  const lastLudoMove =
    session && viewing && sg === 'ludo'
      ? [...viewing.moves].reverse().find((m) => m.action === 'enter' || m.action === 'move')
      : undefined;
  const lastLudoMover = (() => {
    if (!session || !lastLudoMove || !viewing) return null;
    for (let i = viewing.moves.length; i >= 1; i--) {
      if (viewing.moves[i - 1] === lastLudoMove) return snapshotOf(session.states[i - 1]!).current_player;
    }
    return null;
  })();

  const mnkView = (() => {
    if (sg !== 'mnk' || !session || !snap) return null;
    const k = effectiveParams('mnk', session.params)['k']!;
    return { rows: snap.board.rows, cols: snap.board.cols, k, cells: boardOf(snap), winLine: winLineOf(snap, k) };
  })();

  const ludoFace = (() => {
    if (sg !== 'ludo' || !viewing || !snap) return null;
    for (let i = viewing.moves.length - 1; i >= 0; i--) {
      const f = dieFace(viewing.moves[i]!);
      if (f !== null) return f;
      if (viewing.moves[i]!.action === 'roll') return null;
    }
    return null;
  })();
  const streak = snap?.vars.global['streak'] ?? 0;
  const done = snap && sg === 'ludo' ? finishedCounts(snap) : [];
  const perPlayer = snap && sg === 'ludo' ? piecesPerPlayer(snap) : 0;
  const ludoParams = sg === 'ludo' && session ? effectiveParams('ludo', session.params) : null;

  const update = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  const setSeat = (i: number, k: SeatKind) =>
    setSettings((s) => {
      const key = gameId === 'ludo' ? 'ludoSeats' : 'mnkSeats';
      const arr = s[key].slice();
      arr[i] = k;
      return { ...s, [key]: arr };
    });

  const disabledLevels = paramError ? [] : LEVELS.filter((l) => !levelAllowed(l, gameId, params, setupPlayers));
  const shownSeats = session?.seats ?? seats;
  const seatSymbol = (g: GameId, p: number) => (g === 'mnk' ? <MarkIcon value={p} /> : <SeatIcon seat={p} />);

  function stepTurn(dir: -1 | 1 | 'first' | 'last') {
    if (!session) return;
    if (dir === 'first') return setView(0);
    if (dir === 'last') return setView(latest);
    const ends = [0, ...session.turns.map((t) => t.end)];
    if (dir === 1) setView(ends.find((e) => e > view) ?? latest);
    else setView([...ends].reverse().find((e) => e < view) ?? 0);
  }

  function onListKey(e: React.KeyboardEvent<HTMLOListElement>) {
    const map: Record<string, -1 | 1 | 'first' | 'last'> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1, Home: 'first', End: 'last' };
    const d = map[e.key];
    if (d === undefined) return;
    e.preventDefault();
    stepTurn(d);
    requestAnimationFrame(() => e.currentTarget?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus());
  }

  // Cuộn mục đang xem trong danh sách vào tầm nhìn.
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (el && listRef.current) {
      const box = listRef.current;
      if (el.offsetTop < box.scrollTop || el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight) {
        box.scrollTop = el.offsetTop - box.clientHeight / 2;
      }
    }
  }, [view, session?.turns.length]);

  return (
    <>
      <div className="play-head">
        <h1>{GAME_TITLE[gameId]}</h1>
        <div className="game-picker" role="group" aria-label="Chọn game">
          {(['mnk', 'ludo'] as const).map((g) => (
            <button key={g} type="button" className="btn btn-sm" aria-pressed={gameId === g} onClick={() => setGameId(g)}>
              {g === 'mnk' ? 'Cờ caro m,n,k' : 'Cờ cá ngựa'}
            </button>
          ))}
        </div>
      </div>
      <div className="play-layout">
        <div className="stage" ref={stageRef} aria-busy={loading || undefined}>
          <div className="turn" aria-hidden="true">
            {shownSeats.map((k, p) => (
              <span key={p} className={`seat p${p + 1}${activeSeat === p ? ' is-active' : ''}`}>
                {seatSymbol(sg, p)}
                {k === 'human' ? (shownSeats.filter((x) => x === 'human').length > 1 ? `Người ${p + 1}` : 'Bạn') : `Bot ${LEVEL_LABEL[k]}`}
                {sg === 'ludo' && perPlayer > 0 && <span className="seat-done">{done[p] ?? 0}/{perPlayer}</span>}
              </span>
            ))}
          </div>
          <p className={`turn-text ${bannerCls}`}>{turnText}</p>

          {sg === 'ludo' && session && snap && (
            <div className="dice-row">
              <Dice face={ludoFace} rolling={rolling && isLatest} seat={activeSeat} />
              <button
                ref={rollBtn}
                type="button"
                className="btn btn-primary"
                disabled={!(humanTurn && isLatest && human?.kind === 'roll')}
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

          {loading && !session && <div className="board-skeleton" aria-hidden="true" />}

          {mnkView && session && (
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
          {sg === 'ludo' && session && snap && (
            <LudoBoard
              snap={snap}
              options={humanTurn && isLatest && human?.kind === 'pieces' ? human.options : []}
              onChoose={onHumanMove}
              safeCells={ludoParams?.['safe_cells'] === 1}
              lastPiece={lastLudoMove && lastLudoMover !== null ? { owner: lastLudoMover, index: Number(lastLudoMove.args['piece']) } : null}
            />
          )}
          {session && (
            <p className="board-hint">
              {sg === 'mnk'
                ? `Nối ${mnkView?.k ?? ''} quân để thắng. Bàn phím: mũi tên, Home, End để di chuyển; Enter hoặc phím cách để đặt quân.`
                : 'Gieo xúc xắc rồi chọn ngựa được tô viền. Bàn phím: Tab tới ngựa, mũi tên đổi ngựa, Enter hoặc phím cách để đi.'}
            </p>
          )}
          {session && !session.terminal && shownSeats.some((k) => k !== 'human') && (
            <div className="stage-actions">
              {(thinkingLong || paused || shownSeats.every((k) => k !== 'human')) && (
                <button type="button" className="btn btn-sm" onClick={togglePause}>
                  {paused ? 'Tiếp tục' : thinkingLong ? 'Dừng bot' : 'Tạm dừng'}
                </button>
              )}
              {thinkingLong && <span className="hint" role="progressbar" aria-label="Bot đang nghĩ">Bot đang nghĩ…</span>}
            </div>
          )}
        </div>

        <div className="side">
          <section aria-labelledby="setup-title">
            <h2 id="setup-title">Thiết lập</h2>
            {gameId === 'mnk' ? (
              <>
                <fieldset className="seg">
                  <legend>Cỡ bàn</legend>
                  {(['3x3', '15x15', 'custom'] as const).map((p) => (
                    <label key={p}>
                      <input type="radio" name="preset" checked={settings.mnkPreset === p} onChange={() => update({ mnkPreset: p })} />
                      <span>{p === 'custom' ? 'Tuỳ chọn' : MNK_PRESETS[p].label}</span>
                    </label>
                  ))}
                </fieldset>
                {settings.mnkPreset === 'custom' && (
                  <>
                    <div className="field-row">
                      {(['m', 'n', 'k'] as const).map((key) => (
                        <div className="field" key={key}>
                          <label htmlFor={`p-${key}`}>{key === 'm' ? 'Hàng (m)' : key === 'n' ? 'Cột (n)' : 'Nối (k)'}</label>
                          <input
                            id={`p-${key}`}
                            name={key}
                            autoComplete="off"
                            type="number"
                            inputMode="numeric"
                            min={key === 'k' ? MNK_LIMITS.minK : MNK_LIMITS.minSize}
                            max={MNK_LIMITS.maxSize}
                            value={settings.custom[key]}
                            onChange={(e) => update({ custom: { ...settings.custom, [key]: Number(e.target.value) } })}
                          />
                        </div>
                      ))}
                    </div>
                    <p className="hint">Cạnh bàn từ {MNK_LIMITS.minSize} đến {MNK_LIMITS.maxSize}; k từ {MNK_LIMITS.minK} đến cạnh lớn nhất.</p>
                  </>
                )}
                {paramError && <p className="error" role="alert">{paramError}</p>}
              </>
            ) : (
              <>
                <fieldset className="seg">
                  <legend>Số người</legend>
                  {[2, 3, 4].map((n) => (
                    <label key={n}>
                      <input type="radio" name="players" checked={settings.ludoPlayers === n} onChange={() => update({ ludoPlayers: n })} />
                      <span>{n} người</span>
                    </label>
                  ))}
                </fieldset>
                <div className="field">
                  <label htmlFor="ludo-variant">Luật</label>
                  <select id="ludo-variant" value={settings.ludoPreset} onChange={(e) => update({ ludoPreset: e.target.value })}>
                    {Object.keys(SPECS.ludo.presets).map((name) => (
                      <option key={name} value={name}>
                        {LUDO_PRESET_LABEL[name] ?? name}
                      </option>
                    ))}
                  </select>
                  <p className="hint">{SPECS.ludo.presets[settings.ludoPreset]?.description}</p>
                </div>
              </>
            )}

            <fieldset className="seats">
              <legend>Người chơi</legend>
              {seats.map((k, i) => (
                <div className="seat-row" key={i}>
                  <label htmlFor={`seat-${i}`}>
                    {seatSymbol(gameId, i)}
                    <span>{gameId === 'mnk' ? `${MARK[i]}${i === 0 ? ' (đi trước)' : ''}` : capitalize(colorName(i))}</span>
                  </label>
                  <select id={`seat-${i}`} value={k} onChange={(e) => setSeat(i, e.target.value as SeatKind)}>
                    <option value="human">Người</option>
                    {LEVELS.map((l) => (
                      <option key={l} value={l} disabled={disabledLevels.includes(l)}>
                        {seatKindLabel(l)}
                        {disabledLevels.includes(l) ? ' (quá chậm)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </fieldset>
            {disabledLevels.length > 0 && (
              <p className="hint">
                {disabledLevels.map((l) => `Bot ${LEVEL_LABEL[l]}`).join(', ')} tắt với thiết lập này: bot chạy trên máy bạn, mỗi nước sẽ mất{' '}
                {formatSeconds(estimateMs(disabledLevels[0]!, gameId, params, setupPlayers))} trở lên.
              </p>
            )}

            <fieldset className="seg">
              <legend>Tốc độ bot</legend>
              {(['normal', 'fast', 'instant'] as const).map((s) => (
                <label key={s}>
                  <input type="radio" name="speed" checked={settings.speed === s} onChange={() => update({ speed: s })} />
                  <span>{s === 'normal' ? 'Thường' : s === 'fast' ? 'Nhanh' : 'Tức thì'}</span>
                </label>
              ))}
            </fieldset>

            <button type="button" className="btn btn-primary" onClick={onStart} disabled={!!paramError}>
              Ván mới
            </button>
            <p className="hint">
              Bot dùng tìm kiếm Monte Carlo (MCTS), chạy ngay trên máy bạn. Không cần đăng nhập.
              {session ? ` Seed ván: ${session.seed}.` : ''}
            </p>
            {error && <p className="error">{error}</p>}
          </section>

          {session && (
            <section aria-labelledby="replay-title">
              <h2 id="replay-title">Xem lại</h2>
              <div className="toolbar" role="group" aria-label="Điều khiển xem lại">
                <button type="button" className="btn btn-sm" aria-label="Về đầu ván" onClick={() => stepTurn('first')} disabled={view === 0}><StepIcon d="M5 4v12M15 4l-7 6 7 6" /></button>
                <button type="button" className="btn btn-sm" aria-label="Lùi một lượt" onClick={() => stepTurn(-1)} disabled={view === 0}><StepIcon d="M13 4l-7 6 7 6" /></button>
                <button type="button" className="btn btn-sm" aria-label="Tiến một lượt" onClick={() => stepTurn(1)} disabled={isLatest}><StepIcon d="M7 4l7 6-7 6" /></button>
                <button type="button" className="btn btn-sm" aria-label="Về hiện tại" onClick={() => stepTurn('last')} disabled={isLatest}><StepIcon d="M15 4v12M5 4l7 6-7 6" /></button>
              </div>
              {!isLatest && (
                <button type="button" className="btn btn-sm branch-btn" onClick={continueFromHere}>
                  Chơi tiếp từ đây
                </button>
              )}
              {session.turns.length === 0 ? (
                <p className="hint">Chưa có nước đi.</p>
              ) : (
                <ol ref={listRef} className={`movelist${sg === 'ludo' ? ' is-long' : ''}`} aria-label="Danh sách lượt; mũi tên để đi qua lại" onKeyDown={onListKey}>
                  {session.turns.map((t, i) => (
                    <li key={i}>
                      <button type="button" aria-current={viewTurnIndex === i ? 'true' : undefined} onClick={() => setView(t.end)}>
                        {i + 1}. {sg === 'mnk' ? `${capitalize(whoName(sg, t.seat, session.seats))}: ${cellText(Number(session.states[t.end]!.moves[t.end - 1]!.args['cell']), mnkView?.cols ?? 1)}` : turnSentence(sg, t, session.seats)}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <div className="file-actions">
                <button type="button" className="btn btn-sm" onClick={exportJson}>Tải ván (JSON)</button>
                <button type="button" className="btn btn-sm" onClick={() => fileInput.current?.click()}>Mở ván…</button>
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
              </div>
              {session.terminal && (
                <div className="save-box">
                  {user ? (
                    session.states[latest]!.moves.length > API_MAX_MOVES ? (
                      <p className="hint">Ván dài hơn {API_MAX_MOVES.toLocaleString('vi-VN')} nước nên chưa lưu lên máy chủ được; hãy tải tệp JSON.</p>
                    ) : (
                      <button type="button" className="btn btn-sm" onClick={saveToServer} disabled={save.state === 'saving' || save.state === 'done'}>
                        Lưu ván vào tài khoản
                      </button>
                    )
                  ) : (
                    <p className="hint">Đăng nhập để lưu ván lên máy chủ.</p>
                  )}
                  {save.text && <p className={save.state === 'error' ? 'error' : 'hint'}>{save.text}</p>}
                </div>
              )}
            </section>
          )}
        </div>
        <div className="sr-only" role="status" aria-live="polite">{status}</div>
        <div className="sr-only" role="alert">{alertText}</div>
      </div>
    </>
  );
}

function MarkIcon({ value }: { value: number }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      {value === 0 ? (
        <path d="M4 4l10 10M14 4L4 14" stroke="var(--p1)" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      ) : (
        <circle cx="9" cy="9" r="5.5" stroke="var(--p2)" strokeWidth="2.5" fill="none" />
      )}
    </svg>
  );
}

function SeatIcon({ seat }: { seat: number }) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false" className="seat-icon" style={{ ['--seat' as string]: `var(--p${seat + 1})` }}>
      <circle className="piece-body" cx="9" cy="9" r="8" />
      <SeatSymbol seat={seat} cx={9} cy={9} r={4} className="piece-symbol" />
    </svg>
  );
}

function StepIcon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d={d} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}
