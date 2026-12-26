import { useEffect, useId, useRef, useState } from 'react';
import type { Locale } from '../../i18n';
import { tryApi } from '../../i18n/tryApi';
import {
  asBoard,
  asGames,
  asPosition,
  asSessions,
  describeRequest,
  isKeyShaped,
  tryCall,
  type TryGame,
  type TryMethod,
  type TryPosition,
  type TryResult,
  type TrySession,
} from '../../lib/tryApi';
import Icon from '../ui/Icon';

/** Game chọn sẵn trước khi tải danh mục, để tạo phiên được ngay mà không tốn thêm một lần gọi. */
const STARTER: TryGame[] = [{ id: 'mnk', presets: [{ name: 'tictactoe' }] }];

const sessionPath = (id: string) => `sessions/${encodeURIComponent(id)}`;
const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k]));

/** Playground ở `/developers/playground`. */
export default function Playground({ locale }: { locale: Locale }) {
  const t = tryApi[locale];
  const uid = useId();
  // Ô không điều khiển bởi React: React chép giá trị của ô điều khiển vào thuộc tính `value` trong DOM.
  const input = useRef<HTMLInputElement>(null);
  const [hasKey, setHasKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [request, setRequest] = useState<{ http: string; curl: string } | null>(null);
  const [result, setResult] = useState<TryResult | null>(null);
  const [position, setPosition] = useState<TryPosition | null>(null);
  const [sessions, setSessions] = useState<TrySession[] | null>(null);
  const [catalog, setCatalog] = useState<TryGame[] | null>(null);
  const [game, setGame] = useState('mnk');
  const [preset, setPreset] = useState('tictactoe');
  // Tăng mỗi lần quên khoá: phản hồi về muộn của khoá cũ bị bỏ.
  const epoch = useRef(0);

  /** Bỏ mọi thứ nhận được bằng khoá đang dùng. */
  function drop() {
    setError('');
    setRequest(null);
    setResult(null);
    setPosition(null);
    setSessions(null);
  }

  function forget() {
    epoch.current++;
    if (input.current) input.current.value = '';
    setHasKey(false);
    setBusy(false);
    drop();
  }

  useEffect(() => {
    // Khoá có thể được dán trước khi island khởi động.
    setHasKey(!!input.current?.value.trim());
    // Trang quay lại từ bộ đệm lui/tới giữ nguyên nội dung: bỏ khoá ngay khi rời trang.
    window.addEventListener('pagehide', forget);
    return () => window.removeEventListener('pagehide', forget);
  }, []);

  async function send(method: TryMethod, path: string, body?: unknown) {
    const key = input.current?.value.trim() ?? '';
    if (!key || busy) return;
    if (!isKeyShaped(key)) return setError(t.badKey);
    const run = epoch.current;
    setBusy(true);
    setError('');
    setResult(null);
    setRequest(describeRequest(method, path, body, location.origin));
    const r = await tryCall(key, method, path, body);
    if (run !== epoch.current) return;
    setBusy(false);
    setResult(r);
    if (r.status === 0) return setError(t.offline);

    // Phiên đã xoá, hoặc máy chủ báo không còn: bỏ khỏi thế cờ và danh sách.
    const gone = /^sessions\/([^/]+)/.exec(path)?.[1];
    if (gone && (r.status === 404 || (method === 'DELETE' && r.status === 204))) {
      setPosition((p) => (p && encodeURIComponent(p.session_id) === gone ? null : p));
      setSessions((list) => list?.filter((s) => encodeURIComponent(s.session_id) !== gone) ?? null);
      return;
    }
    if (r.status >= 300) return;
    const next = asPosition(r.body);
    if (next) {
      setPosition(next);
      // Danh sách đã tải không còn đúng.
      if (method === 'POST') setSessions(null);
    }
    const list = asSessions(r.body);
    if (list) setSessions(list);
    const games = asGames(r.body);
    if (games?.length) {
      setCatalog(games);
      if (!games.some((g) => g.id === game)) {
        setGame(games[0]!.id);
        setPreset('');
      }
    }
  }

  const off = !hasKey || busy;
  const games = catalog ?? STARTER;
  const presets = games.find((g) => g.id === game)?.presets ?? [];
  const board = position ? asBoard(position.board) : null;

  return (
    <div className="playground">
      <div>
        <section className="card card-pad">
          <p className="hint">{t.intro}</p>
          <div className="field">
            <label htmlFor={`${uid}-key`}>{t.keyLabel}</label>
            <input
              ref={input}
              id={`${uid}-key`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              // Đổi khoá giữa lúc đang gọi sẽ làm phản hồi của khoá cũ hiện dưới khoá mới.
              readOnly={busy}
              data-1p-ignore
              data-lpignore="true"
              data-bwignore
              onChange={(e) => {
                setHasKey(!!e.target.value.trim());
                // Phiên và phản hồi đang giữ thuộc khoá cũ.
                drop();
              }}
            />
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-sm" disabled={off} onClick={() => void send('GET', 'games')}>{t.games}</button>
            <button type="button" className="btn btn-sm" disabled={off} onClick={() => void send('GET', 'sessions')}>{t.sessions}</button>
            <button type="button" className="btn btn-sm" disabled={!hasKey} onClick={forget}>{t.forget}</button>
          </div>
          <p className="hint">{t.quota}</p>
          <p className="hint">{t.safety}</p>
          {error && <p className="error" role="alert">{error}</p>}
        </section>

        <section className="card card-pad" aria-labelledby={`${uid}-setup`}>
          <h2 id={`${uid}-setup`}>{t.setup}</h2>
          <div className="try-pickers">
            <div className="field">
              <label htmlFor={`${uid}-game`}>{t.game}</label>
              <select
                id={`${uid}-game`}
                value={game}
                translate="no"
                onChange={(e) => {
                  setGame(e.target.value);
                  setPreset('');
                }}
              >
                {games.map((g) => <option key={g.id} value={g.id}>{g.id}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${uid}-preset`}>{t.preset}</label>
              <select id={`${uid}-preset`} value={preset} onChange={(e) => setPreset(e.target.value)}>
                <option value="">{t.noPreset}</option>
                {presets.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
            </div>
          </div>
          {!catalog && <p className="hint">{t.catalogHint}</p>}
          <p className="hint">{t.expiry}</p>
          <div className="form-actions">
            <button type="button" className="btn btn-sm btn-primary" disabled={off} onClick={() => void send('POST', 'sessions', { game, ...(preset ? { preset } : {}) })}>
              <Icon name="plus" size={18} />
              {t.create}
            </button>
          </div>
        </section>

        {sessions && (
          <section className="card card-pad" aria-labelledby={`${uid}-list`}>
            <h2 id={`${uid}-list`}>{t.yours}</h2>
            {sessions.length === 0 ? (
              <p className="hint">{t.none}</p>
            ) : (
              <ul className="row-list try-sessions">
                {sessions.map((s) => (
                  <li key={s.session_id}>
                    <span translate="no">{`${s.game} · ply ${s.ply} · ${s.session_id}`}</span>
                    <span className="btn-row">
                      <button type="button" className="btn btn-sm" disabled={off} aria-label={fill(t.openNamed, { id: s.session_id })} onClick={() => void send('GET', sessionPath(s.session_id))}>
                        {t.openSession}
                      </button>
                      <button type="button" className="btn btn-sm" disabled={off} aria-label={fill(t.removeNamed, { id: s.session_id })} onClick={() => void send('DELETE', sessionPath(s.session_id))}>
                        {t.listRemove}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="card card-pad" aria-labelledby={`${uid}-position`}>
          <h2 id={`${uid}-position`}>{t.position}</h2>
          {!position ? (
            <p className="hint">{t.empty}</p>
          ) : (
            <>
              <p>
                {fill(position.terminal ? t.overFacts : t.facts, {
                  game: position.game ?? '?',
                  ply: position.ply,
                  seat: position.to_move ?? '?',
                  winner: position.winner ?? t.noWinner,
                })}
              </p>
              {board && (
                <>
                  <div className="try-board" tabIndex={0} role="region" aria-label={t.boardLabel} translate="no">
                    <table>
                      <tbody>
                        {Array.from({ length: board.rows }, (_, row) => (
                          <tr key={row}>
                            {Array.from({ length: board.cols }, (_, col) => {
                              const i = row * board.cols + col;
                              const cell = board.cells[i];
                              return cell ? (
                                <td key={col} data-seat={cell.owner} title={cell.piece}>{`${cell.piece.slice(0, 2)}·${cell.owner}`}</td>
                              ) : (
                                <td key={col}>{i}</td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="hint">{t.boardHint}</p>
                </>
              )}
              {!position.terminal && (
                <div role="group" aria-labelledby={`${uid}-moves`}>
                  <h3 id={`${uid}-moves`}>{t.moves}</h3>
                  <div className="try-moves" translate="no">
                    {position.legal_moves.map(({ code, move }) => (
                      <button
                        key={code}
                        type="button"
                        className="btn btn-sm"
                        title={JSON.stringify(move)}
                        disabled={off}
                        onClick={() => void send('POST', `${sessionPath(position.session_id)}/legal-moves`, {
                          revision: position.revision,
                          ply: position.ply,
                          moves: [{ move: code }],
                        })}
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="form-actions">
                <button type="button" className="btn btn-sm" disabled={off} onClick={() => void send('GET', sessionPath(position.session_id))}>{t.read}</button>
                <button type="button" className="btn btn-sm" disabled={off} onClick={() => void send('DELETE', sessionPath(position.session_id))}>{t.remove}</button>
              </div>
            </>
          )}
        </section>
      </div>

      <div>
        <section className="card card-pad" aria-labelledby={`${uid}-traffic`}>
          <h2 id={`${uid}-traffic`}>{t.traffic}</h2>
          <p className="hint try-status" role="status">
            {busy ? t.sending : result && result.status !== 0 ? <span translate="no">{`${result.method} ${result.path} → ${result.status}`}</span> : ''}
          </p>
          {!request && <p className="hint">{t.trafficEmpty}</p>}
          {result?.remaining != null && <p className="hint">{fill(t.remaining, { n: result.remaining })}</p>}
          {request && (
            <>
              <h3>{t.request}</h3>
              <pre className="code" tabIndex={0} aria-label={t.request} translate="no" data-testid="try-request"><code>{request.http}</code></pre>
              <details>
                <summary>{t.curl}</summary>
                <pre className="code" tabIndex={0} aria-label={t.curl} translate="no" data-testid="try-curl"><code>{request.curl}</code></pre>
              </details>
            </>
          )}
          {result && result.text && (
            <>
              <h3 className="try-response-head">
                {t.response}
                {result.status !== 0 && <span className={`badge ${result.status < 300 ? 'tone-ok' : 'tone-danger'}`}>{result.status}</span>}
              </h3>
              <pre className="code" tabIndex={0} aria-label={t.response} translate="no" data-testid="try-response"><code>{result.text}</code></pre>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
