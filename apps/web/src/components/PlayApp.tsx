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
  const [gameId, setGameId] = useState<'mnk' | 'ca-ngua'>('mnk');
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

  return (
    <div>
      <div className="game-picker" role="group" aria-label="Chọn game">
        <button type="button" className="btn" aria-pressed={gameId === 'mnk'} onClick={() => setGameId('mnk')}>
          Cờ caro m,n,k
        </button>
        <button type="button" className="btn" aria-pressed={false} disabled title="Chưa có">
          Cờ cá ngựa <span className="badge soon">sắp có</span>
        </button>
      </div>

      <div className="play-layout">
        <div className="panel">
          <h2>Thiết lập ván</h2>
          <fieldset className="seg">
            <legend className="sr-only">Cỡ bàn</legend>
            {(['3x3', '15x15', 'custom'] as const).map((p) => (
              <label key={p}>
                <input type="radio" name="preset" checked={preset === p} onChange={() => setPreset(p)} />
                {p === '3x3' ? '3×3, k=3' : p === '15x15' ? '15×15, k=5' : 'Tuỳ chọn'}
              </label>
            ))}
          </fieldset>
          {preset === 'custom' && (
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
          )}
          {preset === 'custom' && <p className="hint">Cạnh bàn từ {MNK_LIMITS.minSize} đến {MNK_LIMITS.maxSize}; k từ {MNK_LIMITS.minK} đến cạnh lớn nhất.</p>}
          {paramError && <p className="error" role="alert">{paramError}</p>}

          <fieldset className="seg" style={{ marginTop: '.8rem' }}>
            <legend>Ai đi trước</legend>
            <label><input type="radio" name="first" checked={humanFirst} onChange={() => setHumanFirst(true)} /> Bạn (X)</label>
            <label><input type="radio" name="first" checked={!humanFirst} onChange={() => setHumanFirst(false)} /> Bot (X)</label>
          </fieldset>

          <button type="button" className="btn btn-primary" onClick={startGame} disabled={!!paramError}>
            {session ? 'Ván mới' : 'Bắt đầu'}
          </button>
          <p className="hint" style={{ marginTop: '.8rem' }}>
            Bot hiện là bot ngẫu nhiên chạy bằng engine tạm bằng TypeScript. Bot mạnh hơn (MCTS) sẽ có ở giai đoạn 1. Chơi với bot không cần đăng nhập.
          </p>
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        <div>
          {!session && <p>Chọn cỡ bàn rồi bấm <strong>Bắt đầu</strong>.</p>}
          {session && data && viewing && (
            <>
              <div className={`banner ${banner?.cls ?? ''}`} role="status" aria-live="polite">{banner?.text}</div>
              <Board
                rows={rows}
                cols={cols}
                cells={data.board}
                winLine={data.winLine}
                lastCell={lastCell}
                interactive={humansTurn}
                onPlace={onPlace}
              />
              <p className="hint" style={{ textAlign: 'center' }}>
                {rows}×{cols}, nối {String(viewing.params['k'])} quân. Dùng phím mũi tên (Home, End) để di chuyển, Enter hoặc cách để đặt quân.
              </p>

              <div className="panel" style={{ marginTop: '1rem' }}>
                <h3>Xem lại ván</h3>
                <div className="toolbar" role="group" aria-label="Điều khiển xem lại">
                  <button type="button" className="btn btn-sm" onClick={() => setView(0)} disabled={view === 0}>Về đầu ván</button>
                  <button type="button" className="btn btn-sm" onClick={() => setView((v) => Math.max(0, v - 1))} disabled={view === 0}>Lùi một nước</button>
                  <button type="button" className="btn btn-sm" onClick={() => setView((v) => Math.min(latest, v + 1))} disabled={isLatest}>Tiến một nước</button>
                  <button type="button" className="btn btn-sm" onClick={() => setView(latest)} disabled={isLatest}>Về hiện tại</button>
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
                            {i + 1}. {who} ({MARK[player]}) → {cellName(m.args['cell'] as number, cols)}
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="sr-only" role="status" aria-live="polite">{announce}</div>
    </div>
  );
}
