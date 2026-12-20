import { useCallback, useEffect, useId, useState } from 'react';
import { LEVELS, LEVEL_LABEL } from '../engine/bots';
import {
  ACTION_LABEL,
  AdminApiError,
  adminFetch,
  formatTime,
  GAME_LABEL,
  type AdminUser,
  type AuditEntry,
  type BotConfig,
  type BotsResponse,
  type Page,
  type UserDetail,
} from '../lib/admin';

type Gate = { status: 'loading' } | { status: 'ok'; email: string } | { status: 'denied'; reason: 'login' | 'forbidden' | 'error'; message: string };
type Tab = 'users' | 'bots' | 'audit';
const TABS: { id: Tab; label: string }[] = [
  { id: 'users', label: 'Người chơi' },
  { id: 'bots', label: 'Bot' },
  { id: 'audit', label: 'Nhật ký' },
];

function errorText(e: unknown): string {
  return e instanceof AdminApiError ? e.message : 'Đã có lỗi, thử lại sau.';
}

export default function AdminApp() {
  const [gate, setGate] = useState<Gate>({ status: 'loading' });
  const [tab, setTab] = useState<Tab>('users');

  useEffect(() => {
    adminFetch<{ admin: { email: string } }>('/api/admin/me')
      .then((r) => setGate({ status: 'ok', email: r.admin.email }))
      .catch((e: unknown) => {
        if (e instanceof AdminApiError && e.status === 401) setGate({ status: 'denied', reason: 'login', message: 'Bạn cần đăng nhập để vào trang quản trị.' });
        else if (e instanceof AdminApiError && e.status === 403) setGate({ status: 'denied', reason: 'forbidden', message: 'Tài khoản của bạn không có quyền truy cập trang quản trị.' });
        else setGate({ status: 'denied', reason: 'error', message: errorText(e) });
      });
  }, []);

  if (gate.status === 'loading') return <p role="status">Đang kiểm tra quyền truy cập…</p>;
  if (gate.status === 'denied') {
    return (
      <div className="admin-denied" role="alert">
        <h2>Không có quyền truy cập</h2>
        <p>{gate.message}</p>
        {gate.reason === 'login' && (
          <p>
            <a className="btn btn-primary" href="/api/auth/google/login">Đăng nhập với Google</a>
          </p>
        )}
        <p>
          <a className="text-link" href="/">Về trang chủ</a>
        </p>
      </div>
    );
  }

  return (
    <>
      <p className="muted">Đăng nhập với quyền admin: {gate.email}</p>
      <div className="admin-tabs" role="tablist" aria-label="Mục quản trị">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className="btn btn-sm"
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              const i = TABS.findIndex((x) => x.id === tab);
              const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]!;
              setTab(next.id);
              document.getElementById(`tab-${next.id}`)?.focus();
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="admin-panel">
        {tab === 'users' && <UsersPanel />}
        {tab === 'bots' && <BotsPanel />}
        {tab === 'audit' && <AuditPanel />}
      </section>
    </>
  );
}

function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav className="admin-pager" aria-label="Phân trang">
      <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Trang trước</button>
      <span aria-live="polite">Trang {page}/{pages} · {total} mục</span>
      <button type="button" className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Trang sau</button>
    </nav>
  );
}

function UsersPanel() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'banned'>('all');
  const [query, setQuery] = useState({ q: '', status: 'all', page: 1 });
  const [data, setData] = useState<Page<AdminUser> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const qId = useId();
  const statusId = useId();

  useEffect(() => {
    let cancelled = false;
    setError(null);
    const params = new URLSearchParams({ q: query.q, status: query.status, page: String(query.page), pageSize: '20' });
    adminFetch<Page<AdminUser>>(`/api/admin/users?${params}`)
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [query, reload]);

  function onSearch(e: { preventDefault(): void }) {
    e.preventDefault();
    setQuery({ q: q.trim(), status, page: 1 });
  }

  if (selected) {
    return (
      <UserDetailView
        userId={selected}
        onBack={() => {
          setSelected(null);
          setReload((n) => n + 1);
        }}
      />
    );
  }

  return (
    <>
      <h2 className="section-title">Người chơi</h2>
      <form className="admin-filters" onSubmit={onSearch} role="search">
        <div className="field">
          <label htmlFor={qId}>Tìm theo tên, email hoặc mã</label>
          <input id={qId} type="search" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={statusId}>Trạng thái</label>
          <select id={statusId} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">Tất cả</option>
            <option value="active">Đang hoạt động</option>
            <option value="banned">Bị khoá</option>
          </select>
        </div>
        <button type="submit" className="btn">Tìm</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p role="status">Đang tải…</p>}
      {data && (
        <>
          {data.items.length === 0 ? (
            <p>Không có người chơi nào khớp.</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Bảng người chơi">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Người chơi</th>
                    <th scope="col">Email</th>
                    <th scope="col">Hoạt động gần nhất</th>
                    <th scope="col">Số ván</th>
                    <th scope="col">Xếp hạng</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col"><span className="sr-only">Thao tác</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((u) => (
                    <tr key={u.id}>
                      <th scope="row">{u.displayName}</th>
                      <td>{u.emails.join(', ') || '—'}</td>
                      <td>{formatTime(u.lastActiveAt)}</td>
                      <td>{u.gamesCount}</td>
                      <td>{u.ratings.length ? u.ratings.map((r) => `${GAME_LABEL[r.gameId] ?? r.gameId}: ${r.score}`).join('; ') : '—'}</td>
                      <td>{u.ban ? <span className="admin-badge admin-badge-ban">Bị khoá</span> : 'Hoạt động'}</td>
                      <td>
                        <button type="button" className="btn btn-sm" onClick={() => setSelected(u.id)} aria-label={`Chi tiết ${u.displayName}`}>
                          Chi tiết
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => setQuery((x) => ({ ...x, page }))} />
        </>
      )}
    </>
  );
}

function seatLabel(seat: { userId: string | null; botLevel: number | null }, userId: string): string {
  if (seat.botLevel !== null) return `Bot ${LEVEL_LABEL[LEVELS[seat.botLevel] ?? 'random'] ?? seat.botLevel}`;
  if (seat.userId === userId) return 'Người này';
  return seat.userId ? 'Người khác' : 'Khách';
}

function outcome(g: UserDetail['recentGames'][number], userId: string): string {
  const seatIdx = g.seats?.findIndex((s) => s.userId === userId) ?? -1;
  const ret = g.result?.returns;
  if (seatIdx < 0 || !ret || ret[seatIdx] === undefined) return '—';
  const mine = ret[seatIdx]!;
  const best = Math.max(...ret);
  if (mine < best) return 'Thua';
  return ret.filter((r) => r === best).length > 1 ? 'Hoà' : 'Thắng';
}

function UserDetailView({ userId, onBack }: { userId: string; onBack: () => void }) {
  const [data, setData] = useState<UserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const reasonId = useId();

  const load = useCallback(() => {
    adminFetch<UserDetail>(`/api/admin/users/${encodeURIComponent(userId)}`)
      .then(setData)
      .catch((e: unknown) => setError(errorText(e)));
  }, [userId]);
  useEffect(load, [load]);

  async function act(kind: 'ban' | 'unban') {
    if (!data) return;
    if (kind === 'ban' && !window.confirm(`Khoá tài khoản ${data.user.displayName}? Mọi phiên đăng nhập của người này sẽ bị huỷ.`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (kind === 'ban') {
        const r = await adminFetch<{ revokedSessions: number }>(`/api/admin/users/${encodeURIComponent(userId)}/ban`, {
          method: 'POST',
          body: { reason: reason.trim() || undefined },
        });
        setNotice(`Đã khoá tài khoản, huỷ ${r.revokedSessions} phiên.`);
        setReason('');
      } else {
        await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/unban`, { method: 'POST', body: {} });
        setNotice('Đã mở khoá tài khoản.');
      }
      load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p>
        <button type="button" className="btn btn-sm" onClick={onBack}>← Danh sách người chơi</button>
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <p role="status" className="admin-notice">{notice}</p>
      {!data && !error && <p role="status">Đang tải…</p>}
      {data && (
        <>
          <h2 className="section-title">{data.user.displayName}</h2>
          <dl className="admin-facts">
            <dt>Mã</dt>
            <dd><code>{data.user.id}</code></dd>
            <dt>Tài khoản</dt>
            <dd>
              {data.user.accounts.map((a) => `${a.provider}: ${a.email ?? '—'}${a.emailVerified ? '' : ' (chưa xác minh)'}`).join('; ') || '—'}
            </dd>
            <dt>Tạo lúc</dt>
            <dd>{formatTime(data.user.createdAt)}</dd>
            <dt>Hoạt động gần nhất</dt>
            <dd>{formatTime(data.user.lastActiveAt)}</dd>
            <dt>Phiên còn hạn</dt>
            <dd>{data.user.activeSessions}</dd>
            <dt>Số ván</dt>
            <dd>{data.user.gamesCount}</dd>
            <dt>Xếp hạng</dt>
            <dd>
              {data.user.ratings.length
                ? data.user.ratings.map((r) => `${GAME_LABEL[r.gameId] ?? r.gameId}: ${r.score} (${r.gamesPlayed} ván)`).join('; ')
                : '—'}
            </dd>
            <dt>Trạng thái</dt>
            <dd>
              {data.user.ban
                ? `Bị khoá từ ${formatTime(data.user.ban.at)}${data.user.ban.reason ? `, lý do: ${data.user.ban.reason}` : ''}`
                : data.user.isAdmin
                  ? 'Admin'
                  : 'Hoạt động'}
            </dd>
          </dl>

          {data.user.ban ? (
            <button type="button" className="btn" disabled={busy} onClick={() => act('unban')}>Mở khoá tài khoản</button>
          ) : (
            !data.user.isAdmin && (
              <form
                className="admin-filters"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act('ban');
                }}
              >
                <div className="field">
                  <label htmlFor={reasonId}>Lý do khoá (tuỳ chọn)</label>
                  <input id={reasonId} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
                </div>
                <button type="submit" className="btn admin-danger" disabled={busy}>Khoá tài khoản</button>
              </form>
            )
          )}

          <h3 className="section-title">Ván gần đây</h3>
          {data.recentGames.length === 0 ? (
            <p>Chưa có ván nào được lưu.</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Ván gần đây">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Thời gian</th>
                    <th scope="col">Game</th>
                    <th scope="col">Ghế</th>
                    <th scope="col">Kết quả</th>
                    <th scope="col">Đã kiểm</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentGames.map((g) => (
                    <tr key={g.id}>
                      <td>{formatTime(g.createdAt)}</td>
                      <td>{GAME_LABEL[g.gameId] ?? g.gameId}</td>
                      <td>{g.seats ? g.seats.map((s) => seatLabel(s, userId)).join(' · ') : `${g.players} người`}</td>
                      <td>{outcome(g, userId)}</td>
                      <td>{g.verified ? 'Có' : 'Không'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.recentMatches.length > 0 && (
            <>
              <h3 className="section-title">Trận với người gần đây</h3>
              <ul>
                {data.recentMatches.map((m) => (
                  <li key={m.id}>
                    {GAME_LABEL[m.gameId] ?? m.gameId}, {m.players} người, ghế {m.seat + 1}:{' '}
                    {m.status === 'finished' ? 'đã kết thúc' : m.status === 'active' ? 'đang chơi' : 'chờ người'} ({formatTime(m.updatedAt)})
                  </li>
                ))}
              </ul>
            </>
          )}

          {data.audit.length > 0 && (
            <>
              <h3 className="section-title">Nhật ký với người này</h3>
              <ul>
                {data.audit.map((a) => (
                  <li key={a.id}>
                    {formatTime(a.createdAt)}: {ACTION_LABEL[a.action] ?? a.action} bởi {a.adminEmail}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </>
  );
}

function pct(n: number, d: number): string {
  return d === 0 ? '—' : `${Math.round((n / d) * 100)}%`;
}

function BotsPanel() {
  const [data, setData] = useState<BotsResponse | null>(null);
  const [draft, setDraft] = useState<BotConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    adminFetch<BotsResponse>('/api/admin/bots')
      .then((d) => {
        setData(d);
        setDraft(structuredClone(d.config));
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, []);

  function update(gameId: string, fn: (g: BotConfig['games'][string]) => void) {
    setDraft((d) => {
      if (!d) return d;
      const next = structuredClone(d);
      fn(next.games[gameId]!);
      return next;
    });
    setNotice(null);
  }

  async function save(e: { preventDefault(): void }) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await adminFetch<{ config: BotConfig; updatedAt: number }>('/api/admin/bots', { method: 'PUT', body: draft });
      setData((d) => (d ? { ...d, config: r.config, updatedAt: r.updatedAt } : d));
      setNotice('Đã lưu cấu hình bot. Người chơi nhận cấu hình mới khi tải lại trang chơi.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <p className="error" role="alert">{error}</p>;
  if (!data || !draft) return <p role="status">Đang tải…</p>;

  return (
    <>
      <h2 className="section-title">Bot</h2>
      <p className="muted">
        Bot chạy trên máy người chơi; cấu hình này quyết định mức nào được chọn, số mô phỏng mỗi nước và mức mặc định. Mức vẫn bị
        tắt tự động nếu quá chậm với cỡ bàn đang chọn. Cập nhật lần cuối: {formatTime(data.updatedAt)}
        {data.updatedAt === null ? ' (đang dùng mặc định)' : ''}.
      </p>
      <form onSubmit={save}>
        {Object.entries(draft.games).map(([gameId, g]) => (
          <fieldset key={gameId} className="admin-fieldset">
            <legend>{GAME_LABEL[gameId] ?? gameId}</legend>
            <div className="table-scroll" tabIndex={0} role="region" aria-label={`Mức bot ${GAME_LABEL[gameId] ?? gameId}`}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Mức</th>
                    <th scope="col">Bật</th>
                    <th scope="col">Số mô phỏng mỗi nước</th>
                    <th scope="col">Mặc định</th>
                    <th scope="col">Ván với người</th>
                    <th scope="col">Người thắng / bot thắng / hoà</th>
                  </tr>
                </thead>
                <tbody>
                  {LEVELS.map((l) => {
                    const s = data.stats[gameId]?.[l];
                    const lv = g.levels[l];
                    return (
                      <tr key={l}>
                        <th scope="row">{LEVEL_LABEL[l]}</th>
                        <td>
                          <input
                            type="checkbox"
                            checked={lv.enabled}
                            aria-label={`Bật mức ${LEVEL_LABEL[l]} cho ${GAME_LABEL[gameId] ?? gameId}`}
                            onChange={(e) => update(gameId, (x) => void (x.levels[l].enabled = e.target.checked))}
                          />
                        </td>
                        <td>
                          {l === 'random' ? (
                            <span className="muted">Không mô phỏng</span>
                          ) : (
                            <input
                              type="number"
                              className="admin-num"
                              min={10}
                              max={20000}
                              step={10}
                              required
                              value={lv.iterations}
                              aria-label={`Số mô phỏng mức ${LEVEL_LABEL[l]} cho ${GAME_LABEL[gameId] ?? gameId}`}
                              onChange={(e) => update(gameId, (x) => void (x.levels[l].iterations = Number(e.target.value)))}
                            />
                          )}
                          {l !== 'random' && data.defaults.games[gameId] && lv.iterations !== data.defaults.games[gameId]!.levels[l].iterations && (
                            <span className="muted"> (gốc {data.defaults.games[gameId]!.levels[l].iterations})</span>
                          )}
                        </td>
                        <td>
                          <input
                            type="radio"
                            name={`default-${gameId}`}
                            checked={g.defaultLevel === l}
                            disabled={!lv.enabled}
                            aria-label={`Mức mặc định ${GAME_LABEL[gameId] ?? gameId}: ${LEVEL_LABEL[l]}`}
                            onChange={() => update(gameId, (x) => void (x.defaultLevel = l))}
                          />
                        </td>
                        <td>{s?.games ?? 0}</td>
                        <td>
                          {s && s.games > 0
                            ? `${pct(s.humanWins, s.games)} / ${pct(s.botWins, s.games)} / ${pct(s.draws, s.games)}`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!g.levels[g.defaultLevel].enabled && <p className="error" role="alert">Mức mặc định đang bị tắt; chọn mức khác.</p>}
          </fieldset>
        ))}
        <p className="muted">Thống kê từ {data.sampledGames} ván có bot gần nhất đã lưu trên máy chủ.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <p role="status" className="admin-notice">{notice}</p>
        <div className="admin-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>Lưu cấu hình</button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              setDraft(structuredClone(data.defaults));
              setNotice('Đã điền giá trị gốc; bấm Lưu để áp dụng.');
            }}
          >
            Điền giá trị gốc
          </button>
        </div>
      </form>
    </>
  );
}

function AuditPanel() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<AuditEntry> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    adminFetch<Page<AuditEntry>>(`/api/admin/audit?page=${page}&pageSize=30`)
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [page]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data) return <p role="status">Đang tải…</p>;
  return (
    <>
      <h2 className="section-title">Nhật ký hành động admin</h2>
      {data.items.length === 0 ? (
        <p>Chưa có hành động nào.</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Nhật ký">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Thời gian</th>
                <th scope="col">Admin</th>
                <th scope="col">Hành động</th>
                <th scope="col">Đối tượng</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id}>
                  <td>{formatTime(a.createdAt)}</td>
                  <td>{a.adminEmail}</td>
                  <td>
                    {ACTION_LABEL[a.action] ?? a.action}
                    {a.action === 'user.ban' && (a.details as { reason?: string | null } | null)?.reason
                      ? ` (lý do: ${(a.details as { reason: string }).reason})`
                      : ''}
                  </td>
                  <td>{a.targetType === 'user' ? (a.targetName ?? a.targetId) : a.targetId ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
    </>
  );
}
