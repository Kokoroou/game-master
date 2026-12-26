import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Board from './Board';
import ChessLikeBoard from './ChessLikeBoard';
import DotsBoard from './DotsBoard';
import DraughtsBoard from './DraughtsBoard';
import KalahBoard from './KalahBoard';
import MorrisBoard from './MorrisBoard';
import NimBoard from './NimBoard';
import OAnQuanBoard from './OAnQuanBoard';
import ReversiBoard from './ReversiBoard';
import HuntBoard from './HuntBoard';
import StepBoard from './StepBoard';
import { createEngine, snapshotOf, type GameState, type Move, type WasmEngine } from '../engine';
import { chessLikeTargets, isChessLike } from '../engine/chessLike';
import { dotsTargets } from '../engine/dots';
import { draftFamily, draftFits, gridTargets, type DraftFamily } from '../engine/draft';
import { draughtsTargets } from '../engine/draughts';
import { kalahTargets, kalahView } from '../engine/kalah';
import { capitalize } from '../engine/ludo';
import { boardOf } from '../engine/mnk';
import { morrisTargets } from '../engine/morris';
import { nimStart } from '../engine/nim';
import { oAnQuanTargets } from '../engine/oAnQuan';
import { owareView } from '../engine/oware';
import { reversiTargets } from '../engine/reversi';
import { huntTargets, isHuntGame } from '../engine/hunt';
import { isStepGame, stepTargets } from '../engine/steps';
import { isYou, whoName } from '../engine/turns';
import type { SeatKind } from '../engine/bots';
import { fmt, type Locale } from '../i18n';
import { play } from '../i18n/play';
import { studio } from '../i18n/studio';
import Icon from './ui/Icon';

type Opponent = 'human' | 'random' | 'simple';
/** Bot "đơn giản": tìm kiếm rất nông, đủ nhanh cho spec lạ. */
const SIMPLE_BOT = 'mcts:100';
/** Một lời gọi engine lâu hơn thế này thì dừng hẳn Worker (spec nặng bất thường). */
const LIMIT_MS = 15_000;
const BOT_DELAY_MS = 350;

interface Game {
  states: GameState[];
  seats: SeatKind[];
  opponent: Opponent;
}

/**
 * Chơi thử bản nháp Rule Spec ngay trong trình duyệt. Engine chạy trong Worker riêng; không gửi ván, nước đi hay kết quả
 * lên máy chủ. Mọi chữ từ spec chỉ hiển thị dạng chữ.
 */
export default function DraftPlay({ spec, base, locale }: { spec: string; base: string | null; locale: Locale }) {
  const t = studio[locale];
  const family = useMemo(() => draftFamily(spec, base), [spec, base]);
  const [opponent, setOpponent] = useState<Opponent>('human');
  const [game, setGame] = useState<Game | null>(null);
  const [legal, setLegal] = useState<Move[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const engine = useRef<WasmEngine | null>(null);
  const run = useRef(0);
  const id = useId();

  useEffect(
    () => () => {
      run.current += 1;
      engine.current?.cancel();
    },
    [],
  );

  /** Chờ engine có hạn; quá hạn thì dừng Worker. */
  function limited<T>(promise: Promise<T>, ms = LIMIT_MS): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('draft_timeout'));
        engine.current?.cancel();
      }, ms);
      promise.then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }

  function fail(e: unknown) {
    // Worker bị dừng vì người chơi mở ván mới.
    if ((e as Error).name === 'AbortError') return;
    const code = (e as Error).message;
    setError(code === 'draft_timeout' ? t.playSlow : code === 'draft_rejected' ? t.playRejected : code === 'draft_unsupported' ? t.playUnsupported : fmt(t.playFailed, { message: code }));
  }

  const gameId = family?.kind === 'base' ? family.game : 'mnk';

  async function start(f: DraftFamily) {
    run.current += 1;
    const mine = run.current;
    engine.current?.cancel();
    const e = (engine.current ??= createEngine());
    setError(null);
    setGame(null);
    setLegal(null);
    setBusy(true);
    try {
      // Lần đầu còn phải tải gói WASM, có thể chậm trên mạng yếu.
      await limited(e.loadDraft(gameId, spec, base), 4 * LIMIT_MS);
      const first = await limited(e.newGame(gameId, {}, crypto.getRandomValues(new Uint32Array(1))[0]!, 2));
      if (mine !== run.current) return;
      if (!draftFits(f, snapshotOf(first))) throw new Error('draft_unsupported');
      const bot: SeatKind = opponent === 'random' ? 'random' : 'easy';
      setGame({ states: [first], seats: ['human', opponent === 'human' ? 'human' : bot], opponent });
    } catch (x) {
      if (mine === run.current) fail(x);
    } finally {
      if (mine === run.current) setBusy(false);
    }
  }

  async function apply(current: Game, move: Move) {
    const mine = run.current;
    setLegal(null);
    try {
      const next = await limited(engine.current!.apply(current.states[current.states.length - 1]!, move));
      if (mine === run.current) setGame({ ...current, states: [...current.states, next] });
    } catch (x) {
      if (mine === run.current) fail(x);
    }
  }

  // Vòng lượt: bot đi, hoặc lấy nước hợp lệ cho người.
  useEffect(() => {
    if (!game) return;
    const state = game.states[game.states.length - 1]!;
    if (snapshotOf(state).terminal) return;
    let live = true;
    const seat = game.seats[state.currentPlayer] ?? 'human';
    const fetchMoves = async () => {
      if (seat === 'human') {
        const moves = await limited(engine.current!.legalMoves(state));
        if (live) setLegal(moves);
        return;
      }
      await new Promise((r) => setTimeout(r, BOT_DELAY_MS));
      if (!live) return;
      const move = await limited(engine.current!.botMove(state, seat, game.opponent === 'simple' ? SIMPLE_BOT : 'random'));
      if (live) await apply(game, move);
    };
    fetchMoves().catch((x) => live && fail(x));
    return () => {
      live = false;
    };
  }, [game]);

  if (!family) return <p className="hint studio-play-none">{t.playUnsupported}</p>;

  return (
    <section className="studio-play" aria-labelledby={`${id}-play`}>
      <h2 id={`${id}-play`}>{t.playHeading}</h2>
      <p className="hint">{t.playNote}</p>
      <div className="studio-play-bar">
        <label htmlFor={`${id}-opponent`}>{t.opponentLabel}</label>
        <select id={`${id}-opponent`} value={opponent} onChange={(e) => setOpponent(e.target.value as Opponent)}>
          <option value="human">{t.opponentHuman}</option>
          <option value="random">{t.opponentRandom}</option>
          <option value="simple">{t.opponentSimple}</option>
        </select>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start(family)}>
          <Icon name={game ? 'refresh' : 'play'} size={18} />
          {game ? t.playAgain : t.playStart}
        </button>
      </div>
      {busy && <p className="hint" role="status">{play[locale].loadingEngine}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {game && <Table family={family} game={game} legal={error ? null : legal} onMove={(m) => void apply(game, m)} locale={locale} />}
    </section>
  );
}

function Table({ family, game, legal, onMove, locale }: { family: DraftFamily; game: Game; legal: Move[] | null; onMove: (m: Move) => void; locale: Locale }) {
  const t = studio[locale];
  const L = play[locale];
  const state = game.states[game.states.length - 1]!;
  const snap = snapshotOf(state);
  const prev = game.states.length > 1 ? snapshotOf(game.states[game.states.length - 2]!) : null;
  const last = state.moves[state.moves.length - 1] ?? null;
  const g = family.kind === 'base' ? family.game : 'mnk';
  const seat = snap.current_player ?? 0;
  const owners = game.seats.map((_, p) => whoName(g, p, game.seats, locale));
  const names = owners.map(capitalize);

  const turn = !snap.terminal
    ? fmt(game.seats[seat] === 'human' ? t.turnOf : t.thinking, { who: owners[seat]! })
    : snap.winner === null
      ? t.drawResult
      : isYou(snap.winner, game.seats)
        ? L.youWin
        : L.wins(names[snap.winner]!);

  const grid = family.kind === 'grid' && legal ? gridTargets(family, legal) : null;
  const props = { snap, prev, lastMove: last, onMove, locale };

  return (
    <div className="studio-table">
      <p className="turn-text" role="status">{turn}</p>
      {family.kind === 'grid' && (
        <>
          <Board
            rows={snap.board.rows}
            cols={snap.board.cols}
            cells={boardOf(snap)}
            winLine={null}
            lastCell={last && family.arg in last.args ? Number(last.args[family.arg]) : null}
            interactive={grid !== null}
            legal={grid}
            turnMark={grid ? seat : null}
            onPlace={(cell) => {
              const move = grid?.get(cell);
              if (move) onMove(move);
            }}
            locale={locale}
          />
          {legal
            ?.filter((m) => Object.keys(m.args).length === 0)
            .map((m) => (
              <button key={m.action} type="button" className="btn" onClick={() => onMove(m)}>
                {m.action === 'pass' ? t.pass : m.action}
              </button>
            ))}
        </>
      )}
      {g === 'nim' && family.kind === 'base' && (
        <NimBoard {...props} start={nimStart(family.params)} misere={family.params['misere'] === 1} legal={legal} />
      )}
      {(g === 'kalah' || g === 'oware' || g === 'congkak') && family.kind === 'base' && (
        <KalahBoard {...props} game={g} owners={owners} targets={legal ? kalahTargets(legal, seat, (g === 'oware' ? owareView : kalahView)(snap).pits) : null} />
      )}
      {g === 'o-an-quan' && <OAnQuanBoard {...props} names={names} owners={owners} targets={legal ? oAnQuanTargets(legal, seat) : null} />}
      {g === 'dots-and-boxes' && family.kind === 'base' && (
        <DotsBoard {...props} owners={owners} rows={family.params['rows']!} cols={family.params['cols']!} targets={legal ? dotsTargets(legal) : null} />
      )}
      {g === 'nine-mens-morris' && <MorrisBoard {...props} targets={legal ? morrisTargets(legal) : null} />}
      {g === 'reversi' && <ReversiBoard {...props} targets={legal ? reversiTargets(legal) : null} />}
      {g === 'draughts' && <DraughtsBoard {...props} targets={legal ? draughtsTargets(legal) : null} />}
      {isStepGame(g) && <StepBoard {...props} game={g} targets={legal ? stepTargets(g, legal) : null} />}
      {isHuntGame(g) && <HuntBoard {...props} game={g} targets={legal ? huntTargets(g, legal) : null} />}
      {isChessLike(g) && <ChessLikeBoard {...props} game={g} targets={legal ? chessLikeTargets(legal) : null} />}
    </div>
  );
}
