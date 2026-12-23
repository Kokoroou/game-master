import { useEffect, useId, useRef, useState } from 'react';
import type { Locale } from '../../i18n';
import { tryApi } from '../../i18n/tryApi';
import { asPosition, isKeyShaped, tryCall, type TryPosition, type TryResult } from '../../lib/tryApi';

/** Ô "Gọi thử" ở `/developers`. */
export default function TryApi({ locale }: { locale: Locale }) {
  const t = tryApi[locale];
  const keyId = useId();
  // Ô không điều khiển bởi React: React chép giá trị của ô điều khiển vào thuộc tính `value` trong DOM.
  const input = useRef<HTMLInputElement>(null);
  const [hasKey, setHasKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TryResult | null>(null);
  const [position, setPosition] = useState<TryPosition | null>(null);
  // Tăng mỗi lần quên khoá: phản hồi về muộn của khoá cũ bị bỏ.
  const epoch = useRef(0);

  function forget() {
    epoch.current++;
    if (input.current) input.current.value = '';
    setHasKey(false);
    setBusy(false);
    setError('');
    setResult(null);
    setPosition(null);
  }

  useEffect(() => {
    // Khoá có thể được dán trước khi island khởi động.
    setHasKey(!!input.current?.value.trim());
    // Trang quay lại từ bộ đệm lui/tới giữ nguyên nội dung: bỏ khoá ngay khi rời trang.
    window.addEventListener('pagehide', forget);
    return () => window.removeEventListener('pagehide', forget);
  }, []);

  async function send(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown) {
    const key = input.current?.value.trim() ?? '';
    if (!key || busy) return;
    if (!isKeyShaped(key)) return setError(t.badKey);
    const run = epoch.current;
    setBusy(true);
    setError('');
    setResult(null);
    const r = await tryCall(key, method, path, body);
    if (run !== epoch.current) return;
    setBusy(false);
    setResult(r);
    if (r.status === 0) return setError(t.offline);
    const next = asPosition(r.body);
    if (next) setPosition(next);
    else if (position && path.startsWith(sessionPath(position)) && (r.status === 204 || r.status === 404)) setPosition(null);
  }

  const sessionPath = (p: TryPosition) => `sessions/${encodeURIComponent(p.session_id)}`;
  const off = !hasKey || busy;

  return (
    <div className="card panel try-api">
      <div className="field">
        <label htmlFor={keyId}>{t.keyLabel}</label>
        <input
          ref={input}
          id={keyId}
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
            setError('');
            // Phiên đang giữ thuộc khoá cũ.
            setPosition(null);
          }}
        />
      </div>

      <div className="form-actions">
        <button type="button" className="btn btn-sm" disabled={off} onClick={() => void send('GET', 'games')}>{t.games}</button>
        <button type="button" className="btn btn-sm" disabled={off} onClick={() => void send('GET', 'sessions')}>{t.sessions}</button>
        <button type="button" className="btn btn-sm btn-primary" disabled={off} onClick={() => void send('POST', 'sessions', { game: 'mnk', preset: 'tictactoe' })}>
          {t.create}
        </button>
        <button type="button" className="btn btn-sm" disabled={!hasKey} onClick={forget}>{t.forget}</button>
      </div>

      {position && (
        <>
          <p className="hint">{position.terminal ? t.over : t.created}</p>
          {!position.terminal && (
            <div role="group" aria-labelledby={`${keyId}-moves`}>
              <p id={`${keyId}-moves`} className="hint">{t.moves}</p>
              <div className="try-moves" translate="no">
                {position.legal_moves.map(({ code }) => (
                  <button
                    key={code}
                    type="button"
                    className="btn btn-sm"
                    disabled={off}
                    onClick={() => void send('POST', `${sessionPath(position)}/legal-moves`, {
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
            <button type="button" className="btn btn-sm" disabled={off} onClick={() => void send('DELETE', sessionPath(position))}>{t.remove}</button>
          </div>
        </>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      <p className="hint try-status" role="status">
        {busy ? t.sending : result && result.status !== 0 ? <span translate="no">{`${result.method} ${result.path} → ${result.status}`}</span> : ''}
      </p>
      {result && result.text && (
        <pre className="code" tabIndex={0} aria-label={t.response} translate="no"><code>{result.text}</code></pre>
      )}
    </div>
  );
}
