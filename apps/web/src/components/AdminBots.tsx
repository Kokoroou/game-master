import { countsPositions } from '../engine/botRegistry';
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatMs, THINK_BUDGET_MS } from '../engine/bots';
import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminBots } from '../i18n/adminBots';
import { adminCharts } from '../i18n/adminCharts';
import { botJobs } from '../i18n/botJobs';
import { adminHistory } from '../i18n/adminHistory';
import { AdminApiError, adminFetch, formatTime, type BotConfig, type ApiBotConfig, type BotsResponse, type GameBotConfig, type LotBoard } from '../lib/admin';
import { botRows, bySkill, isWebGame, REGISTRY, scaleTables, type BotRow, type BotTag, type ScaleTable } from '../lib/botRatings';
import { gameName, scaleName } from '../i18n/gameNames';
import { FAMILIES } from '../lib/families';
import { scaleJob } from '../lib/jobs';
import { PLANNED } from '../lib/plan';
import type { Thumb } from '../lib/lineageDetails';
import BotDashboard from './AdminBotCharts';
import BotJobs from './BotJobs';
import AdminBotDetail from './AdminBotDetail';
import BotMark, { ALGORITHM_MAJOR, BotMarkKey } from './BotMark';
import LineageThumb from './guide/LineageThumb';
import Donut, { Legend } from './ui/Donut';
import GameBadge from './ui/GameBadge';
import Icon from './ui/Icon';
import { LevelBars } from './ui/Meter';
import '../styles/admin-bots.css';

const PLAYER = ['easy', 'medium', 'hard'] as const;
const PILL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard', released: 'Released' } as const;
const EVAL = 'eval';
const OTHER = 'other';

/** Ba bước của một game, theo thứ tự quản trị viên đi: xem biểu đồ, chỉnh web, rồi tới API. */
const STEPS = ['stats', 'web', 'api'] as const;
type Step = (typeof STEPS)[number];
/** Địa chỉ của một bước; phần sau `#bots` trên URL. */
const stepHref = (gameId: string, step: Step) => `#bots/${gameId}/${step}`;
const botHref = (r: BotRow) => `#bots/bot/${r.scaleId}/${r.version}`;

/** Bỏ dấu và chữ hoa để gõ "co vua" vẫn ra "Cờ vua". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

interface Group<T> {
  id: string;
  name: string;
  items: T[];
}

/** Gom theo họ game của trang chủ; thang chỉ để đánh giá và game chưa xếp họ nằm cuối. */
function byFamily<T>(items: readonly T[], gameId: (x: T) => string, locale: Locale): Group<T>[] {
  const familyOf = (id: string) => FAMILIES.find((f) => (f.games as string[]).includes(id))?.id ?? (isWebGame(id) ? OTHER : EVAL);
  const names = [
    ...FAMILIES.map((f) => [f.id, f.name[locale]] as const),
    [OTHER, adminBots[locale].otherFamily] as const,
    [EVAL, account[locale].evalScales] as const,
  ];
  return names
    .map(([id, name]) => ({ id, name, items: items.filter((x) => familyOf(gameId(x)) === id) }))
    .filter((g) => g.items.length > 0);
}

/** Hình của các thang chỉ để đánh giá: bàn 3×3 với dấu của biến thể, như ở trang phả hệ. */
const EVAL_THUMB: Record<string, Thumb> = {
  'mnk-exact': { kind: 'grid', rows: 7, cols: 7, line: 5, mark: 'exact' },
  'mnk-misere': { kind: 'grid', rows: 3, cols: 3, line: 3, mark: 'misere' },
  'mnk-no-diagonal': { kind: 'grid', rows: 3, cols: 3, line: 3, mark: 'nodiag' },
  'mnk-center-first': { kind: 'grid', rows: 3, cols: 3, line: 3, mark: 'center' },
};

function ScaleBadge({ gameId, name, size }: { gameId: string; name: string; size?: number }) {
  if (isWebGame(gameId)) return <GameBadge gameId={gameId} size={size} />;
  const thumb = EVAL_THUMB[gameId];
  return thumb ? <span className="game-badge bot-thumb" aria-hidden="true"><LineageThumb thumb={thumb} /></span> : <span>{name}</span>;
}

/** Cột chọn game bằng hình. */
function GameRail({ label, items }: { label: string; items: { id: string; gameId: string; name: string; href: string; current: boolean; dot?: boolean }[] }) {
  return (
    <nav className="card bot-rail" aria-label={label}>
      {items.map((x) => (
        <a key={x.id} className="game-tile" href={x.href} aria-label={x.name} title={x.name} aria-current={x.current ? 'true' : undefined}>
          <ScaleBadge gameId={x.gameId} name={x.name} />
          {x.dot && <span className="bot-rail-dot" aria-hidden="true" />}
        </a>
      ))}
    </nav>
  );
}

interface Filter {
  q: string;
  family: string;
}

/** Lọc theo họ rồi theo chữ gõ: khớp tên game, tên thang điểm hoặc tên họ. */
function filterGroups<T>(groups: Group<T>[], f: Filter, names: (x: T) => string[]): Group<T>[] {
  const q = fold(f.q.trim());
  return groups
    .filter((g) => !f.family || g.id === f.family)
    .map((g) => ({ ...g, items: g.items.filter((x) => [g.name, ...names(x)].some((n) => fold(n).includes(q))) }))
    .filter((g) => g.items.length > 0);
}

/** Ô tìm và ô chọn họ dùng chung cho ba mục con. */
function GameSearch<T>({ locale, groups, filter, onChange, found, children }: {
  locale: Locale;
  groups: Group<T>[];
  filter: Filter;
  onChange: (f: Filter) => void;
  found: number;
  children?: React.ReactNode;
}) {
  const b = adminBots[locale];
  const ids = { q: useId(), family: useId() };
  return (
    <>
      <div className="admin-filters admin-search" role="search">
        <div className="field">
          <label htmlFor={ids.q}>{b.search}</label>
          <input id={ids.q} type="search" name="game" autoComplete="off" value={filter.q} onChange={(e) => onChange({ ...filter, q: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={ids.family}>{b.family}</label>
          <select id={ids.family} value={filter.family} onChange={(e) => onChange({ ...filter, family: e.target.value })}>
            <option value="">{b.allFamilies}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </div>
        {children}
      </div>
      <p className="sr-only" role="status">{fmt(b.count, { n: found })}</p>
      {found === 0 && <p>{b.noGame}</p>}
    </>
  );
}

/** Mức đang bật và đang dùng phiên bản này, cộng tag Released của API. */
function rowTags(r: BotRow, config?: GameBotConfig): BotTag[] {
  const levels: BotTag[] = config ? PLAYER.filter((l) => config.levels[l].enabled && config.levels[l].version === r.version) : [];
  return r.tags.includes('released') ? [...levels, 'released'] : levels;
}

/** Phiên bản của các mức đang bật trên web. */
const webVersions = (config?: GameBotConfig) => new Set(config ? PLAYER.filter((l) => config.levels[l].enabled).map((l) => config.levels[l].version) : []);

/** Thuật toán, kèm ngân sách tìm kiếm mỗi nước trong ngoặc nếu có. */
function algorithmText(locale: Locale, r: BotRow): string {
  const t = account[locale];
  const budget = r.iterations ? ` (${fmt(countsPositions(r.algorithm) ? t.nPositions : t.nIterations, { n: r.iterations })})` : '';
  return `${t.algorithms[r.algorithm]}${budget}`;
}

/** Thời gian mỗi nước: ước lượng trên trình duyệt người chơi, không có thì số đo lúc đấu; chưa có gì → rỗng. */
function speedText(locale: Locale, r: BotRow): string {
  if (r.msPerMove) return `≈ ${formatMs(r.msPerMove, locale)}`;
  return r.measured ? formatMs(r.measured.median, locale) : '';
}

/** Một dòng trong ô chọn bot: đủ để so các phiên bản với nhau. */
function botOption(locale: Locale, r: BotRow): string {
  const skill = r.openskill ? `OpenSkill ${r.openskill.ordinal.toFixed(1)}` : adminBots[locale].noSkill;
  return [r.version, algorithmText(locale, r), skill, speedText(locale, r)].filter(Boolean).join(' · ');
}

/** Một thang điểm: mỗi bot một dòng, pill cho biết mức đang dùng phiên bản đó. */
function BotBoard({ locale, table, config }: { locale: Locale; table: ScaleTable; config?: GameBotConfig }) {
  const t = account[locale];
  const label = fmt(adminBots[locale].resultsOf, { name: table.name });
  return (
    <>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
        <table className="data-table admin-table">
          <thead>
            <tr>
              <th scope="col">{t.colBot}</th>
              <th scope="col">OpenSkill</th>
              <th scope="col">{t.colAlgorithm}</th>
              <th scope="col">{t.colStatus}</th>
              <th scope="col">{t.colRecord}</th>
              <th scope="col">{t.colRatedGames}</th>
              <th scope="col">{t.colMoveTime}</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">
                  <span className="admin-bot">
                    <a className="bot-link" href={botHref(r)}><BotMark bot={r} /></a>
                    {rowTags(r, config).map((tag) => (
                      <span key={tag} className={tag === 'released' ? 'badge badge-solid' : 'badge'}>{PILL_LABEL[tag]}</span>
                    ))}
                    {table.strongest === r.key && <span className="badge tone-accent">{t.topSkill}</span>}
                  </span>
                </th>
                <td className="bot-nowrap">
                  {r.openskill ? (
                    <>
                      {r.openskill.ordinal.toFixed(1)}{' '}
                      <span className="bot-num bot-spread">{`(${r.openskill.mu.toFixed(1)} ± ${r.openskill.sigma.toFixed(1)})`}</span>
                    </>
                  ) : '—'}
                </td>
                <td className="bot-algo">{algorithmText(locale, r)}</td>
                <td className="bot-nowrap">{r.openskill ? t.statuses[r.openskill.status] : '—'}</td>
                <td className="bot-nowrap">{r.openskill ? `${r.openskill.wins} / ${r.openskill.draws} / ${r.openskill.losses}` : '—'}</td>
                <td>{r.games}</td>
                <td className="bot-nowrap bot-time">
                  {r.measured ? (
                    <>
                      {formatMs(r.measured.median, locale)}{' '}
                      <span className="bot-num bot-spread">{`/ ${formatMs(r.measured.p90, locale)}`}</span>
                    </>
                  ) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Giải thích cột và thuật toán, gập lại để bảng không bị đẩy xuống. */
function HowTo({ locale }: { locale: Locale }) {
  const t = account[locale];
  return (
    <details className="admin-howto">
      <summary>{adminBots[locale].howTo}</summary>
      <p className="muted">{t.boardIntro}</p>
      <dl className="admin-facts">
        {(['random', 'mcts', 'guided', 'theory', 'greedy', 'alphabeta', 'retro', 'expectiminimax'] as const).map((a) => (
          <Fragment key={a}>
            <dt>{`${ALGORITHM_MAJOR[a]}.x · ${t.algorithms[a]}`}</dt>
            <dd>{t.algorithmNotes[a]}</dd>
          </Fragment>
        ))}
      </dl>
    </details>
  );
}

function pct(n: number, d: number): string {
  return d === 0 ? '—' : `${Math.round((n / d) * 100)}%`;
}

/** Mục Bot: cấu hình web (danh sách → một game), phiên bản API, bảng xếp hạng và chi tiết một bot. */
export default function AdminBots({ locale, path }: { locale: Locale; path: string[] }) {
  const t = account[locale];
  const b = adminBots[locale];
  const h = adminHistory[locale];
  const c = adminCharts[locale];
  const [data, setData] = useState<BotsResponse | null>(null);
  const [draft, setDraft] = useState<BotConfig | null>(null);
  const [apiDraft, setApiDraft] = useState<ApiBotConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>({ q: '', family: '' });
  const [lots, setLots] = useState<LotBoard | null>(null);
  const [lotsError, setLotsError] = useState(false);
  const [scalePick, setScalePick] = useState<Record<string, string>>({});
  const uploaded = data?.ratings ?? null;
  const rows = useMemo(() => botRows(REGISTRY, uploaded?.data), [uploaded]);
  const errorText = (e: unknown) => (e instanceof AdminApiError ? e.message : t.adminGenericError);
  const titleOf = (id: string) => gameName(id, locale);
  const level = (l: string) => t.levels[l] ?? l;

  useEffect(() => {
    adminFetch<BotsResponse>('/api/admin/bots', { locale })
      .then((d) => {
        setData(d);
        setDraft(structuredClone(d.config));
        if (d.api) setApiDraft(structuredClone(d.api.config));
      })
      .catch((e: unknown) => setError(errorText(e)));
    adminFetch<LotBoard>('/api/admin/lots', { locale })
      .then(setLots)
      .catch(() => setLotsError(true));
  }, []);

  const botOf = (gameId: string, version: string) => rows.find((r) => r.gameId === gameId && r.version === version);
  const isDirty = (id: string) => JSON.stringify(draft?.games[id]) !== JSON.stringify(data?.config.games[id]);
  const dirty = Object.keys(draft?.games ?? {}).filter(isDirty);
  const apiDirty = Object.keys(apiDraft?.games ?? {}).filter((id) => apiDraft!.games[id]!.realtime !== data?.api?.config.games[id]?.realtime);

  // Tải lại hay đóng trang làm mất bản nháp: để trình duyệt hỏi lại.
  useEffect(() => {
    if (dirty.length === 0 && apiDirty.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty.length > 0 || apiDirty.length > 0]);

  const [first, second, third] = path;
  const detail = first === 'bot' && rows.some((r) => r.scaleId === second && r.version === third) ? { scaleId: second!, version: third! } : null;
  const known = (id: string | undefined) => !!id && (!!draft?.games[id] || rows.some((r) => r.gameId === id));
  // Địa chỉ cũ (`web/<game>`, `ratings/<thang>`) vẫn mở đúng game.
  const oldScale = first === 'ratings' ? rows.find((r) => r.scaleId === second)?.gameId : undefined;
  const gameId = detail ? null : first === 'web' && known(second) ? second! : (oldScale ?? (known(first) ? first! : null));
  const step: Step = first === 'web' ? 'web' : STEPS.find((x) => x === second) ?? 'stats';

  // Chuyển giữa danh sách và một game thì đưa tiêu điểm theo: vào tiêu đề game, về lại đúng game vừa mở.
  const heading = useRef<HTMLHeadingElement>(null);
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const last = useRef<{ detail: boolean; gameId: string | null; step: Step } | null>(null);
  const cameFrom = useRef(false);
  useEffect(() => {
    if (!draft) return;
    const prev = last.current;
    last.current = { detail: detail !== null, gameId, step };
    if (!prev || (prev.detail === (detail !== null) && prev.gameId === gameId && prev.step === step)) return;
    cameFrom.current = detail !== null;
    setNotice(null);
    if (gameId) heading.current?.focus();
    else if (!detail && prev.gameId) links.current.get(prev.gameId)?.focus();
  }, [detail !== null, gameId, step, draft !== null]);

  function update(id: string, fn: (g: GameBotConfig) => void) {
    setDraft((d) => {
      if (!d) return d;
      const next = structuredClone(d);
      fn(next.games[id]!);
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
      const r = await adminFetch<{ config: BotConfig; updatedAt: number }>('/api/admin/bots', { method: 'PUT', body: draft, locale });
      setData((d) => (d ? { ...d, config: r.config, updatedAt: r.updatedAt } : d));
      setNotice(t.botsSaved);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveApi(e: { preventDefault(): void }) {
    e.preventDefault();
    if (!apiDraft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await adminFetch<{ config: ApiBotConfig; updatedAt: number }>('/api/admin/bots/api', { method: 'PUT', body: apiDraft, locale });
      setData((d) => (d?.api ? { ...d, api: { ...d.api, config: r.config, updatedAt: r.updatedAt } } : d));
      setNotice(t.botsSaved);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (error && !data) return <p className="error" role="alert">{error}</p>;
  if (!data || !draft) return <p role="status">{t.loading}</p>;

  if (detail) {
    return (
      <AdminBotDetail
        locale={locale}
        versions={rows.filter((r) => r.scaleId === detail.scaleId)}
        version={detail.version}
        // Đổi phiên bản không thêm mục lịch sử, để Back rời hẳn trang chi tiết.
        onSelect={(v) => window.location.replace(`#bots/bot/${detail.scaleId}/${v}`)}
        onBack={() => {
          if (cameFrom.current) window.history.back();
          else window.location.hash = `bots/${rows.find((r) => r.scaleId === detail.scaleId)!.gameId}/stats`;
        }}
      />
    );
  }

  const tables = scaleTables(rows, 'skill', uploaded?.data).map((x) => ({ ...x, name: scaleName(x.id, locale) }));
  const uploadedLine = <p className="muted">{uploaded ? fmt(t.ratingsUploaded, { time: formatTime(uploaded.uploadedAt, locale) }) : t.ratingsNone}</p>;

  /** Lưu gửi cả bản nháp của mọi game, nên nút nằm kèm lời báo game nào khác đang đổi. */
  const actions = (one: string | null) => {
    const others = dirty.filter((id) => id !== one);
    return (
      <>
        {one && others.length > 0 && <p className="muted">{fmt(b.alsoSaves, { games: others.map(titleOf).join(', ') })}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <p role="status" className="admin-notice">{notice}</p>
        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={busy}>{t.saveConfig}</button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => {
              if (one) update(one, (g) => Object.assign(g, structuredClone(data.defaults.games[one]!)));
              else setDraft(structuredClone(data.defaults));
              setNotice(t.filledDefaults);
            }}
          >
            {one ? b.fillOne : b.fillAll}
          </button>
        </div>
      </>
    );
  };

  /** Game trong danh sách: game chơi trên web theo cấu hình, rồi tới thang chỉ để đánh giá. */
  const gameIds = () => [...new Set([...Object.keys(draft!.games), ...tables.map((x) => x.gameId)])];
  const scalesOf = (id: string) => tables.filter((x) => x.gameId === id);
  const progressOf = (id: string) => {
    const all = scalesOf(id).filter((x) => PLANNED.has(x.id)).map((x) => scaleJob(x.id, lots, uploaded?.data));
    const total = all.reduce((n, j) => n + j.total, 0);
    return total === 0 ? null : { done: all.reduce((n, j) => n + j.done, 0), total };
  };

  function gameList() {
    const groups = byFamily(gameIds(), (id) => id, locale);
    const shown = filterGroups(groups, filter, (id) => [titleOf(id), ...scalesOf(id).map((x) => x.name)]);
    return (
      <>
        <h2 className="section-title">{b.pickGame}</h2>
        <p className="muted">{b.listIntro}</p>
        {uploadedLine}
        <GameSearch locale={locale} groups={groups} filter={filter} onChange={setFilter} found={shown.reduce((n, g) => n + g.items.length, 0)} />
        {shown.map((group) => (
          <section key={group.id} aria-labelledby={`family-${group.id}`}>
            <h3 id={`family-${group.id}`} className="admin-family">{group.name}</h3>
            <ul className="admin-cards bot-cards">
              {group.items.map((id) => {
                const c = draft!.games[id];
                const list = c && PLAYER.map((l) => fmt(c.levels[l].enabled ? b.levelOn : b.levelOff, { level: level(l), version: c.levels[l].version }));
                const progress = progressOf(id);
                return (
                  <li key={id}>
                    <a
                      className="card bot-card"
                      href={stepHref(id, 'stats')}
                      ref={(el) => {
                        if (el) links.current.set(id, el);
                      }}
                    >
                      <ScaleBadge gameId={id} name="" size={56} />
                      <span className="bot-card-body">
                        <span className="admin-card-name">
                          {titleOf(id)}
                          {c && isDirty(id) && <span className="badge tone-accent">{b.unsavedBadge}</span>}
                        </span>
                        {c && (
                          <span className="bot-card-levels" aria-hidden="true">
                            {PLAYER.map((l) => {
                              const bot = botOf(id, c.levels[l].version);
                              return (
                                <span key={l} className={c.levels[l].enabled ? '' : 'bot-off'} title={`${level(l)}${c.defaultLevel === l ? ` (${b.isDefault})` : ''}`}>
                                  {bot ? <BotMark bot={bot} size={24} compact label={null} /> : c.levels[l].version}
                                  {c.defaultLevel === l && <Icon name="star" size={14} filled />}
                                </span>
                              );
                            })}
                          </span>
                        )}
                        {progress && <span className="bot-num">{fmt(botJobs[locale].progress, { done: progress.done, total: progress.total })}</span>}
                        {c && <span className="sr-only">{fmt(b.summary, { level: level(c.defaultLevel), list: list!.join(', ') })}</span>}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {dirty.length > 0 && (
          <>
            <p className="admin-note">{h.unsaved}</p>
            <form onSubmit={save}>{actions(null)}</form>
          </>
        )}
      </>
    );
  }

  const scalePicker = (id: string, scales: ScaleTable[], current: string) => (
    <div className="admin-segments bot-scales" role="group" aria-label={b.scale}>
      {scales.map((x) => (
        <button key={x.id} type="button" className="btn btn-sm" aria-pressed={x.id === current} onClick={() => setScalePick({ ...scalePick, [id]: x.id })}>
          {x.name}
        </button>
      ))}
    </div>
  );

  /** Bước 1: biểu đồ và bảng của một thang, rồi tiến độ đấu của mọi thang của game. */
  function statsStep(id: string) {
    const scales = scalesOf(id);
    const table = scales.find((x) => x.id === scalePick[id]) ?? scales.find((x) => x.rows.some((r) => r.openskill)) ?? scales[0];
    if (!table) return <p>{b.noRatings}</p>;
    return (
      <>
        {uploadedLine}
        {scales.length > 1 && scalePicker(id, scales, table.id)}
        <BotDashboard locale={locale} table={table} web={webVersions(data!.config.games[id])} />
        <section className="card card-pad bot-section" aria-labelledby="bot-results">
          <h3 id="bot-results" className="admin-title">{b.results}</h3>
          <BotBoard locale={locale} table={table} config={draft!.games[id]} />
          <HowTo locale={locale} />
        </section>
        {scales.some((x) => PLANNED.has(x.id)) && (
          <section className="card card-pad bot-section" aria-labelledby="bot-jobs">
            <h3 id="bot-jobs" className="admin-title">{botJobs[locale].heading}</h3>
            {lotsError && <p className="error" role="alert">{botJobs[locale].loadError}</p>}
            <BotJobs locale={locale} scales={scales} board={lots} ratings={uploaded?.data} />
          </section>
        )}
      </>
    );
  }

  /** Bước 2: mức nào bật, mỗi mức dùng phiên bản nào. */
  function webStep(id: string) {
    const g = draft!.games[id]!;
    const effective = data!.config.games[id];
    const own = rows.filter((r) => r.gameId === id);
    // OpenSkill và tốc độ khác nhau giữa các thang (bàn cờ) của một game, nên chọn thang để so.
    const scales = scalesOf(id);
    const table = scales.find((x) => x.id === scalePick[id]) ?? scales.find((x) => x.rows.some((r) => r.openskill)) ?? scales[0];
    const versions = [...(table?.rows ?? [])].sort(bySkill);
    return (
      <>
        <p className="muted">
          {fmt(t.botsIntro, { time: formatTime(data!.updatedAt, locale) })}
          {data!.updatedAt === null ? t.botsDefaults : ''}.
        </p>
        {effective && (
          <p className="muted">
            {fmt(h.inEffect, {
              list: PLAYER.map((l) => fmt(effective.levels[l].enabled ? h.levelOn : h.levelOff, { level: level(l), version: effective.levels[l].version })).join(', '),
              level: level(effective.defaultLevel),
            })}
          </p>
        )}
        <form className="card card-pad" onSubmit={save}>
          {isDirty(id) && <p className="admin-note" role="status">{h.unsaved}</p>}
          {scales.length > 1 && scalePicker(id, scales, table!.id)}
          <p className="muted">{b.pickerNote}</p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={fmt(t.botLevelsOf, { game: titleOf(id) })}>
            <table className="data-table admin-table admin-levels">
              <thead>
                <tr>
                  <th scope="col">{t.colLevel}</th>
                  <th scope="col">{t.colEnabled}</th>
                  <th scope="col">{t.colDefault}</th>
                  <th scope="col">{t.colVersion}</th>
                  <th scope="col">{t.colHumanGames}</th>
                  <th scope="col">{t.colOutcomes}</th>
                </tr>
              </thead>
              <tbody>
                {PLAYER.map((l, i) => {
                  const lv = g.levels[l];
                  // Kết quả đi theo phiên bản đang chọn, không theo mức.
                  const s = data!.stats[id]?.[lv.version];
                  const picked = versions.find((r) => r.version === lv.version);
                  const slow = own.some((r) => r.version === lv.version && (r.msPerMove ?? 0) > THINK_BUDGET_MS);
                  return (
                    <tr key={l}>
                      <th scope="row"><span className="bot-level"><LevelBars level={i + 1} />{level(l)}</span></th>
                      <td>
                        <input
                          type="checkbox"
                          checked={lv.enabled}
                          aria-label={fmt(t.enableLevel, { level: level(l), game: titleOf(id) })}
                          onChange={(e) => update(id, (x) => void (x.levels[l].enabled = e.target.checked))}
                        />
                      </td>
                      <td>
                        <input
                          type="radio"
                          name={`default-${id}`}
                          checked={g.defaultLevel === l}
                          disabled={!lv.enabled}
                          aria-label={fmt(t.defaultLevel, { game: titleOf(id), level: level(l) })}
                          onChange={() => update(id, (x) => void (x.defaultLevel = l))}
                        />
                      </td>
                      <td>
                        <span className="bot-pick">
                          {picked && <BotMark bot={picked} label={null} />}
                          <select
                            value={lv.version}
                            aria-label={fmt(t.versionLevel, { level: level(l), game: titleOf(id) })}
                            onChange={(e) => update(id, (x) => void (x.levels[l].version = e.target.value))}
                          >
                            {versions.map((r) => (
                              <option key={r.version} value={r.version}>
                                {botOption(locale, r)}
                              </option>
                            ))}
                          </select>
                        </span>
                        {slow && <span className="admin-note">{t.tooSlow}</span>}
                      </td>
                      <td>{s?.games ?? 0}</td>
                      <td>
                        {s && s.games > 0 ? (
                          <span className="bot-outcome">
                            <Donut
                              size={52}
                              segments={[
                                { color: 'win', value: s.humanWins, label: `${c.humanWin}: ${s.humanWins}` },
                                { color: 'draw', value: s.draws, label: `${c.draw}: ${s.draws}` },
                                { color: 'loss', value: s.botWins, label: `${c.botWin}: ${s.botWins}` },
                              ]}
                              label={`${level(l)}: ${c.humanWin} ${s.humanWins}, ${c.botWin} ${s.botWins}, ${c.draw} ${s.draws}`}
                            />
                            {`${pct(s.humanWins, s.games)} / ${pct(s.botWins, s.games)} / ${pct(s.draws, s.games)}`}
                          </span>
                        ) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {g.defaultLevel !== 'random' && !g.levels[g.defaultLevel].enabled && <p className="error" role="alert">{t.defaultDisabled}</p>}
          <Legend items={[{ color: 'win', label: c.humanWin }, { color: 'draw', label: c.draw }, { color: 'loss', label: c.botWin }]} />
          <p className="admin-note">{fmt(t.sampled, { n: data!.sampledGames, u: data!.unverifiedGames })}</p>
          {actions(id)}
        </form>
      </>
    );
  }

  /** Bước 3: bot API chạy ở mỗi tier, và so sánh các bản để chọn. */
  function apiStep(id: string) {
    const api = data!.api;
    const bots = api?.bots[id] ?? [];
    if (!api || !apiDraft || bots.length === 0) return <p>{b.apiNone}</p>;
    const scales = scalesOf(id);
    const table = scales.find((x) => x.id === scalePick[id]) ?? scales.find((x) => x.rows.some((r) => r.openskill)) ?? scales[0];
    const list = [...(table?.rows ?? [])].sort(bySkill).flatMap((r) => {
      const found = bots.find((x) => x.version === r.version);
      return found ? [{ row: r, api: found }] : [];
    });
    const cpu = (ms: number | null) => (ms === null ? '—' : formatMs(ms, locale));
    const choices = list.filter((x) => x.api.runs && x.api.bot !== 'random');
    const chosen = apiDraft.games[id]?.realtime ?? '';
    const picked = list.find((x) => x.row.version === chosen)?.row;
    const tiers = [['random', 0], ['realtime', 1], ['standard', 10], ['deep', 60]] as const;
    return (
      <>
        <p className="muted">{fmt(b.apiNote, { ms: api.maxCpuMs })}</p>
        <p className="muted">{b.apiWarmup}</p>
        <form className="card card-pad" onSubmit={saveApi}>
          {apiDirty.includes(id) && <p className="admin-note" role="status">{h.unsaved}</p>}
          <div className="table-scroll" tabIndex={0} role="region" aria-label={b.apiTiers}>
            <table className="data-table admin-table admin-compact">
              <thead>
                <tr>
                  <th scope="col">{b.colTier}</th>
                  <th scope="col">{b.colCommitted}</th>
                  <th scope="col">{b.colCredit}</th>
                  <th scope="col">{t.colBot}</th>
                </tr>
              </thead>
              <tbody>
                {tiers.map(([tier, credits]) => (
                  <tr key={tier}>
                    <th scope="row">{tier}</th>
                    <td>{b.committed[tier]}</td>
                    <td>{credits}</td>
                    <td>
                      {tier === 'random' ? b.anyMove : tier !== 'realtime' ? <span className="muted">{b.tierClosed}</span> : choices.length === 0 ? (
                        <span className="muted">{b.apiNoBot}</span>
                      ) : (
                        <span className="bot-pick">
                          {picked && <BotMark bot={picked} label={null} />}
                          <select
                            value={chosen}
                            aria-label={fmt(t.versionLevel, { level: tier, game: titleOf(id) })}
                            onChange={(e) => {
                              setApiDraft({ games: { ...apiDraft.games, [id]: { realtime: e.target.value || null } } });
                              setNotice(null);
                            }}
                          >
                            <option value="">{b.tierOff}</option>
                            {choices.map(({ row, api: x }) => (
                              <option key={row.version} value={row.version}>
                                {[row.version, algorithmText(locale, row), row.openskill ? `OpenSkill ${row.openskill.ordinal.toFixed(1)}` : b.noSkill, `CPU ${cpu(x.cpuMs)}`].join(' · ')}
                              </option>
                            ))}
                          </select>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <p role="status" className="admin-notice">{notice}</p>
          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={busy}>{t.saveConfig}</button>
          </div>
        </form>
        <section className="card card-pad bot-section" aria-labelledby="api-compare">
          <h3 id="api-compare" className="admin-title">{b.apiCompare}</h3>
          {scales.length > 1 && scalePicker(id, scales, table!.id)}
          <div className="table-scroll" tabIndex={0} role="region" aria-label={b.apiCompare}>
            <table className="data-table admin-table admin-compact">
              <thead>
                <tr>
                  <th scope="col">{t.colBot}</th>
                  <th scope="col">OpenSkill</th>
                  <th scope="col">{t.colAlgorithm}</th>
                  <th scope="col">{b.colCpu}</th>
                  <th scope="col">{b.colRuns}</th>
                </tr>
              </thead>
              <tbody>
                {list.map(({ row, api: x }) => (
                  <tr key={row.key}>
                    <th scope="row"><a className="bot-link" href={botHref(row)}><BotMark bot={row} /></a></th>
                    <td>{row.openskill ? row.openskill.ordinal.toFixed(1) : '—'}</td>
                    <td className="bot-algo">{algorithmText(locale, row)}</td>
                    <td className="bot-nowrap">{cpu(x.cpuMs)}</td>
                    <td className="bot-nowrap">{x.runs ? b.runs : b.tooHeavy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </>
    );
  }

  function gamePage(id: string) {
    const steps = draft!.games[id] ? STEPS : (['stats'] as const);
    const current = steps.find((x) => x === step) ?? 'stats';
    const next = steps[steps.indexOf(current as never) + 1];
    return (
      <div className="bot-layout">
        <GameRail
          label={b.pickGame}
          items={byFamily(gameIds(), (x) => x, locale)
            .flatMap((group) => group.items)
            .map((x) => ({ id: x, gameId: x, name: isDirty(x) ? `${titleOf(x)}, ${b.unsavedBadge}` : titleOf(x), href: stepHref(x, 'stats'), current: x === id, dot: isDirty(x) }))}
        />
        <div className="bot-main">
          <p>
            <a className="btn btn-sm" href="#bots">{b.allGames}</a>
          </p>
          <h2 className="section-title" ref={heading} tabIndex={-1}>{titleOf(id)}</h2>
          <nav aria-label={b.views}>
            <ol className="bot-steps">
              {steps.map((x, i) => (
                <li key={x}>
                  <a href={stepHref(id, x)} aria-current={x === current ? 'step' : undefined}>
                    <span className="bot-seat-no" aria-hidden="true">{i + 1}</span>
                    {b.steps[x]}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          {current === 'stats' ? statsStep(id) : current === 'web' ? webStep(id) : apiStep(id)}
          <p className="bot-next">
            {next
              ? <a className="btn btn-primary" href={stepHref(id, next)}>{fmt(b.next, { step: b.steps[next] })}</a>
              : <a className="btn" href="#bots">{b.done}</a>}
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <BotMarkKey locale={locale} />
      {gameId ? gamePage(gameId) : gameList()}
    </>
  );
}
