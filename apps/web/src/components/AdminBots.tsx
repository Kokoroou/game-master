import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatMs, THINK_BUDGET_MS } from '../engine/bots';
import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { adminBots } from '../i18n/adminBots';
import { adminCharts } from '../i18n/adminCharts';
import { adminHistory } from '../i18n/adminHistory';
import { AdminApiError, adminFetch, formatTime, type BotConfig, type BotsResponse, type GameBotConfig } from '../lib/admin';
import { botRows, isWebGame, REGISTRY, scaleTables, type BotRow, type BotSort, type BotTag, type ScaleTable } from '../lib/botRatings';
import { FAMILIES } from '../lib/families';
import type { Thumb } from '../lib/lineageDetails';
import BotDashboard, { balanceText } from './AdminBotCharts';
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

/** Địa chỉ của các mục con; phần sau `#bots` trên URL. */
const gameHref = (gameId: string) => `#bots/web/${gameId}`;
const scaleHref = (scaleId: string) => `#bots/ratings/${scaleId}`;
/** Mục con thay cho id thang điểm: bảng của mọi thang. */
const ALL = 'all';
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
          {x.id === ALL ? <Icon name="list" size={28} /> : <ScaleBadge gameId={x.gameId} name={x.name} />}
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

/** Một thang điểm: mỗi bot một dòng, pill cho biết mức đang dùng phiên bản đó. */
function BotBoard({ locale, table, config, balance }: { locale: Locale; table: ScaleTable; config?: GameBotConfig; balance?: boolean }) {
  const t = account[locale];
  const label = fmt(t.boardLabel, { name: table.name });
  return (
    <>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={label}>
        <table className="data-table admin-table">
          <thead>
            <tr>
              <th scope="col">{t.colBot}</th>
              <th scope="col">OpenSkill</th>
              <th scope="col">{t.colAlgorithm}</th>
              <th scope="col">{t.colIterations}</th>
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
                <td className="bot-nowrap">{r.openskill ? `${r.openskill.ordinal.toFixed(1)} (${r.openskill.mu.toFixed(1)} ± ${r.openskill.sigma.toFixed(1)})` : '—'}</td>
                <td>{t.algorithms[r.algorithm]}</td>
                <td>{r.iterations || '—'}</td>
                <td>{r.openskill ? t.statuses[r.openskill.status] : '—'}</td>
                <td>{r.openskill ? `${r.openskill.wins} / ${r.openskill.draws} / ${r.openskill.losses}` : '—'}</td>
                <td>{r.games}</td>
                <td>{r.measured ? `${formatMs(r.measured.median, locale)} / ${formatMs(r.measured.p90, locale)}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {balance && table.balance && <p className="muted">{balanceText(locale, table)}</p>}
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
        {(['random', 'mcts', 'guided'] as const).map((a) => (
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
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>({ q: '', family: '' });
  const [board, setBoard] = useState<{ tag: BotTag | ''; sort: BotSort }>({ tag: '', sort: 'skill' });
  const [scalePick, setScalePick] = useState<Record<string, string>>({});
  const ids = { tag: useId(), sort: useId() };
  const uploaded = data?.ratings ?? null;
  const rows = useMemo(() => botRows(REGISTRY, uploaded?.data), [uploaded]);
  const errorText = (e: unknown) => (e instanceof AdminApiError ? e.message : t.adminGenericError);
  const gameName = (id: string) => t.games[id] ?? id;
  const level = (l: string) => t.levels[l] ?? l;

  useEffect(() => {
    adminFetch<BotsResponse>('/api/admin/bots', { locale })
      .then((d) => {
        setData(d);
        setDraft(structuredClone(d.config));
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, []);

  const botOf = (gameId: string, version: string) => rows.find((r) => r.gameId === gameId && r.version === version);
  const isDirty = (id: string) => JSON.stringify(draft?.games[id]) !== JSON.stringify(data?.config.games[id]);
  const dirty = Object.keys(draft?.games ?? {}).filter(isDirty);

  // Tải lại hay đóng trang làm mất bản nháp: để trình duyệt hỏi lại.
  useEffect(() => {
    if (dirty.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty.length > 0]);

  const [view = 'web', arg, version] = path;
  const gameId = view === 'web' && arg && draft?.games[arg] ? arg : null;
  const detail = view === 'bot' && rows.some((r) => r.scaleId === arg && r.version === version) ? { scaleId: arg!, version: version! } : null;
  const section = view === 'api' ? 'api' : view === 'ratings' || view === 'bot' ? 'ratings' : 'web';

  // Chuyển giữa danh sách và một game thì đưa tiêu điểm theo: vào tiêu đề game, về lại đúng game vừa mở.
  const heading = useRef<HTMLHeadingElement>(null);
  const links = useRef(new Map<string, HTMLAnchorElement>());
  const last = useRef<{ view: string; gameId: string | null } | null>(null);
  const cameFrom = useRef(false);
  useEffect(() => {
    if (!draft) return;
    const prev = last.current;
    last.current = { view, gameId };
    if (!prev || (prev.view === view && prev.gameId === gameId)) return;
    cameFrom.current = view === 'bot';
    setNotice(null);
    if (gameId) heading.current?.focus();
    else if (view === 'web' && prev.gameId) links.current.get(prev.gameId)?.focus();
  }, [view, gameId, draft !== null]);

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
          else window.location.hash = 'bots/ratings';
        }}
      />
    );
  }

  const tables = scaleTables(rows, board.sort, uploaded?.data);
  const uploadedLine = <p className="muted">{uploaded ? fmt(t.ratingsUploaded, { time: formatTime(uploaded.uploadedAt, locale) }) : t.ratingsNone}</p>;

  /** Lưu gửi cả bản nháp của mọi game, nên nút nằm kèm lời báo game nào khác đang đổi. */
  const actions = (one: string | null) => {
    const others = dirty.filter((id) => id !== one);
    return (
      <>
        {one && others.length > 0 && <p className="muted">{fmt(b.alsoSaves, { games: others.map(gameName).join(', ') })}</p>}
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

  function webList() {
    const groups = byFamily(Object.keys(draft!.games), (id) => id, locale);
    const shown = filterGroups(groups, filter, (id) => [gameName(id), ...tables.filter((x) => x.gameId === id).map((x) => x.name)]);
    return (
      <>
        <h2 className="section-title">{b.webHeading}</h2>
        <p className="muted">
          {fmt(t.botsIntro, { time: formatTime(data!.updatedAt, locale) })}
          {data!.updatedAt === null ? t.botsDefaults : ''}.
        </p>
        <GameSearch locale={locale} groups={groups} filter={filter} onChange={setFilter} found={shown.reduce((n, g) => n + g.items.length, 0)} />
        {shown.map((group) => (
          <section key={group.id} aria-labelledby={`family-${group.id}`}>
            <h3 id={`family-${group.id}`} className="admin-family">{group.name}</h3>
            <ul className="admin-cards bot-cards">
              {group.items.map((id) => {
                const c = draft!.games[id]!;
                const list = PLAYER.map((l) => fmt(c.levels[l].enabled ? b.levelOn : b.levelOff, { level: level(l), version: c.levels[l].version }));
                const thumb = <ScaleBadge gameId={id} name="" size={56} />;
                return (
                  <li key={id}>
                    <a
                      className="card bot-card"
                      href={gameHref(id)}
                      ref={(el) => {
                        if (el) links.current.set(id, el);
                      }}
                    >
                      {thumb}
                      <span className="bot-card-body">
                        <span className="admin-card-name">
                          {gameName(id)}
                          {isDirty(id) && <span className="badge tone-accent">{b.unsavedBadge}</span>}
                        </span>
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
                        <span className="sr-only">{fmt(b.summary, { level: level(c.defaultLevel), list: list.join(', ') })}</span>
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {dirty.length > 0 && <p className="admin-note">{h.unsaved}</p>}
        <form onSubmit={save}>{actions(null)}</form>
      </>
    );
  }

  function webGame(id: string) {
    const g = draft!.games[id]!;
    const effective = data!.config.games[id];
    const own = rows.filter((r) => r.gameId === id);
    const versions = own
      .filter((r) => r.scaleId === own[0]?.scaleId)
      .sort((x, y) => x.version.localeCompare(y.version, 'en', { numeric: true }));
    const scales = tables.filter((x) => x.gameId === id);
    const table = scales.find((x) => x.id === scalePick[id]) ?? scales[0];
    return (
      <div className="bot-layout">
        <GameRail
          label={b.pickGame}
          items={byFamily(Object.keys(draft!.games), (x) => x, locale)
            .flatMap((group) => group.items)
            .map((x) => ({ id: x, gameId: x, name: isDirty(x) ? `${gameName(x)}, ${b.unsavedBadge}` : gameName(x), href: gameHref(x), current: x === id, dot: isDirty(x) }))}
        />
        <div className="bot-main">
          <p>
            <a className="btn btn-sm" href="#bots">{b.allGames}</a>
          </p>
          <h2 className="section-title" ref={heading} tabIndex={-1}>{gameName(id)}</h2>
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
            <div className="table-scroll" tabIndex={0} role="region" aria-label={fmt(t.botLevelsOf, { game: gameName(id) })}>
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
                    const s = data!.stats[id]?.[l];
                    const lv = g.levels[l];
                    const picked = own.find((r) => r.version === lv.version);
                    const slow = own.some((r) => r.version === lv.version && (r.msPerMove ?? 0) > THINK_BUDGET_MS);
                    return (
                      <tr key={l}>
                        <th scope="row"><span className="bot-level"><LevelBars level={i + 1} />{level(l)}</span></th>
                        <td>
                          <input
                            type="checkbox"
                            checked={lv.enabled}
                            aria-label={fmt(t.enableLevel, { level: level(l), game: gameName(id) })}
                            onChange={(e) => update(id, (x) => void (x.levels[l].enabled = e.target.checked))}
                          />
                        </td>
                        <td>
                          <input
                            type="radio"
                            name={`default-${id}`}
                            checked={g.defaultLevel === l}
                            disabled={!lv.enabled}
                            aria-label={fmt(t.defaultLevel, { game: gameName(id), level: level(l) })}
                            onChange={() => update(id, (x) => void (x.defaultLevel = l))}
                          />
                        </td>
                        <td>
                          <span className="bot-pick">
                            {picked && <BotMark bot={picked} label={null} />}
                            <select
                              value={lv.version}
                              aria-label={fmt(t.versionLevel, { level: level(l), game: gameName(id) })}
                              onChange={(e) => update(id, (x) => void (x.levels[l].version = e.target.value))}
                            >
                              {versions.map((r) => (
                                <option key={r.version} value={r.version}>
                                  {`${r.version} · ${t.algorithms[r.algorithm]}${r.iterations ? ` · ${fmt(t.nIterations, { n: r.iterations })}` : ''}`}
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
          {table && (
            <section className="admin-reference" aria-labelledby="bot-reference">
              <h3 id="bot-reference" className="section-title">{b.reference}</h3>
              <p><a className="btn btn-sm" href={scaleHref(table.id)}><Icon name="chart" size={18} />{b.openRatings}</a></p>
              {uploadedLine}
              {scales.length > 1 && (
                <div className="admin-segments" role="group" aria-label={b.scale}>
                  {scales.map((x) => (
                    <button key={x.id} type="button" className="btn btn-sm" aria-pressed={x.id === table.id} onClick={() => setScalePick({ ...scalePick, [id]: x.id })}>
                      {x.name}
                    </button>
                  ))}
                </div>
              )}
              <BotBoard locale={locale} table={table} config={g} balance />
              <HowTo locale={locale} />
            </section>
          )}
        </div>
      </div>
    );
  }

  /** Một thang điểm: biểu đồ rồi tới bảng số. */
  function scaleView(table: ScaleTable) {
    const config = draft!.games[table.gameId];
    const scales = tables.filter((x) => x.gameId === table.gameId);
    return (
      <>
        <div className="bot-title">
          <h2 className="section-title">{table.name}</h2>
          {config && <a className="btn btn-sm" href={gameHref(table.gameId)} aria-label={fmt(b.webOf, { game: table.name })}><Icon name="sliders" size={18} />{b.web}</a>}
        </div>
        {uploadedLine}
        {scales.length > 1 && (
          <nav className="chip-btns bot-scales" aria-label={b.scale}>
            {scales.map((x) => <a key={x.id} className="chip-btn" href={scaleHref(x.id)} aria-current={x.id === table.id ? 'true' : undefined}>{x.name}</a>)}
          </nav>
        )}
        <BotDashboard locale={locale} table={table} />
        <BotBoard locale={locale} table={table} config={config} />
        <HowTo locale={locale} />
      </>
    );
  }

  function ratingsView() {
    const ordered = byFamily(tables, (x) => x.gameId, locale).flatMap((g) => g.items);
    const measured = ordered.find((x) => x.rows.some((r) => r.openskill));
    const table = arg === ALL ? null : (tables.find((x) => x.id === arg) ?? measured ?? ordered[0]!);
    // Game có nhiều thang điểm chỉ chiếm một ô, mở thang đầu tiên.
    const games = ordered.filter((x, i) => ordered.findIndex((y) => y.gameId === x.gameId) === i);
    return (
      <div className="bot-layout">
        <GameRail
          label={b.pickGame}
          items={[
            ...games.map((x) => ({ id: x.gameId, gameId: x.gameId, name: isWebGame(x.gameId) ? gameName(x.gameId) : x.name, href: scaleHref(x.id), current: table?.gameId === x.gameId })),
            { id: ALL, gameId: '', name: b.all, href: scaleHref(ALL), current: table === null },
          ]}
        />
        <div className="bot-main">{table ? scaleView(table) : allScales()}</div>
      </div>
    );
  }

  function allScales() {
    const groups = byFamily(tables, (x) => x.gameId, locale);
    const shown = filterGroups(groups, filter, (x) => [x.name, gameName(x.gameId)]);
    return (
      <>
        <h2 className="section-title">{t.botsHeading}</h2>
        {uploadedLine}
        <HowTo locale={locale} />
        <GameSearch locale={locale} groups={groups} filter={filter} onChange={setFilter} found={shown.reduce((n, g) => n + g.items.length, 0)}>
          <div className="field">
            <label htmlFor={ids.tag}>{t.tagLabel}</label>
            <select id={ids.tag} value={board.tag} onChange={(e) => setBoard({ ...board, tag: e.target.value as BotTag | '' })}>
              <option value="">{t.all}</option>
              {Object.entries(PILL_LABEL).map(([tag, label]) => (
                <option key={tag} value={tag}>{label}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={ids.sort}>{t.sortLabel}</label>
            <select id={ids.sort} value={board.sort} onChange={(e) => setBoard({ ...board, sort: e.target.value as BotSort })}>
              <option value="skill">{t.sortSkill}</option>
              <option value="name">{t.sortName}</option>
            </select>
          </div>
        </GameSearch>
        {shown.map((group) => (
          <section key={group.id} aria-labelledby={`family-${group.id}`}>
            <h3 id={`family-${group.id}`} className="admin-family">{group.name}</h3>
            {group.items.map((x) => {
              const config = draft!.games[x.gameId];
              const filtered = board.tag ? { ...x, rows: x.rows.filter((r) => rowTags(r, config).includes(board.tag as BotTag)) } : x;
              return (
                <Fragment key={x.id}>
                  <h4 className="admin-scale">
                    {x.name}
                    <a className="text-link" href={scaleHref(x.id)} aria-label={`${b.openRatings}: ${x.name}`}>{b.openRatings}</a>
                    {config && <a className="text-link" href={gameHref(x.gameId)} aria-label={fmt(b.webOf, { game: x.name })}>{b.web}</a>}
                  </h4>
                  <BotBoard locale={locale} table={filtered} config={config} balance />
                </Fragment>
              );
            })}
          </section>
        ))}
      </>
    );
  }

  function apiView() {
    const released = tables.flatMap((x) => x.rows.filter((r) => r.tags.includes('released')));
    const groups = byFamily(released, (r) => r.gameId, locale);
    const shown = filterGroups(groups, filter, (r) => [r.name, gameName(r.gameId)]);
    return (
      <>
        <h2 className="section-title">{b.apiHeading}</h2>
        <p className="muted">{b.apiNote}</p>
        {uploadedLine}
        <GameSearch locale={locale} groups={groups} filter={filter} onChange={setFilter} found={shown.reduce((n, g) => n + g.items.length, 0)} />
        {shown.length > 0 && (
          <div className="table-scroll" tabIndex={0} role="region" aria-label={b.apiTable}>
            <table className="data-table admin-table admin-compact">
              <thead>
                <tr>
                  <th scope="col">{t.colBot}</th>
                  <th scope="col">{t.colAlgorithm}</th>
                  <th scope="col">OpenSkill</th>
                </tr>
              </thead>
              {shown.map((group) => (
                <tbody key={group.id}>
                  <tr>
                    <th scope="colgroup" colSpan={3} className="admin-group">{group.name}</th>
                  </tr>
                  {group.items.map((r) => (
                    <tr key={r.key}>
                      <th scope="row"><a className="bot-link" href={botHref(r)}><ScaleBadge gameId={r.gameId} name="" size={36} /><span>{r.gameName}</span><BotMark bot={r} /></a></th>
                      <td>{t.algorithms[r.algorithm]}</td>
                      <td>{r.openskill ? r.openskill.ordinal.toFixed(1) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <nav className="subnav subnav-minor" aria-label={b.views}>
        {([['web', '#bots', b.web], ['ratings', '#bots/ratings', b.ratings], ['api', '#bots/api', b.api]] as const).map(([id, href, label]) => (
          <a key={id} href={href} aria-current={section === id ? 'page' : undefined}>{label}</a>
        ))}
      </nav>
      <BotMarkKey locale={locale} />
      {section === 'api' ? apiView() : section === 'ratings' ? ratingsView() : gameId ? webGame(gameId) : webList()}
    </>
  );
}
