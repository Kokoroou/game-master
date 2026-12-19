import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Board from './Board';
import { createEngine, type GameState } from '../engine';
import { MNK_LIMITS, dataOf, parseMnkParams, placeMove } from '../engine/MockMnkEngine';
import { randomBotMove } from '../engine/randomBot';

type Preset = '3x3' | '15x15' | 'custom';
const PRESETS: Record<Exclude<Preset, 'custom'>, { rows: number; cols: number; k: number }> = {
  '3x3': { rows: 3, cols: 3, k: 3 },
  '15x15': { rows: 15, cols: 15, k: 5 },
};
const MARK = ['X', 'O'];

interface Session {
  /** states[i] = trạng thái sau i nước đi. */
  states: GameState[];
  humanPlayer: number;
  terminal: boolean;
  result: number[] | null;
}

function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

function cellName(cell: number, cols: number): string {
  return `(${Math.floor(cell / cols) + 1}, ${(cell % cols) + 1})`;
}

export default function PlayApp() {
  const engine = useMemo(() => createEngine(), []);
  const [preset, setPreset] = useState<Preset>('3x3');
  const [custom, setCustom] = useState({ rows: 10, cols: 10, k: 5 });
  const [humanFirst, setHumanFirst] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [view, setView] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = useRef(0);
  const sessionRef = useRef<Session | null>(null);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const params = preset === 'custom' ? custom : PRESETS[preset];
  const paramError = useMemo(() => {
    try {
      parseMnkParams(params);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }, [params]);

  const startGame = useCallback(async () => {
    if (paramError) return;
    token.current += 1;
    setError(null);
    try {
      const s0 = await engine.newGame('mnk', { ...params }, randomSeed(), 2);
      setSession({ states: [s0], humanPlayer: humanFirst ? 0 : 1, terminal: false, result: null });
      setView(0);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [engine, params, paramError, humanFirst]);

  const appendMove = useCallback(
    async (cell: number, expectedToken: number) => {
      let next: GameState | null = null;
      let terminal = false;
      let result: number[] | null = null;
      const current = sessionRef.current;
      if (!current) return;
      const last = current.states[current.states.length - 1]!;
      try {
        next = await engine.apply(last, placeMove(cell));
        terminal = await engine.isTerminal(next);
        result = terminal ? await engine.returns(next) : null;
      } catch (e) {
        setError((e as Error).message);
        return;
      }
      if (expectedToken !== token.current) return;
      const states = [...current.states, next];
      const updated = { ...current, states, terminal, result };
      sessionRef.current = updated;
      setSession(updated);
      setView(states.length - 1);
    },
    [engine],
  );

  // Vào trang là có bàn ngay: tự bày ván đầu tiên với thiết lập mặc định.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    void startGame();
  }, [startGame]);

  // Bot đi khi tới lượt.
  useEffect(() => {
    if (!session || session.terminal) return;
    const last = session.states[session.states.length - 1]!;
    if (last.currentPlayer === session.humanPlayer) return;
    const my = token.current;
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const move = await randomBotMove(engine, last);
        if (my !== token.current) return;
        await appendMove(move.args['cell'] as number, my);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        if (my === token.current) setBusy(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [session, engine, appendMove]);

  const lastMoveNote = (() => {
    if (!session || session.states.length < 2) return '';
    const n = session.states.length - 1;
    const m = session.states[n]!.moves[session.states[n]!.moves.length - 1];
    const cols0 = session.states[n]!.params['cols'] as number;
    if (!m) return '';
    const player = (n - 1) % 2;
    const who = player === session.humanPlayer ? 'Bạn' : 'Bot';
    return `${who} (${MARK[player]}) đặt quân ở hàng ${Math.floor((m.args['cell'] as number) / cols0) + 1}, cột ${((m.args['cell'] as number) % cols0) + 1}.`;
  })();
  const announce = busy ? 'Bot đang nghĩ…' : lastMoveNote;

  const latest = session ? session.states.length - 1 : 0;
  const viewing = session ? session.states[view]! : null;
  const isLatest = view === latest;
  const rows = viewing ? (viewing.params['rows'] as number) : 0;
  const cols = viewing ? (viewing.params['cols'] as number) : 0;
  const data = viewing ? dataOf(viewing) : null;
  const humansTurn = !!session && !session.terminal && isLatest && viewing!.currentPlayer === session.humanPlayer;

  function onPlace(cell: number) {
    if (humansTurn) void appendMove(cell, token.current);
  }

  const lastCell = viewing && viewing.moves.length > 0 ? (viewing.moves[viewing.moves.length - 1]!.args['cell'] as number) : null;

  let banner: { text: string; cls: string } | null = null;
  if (session && isLatest && session.terminal && session.result) {
    const mine = session.result[session.humanPlayer] ?? 0;
    banner = mine > 0 ? { text: 'Bạn thắng!', cls: 'win' } : mine < 0 ? { text: 'Bot thắng.', cls: 'lose' } : { text: 'Hoà: bàn đã đầy.', cls: '' };
  } else if (session && !session.terminal && isLatest) {
    banner = {
      text: humansTurn ? `Lượt bạn (${MARK[session.humanPlayer]})` : `Bot đang nghĩ (${MARK[1 - session.humanPlayer]})…`,
      cls: '',
    };
  } else if (session && !isLatest) {
    banner = { text: `Đang xem lại: sau nước thứ ${view}/${latest}`, cls: '' };
  }


  const setNum = (key: 'rows' | 'cols' | 'k') => (e: React.ChangeEvent<HTMLInputElement>) =>
    setCustom((c) => ({ ...c, [key]: Number(e.target.value) }));

  const activePlayer = session && !session.terminal && isLatest ? viewing!.currentPlayer : null;
  const seatName = (p: number) => (session ? (p === session.humanPlayer ? 'Bạn' : 'Bot') : humanFirst === (p === 0) ? 'Bạn' : 'Bot');

  return (
    <div className="play-layout">
      <div className="stage">
        <div className="turn" aria-hidden="true">
          {[0, 1].map((p) => (
            <span key={p} className={`seat p${p + 1}${activePlayer === p ? ' is-active' : ''}`}>
              <MarkIcon value={p} />
              {seatName(p)}
            </span>
          ))}
        </div>
        <p className={`turn-text ${banner?.cls ?? ''}`} role="status" aria-live="polite">
          {session ? banner?.text : 'Đang bày bàn…'}
        </p>
        {session && data && viewing && (
          <Board
            rows={rows}
            cols={cols}
            cells={data.board}
            winLine={data.winLine}
            lastCell={lastCell}
            interactive={humansTurn}
            onPlace={onPlace}
            turnMark={humansTurn ? session.humanPlayer : null}
          />
        )}
        {session && viewing && (
          <p className="board-hint">
            Nối {String(viewing.params['k'])} quân để thắng. Bàn phím: mũi tên, Home, End để di chuyển; Enter hoặc phím cách để đặt quân.
          </p>
        )}
      </div>

      <div className="side">
        <section aria-labelledby="setup-title">
          <h2 id="setup-title">Thiết lập</h2>
          <fieldset className="seg">
            <legend>Cỡ bàn</legend>
            {(['3x3', '15x15', 'custom'] as const).map((p) => (
              <label key={p}>
                <input type="radio" name="preset" checked={preset === p} onChange={() => setPreset(p)} />
                <span>{p === '3x3' ? '3×3' : p === '15x15' ? '15×15' : 'Tuỳ chọn'}</span>
              </label>
            ))}
          </fieldset>
          {preset === 'custom' && (
            <>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="rows">Hàng (m)</label>
                  <input id="rows" name="rows" autoComplete="off" type="number" inputMode="numeric" min={MNK_LIMITS.minSize} max={MNK_LIMITS.maxSize} value={custom.rows} onChange={setNum('rows')} />
                </div>
                <div className="field">
                  <label htmlFor="cols">Cột (n)</label>
                  <input id="cols" name="cols" autoComplete="off" type="number" inputMode="numeric" min={MNK_LIMITS.minSize} max={MNK_LIMITS.maxSize} value={custom.cols} onChange={setNum('cols')} />
                </div>
                <div className="field">
                  <label htmlFor="k">Nối (k)</label>
                  <input id="k" name="k" autoComplete="off" type="number" inputMode="numeric" min={MNK_LIMITS.minK} value={custom.k} onChange={setNum('k')} />
                </div>
              </div>
              <p className="hint">Cạnh bàn từ {MNK_LIMITS.minSize} đến {MNK_LIMITS.maxSize}; k từ {MNK_LIMITS.minK} đến cạnh lớn nhất.</p>
            </>
          )}
          {paramError && <p className="error" role="alert">{paramError}</p>}

          <fieldset className="seg">
            <legend>Đi trước (cầm X)</legend>
            <label><input type="radio" name="first" checked={humanFirst} onChange={() => setHumanFirst(true)} /><span>Bạn</span></label>
            <label><input type="radio" name="first" checked={!humanFirst} onChange={() => setHumanFirst(false)} /><span>Bot</span></label>
          </fieldset>

          <button type="button" className="btn btn-primary" onClick={startGame} disabled={!!paramError}>
            {session ? 'Ván mới' : 'Bắt đầu'}
          </button>
          <p className="hint">Bot hiện đánh ngẫu nhiên; bot mạnh hơn sẽ có ở giai đoạn 1. Không cần đăng nhập.</p>
          {error && <p className="error" role="alert">{error}</p>}
        </section>

        {session && (
          <section aria-labelledby="replay-title">
            <h2 id="replay-title">Xem lại</h2>
            <div className="toolbar" role="group" aria-label="Điều khiển xem lại">
              <button type="button" className="btn btn-sm" aria-label="Về đầu ván" onClick={() => setView(0)} disabled={view === 0}><StepIcon d="M5 4v12M15 4l-7 6 7 6" /></button>
              <button type="button" className="btn btn-sm" aria-label="Lùi một nước" onClick={() => setView((v) => Math.max(0, v - 1))} disabled={view === 0}><StepIcon d="M13 4l-7 6 7 6" /></button>
              <button type="button" className="btn btn-sm" aria-label="Tiến một nước" onClick={() => setView((v) => Math.min(latest, v + 1))} disabled={isLatest}><StepIcon d="M7 4l7 6-7 6" /></button>
              <button type="button" className="btn btn-sm" aria-label="Về hiện tại" onClick={() => setView(latest)} disabled={isLatest}><StepIcon d="M15 4v12M5 4l7 6-7 6" /></button>
            </div>
            {session.states.length === 1 ? (
              <p className="hint">Chưa có nước đi.</p>
            ) : (
              <ol className="movelist" aria-label="Danh sách nước đi">
                {session.states.slice(1).map((s, i) => {
                  const m = s.moves[s.moves.length - 1]!;
                  const player = i % 2 === 0 ? 0 : 1;
                  const who = player === session.humanPlayer ? 'Bạn' : 'Bot';
                  return (
                    <li key={i}>
                      <button type="button" aria-current={view === i + 1 ? 'true' : undefined} onClick={() => setView(i + 1)}>
                        {i + 1}. {who}<span className="sr-only"> ({MARK[player]})</span> {cellName(m.args['cell'] as number, cols)}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        )}
      </div>
      <div className="sr-only" role="status" aria-live="polite">{announce}</div>
    </div>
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

function StepIcon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d={d} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}
