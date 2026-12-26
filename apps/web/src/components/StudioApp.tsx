import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { fmt, INTL_TAG, localePath, type Locale } from '../i18n';
import { isGameId } from '../engine/specs';
import { account } from '../i18n/account';
import { gameName } from '../i18n/gameNames';
import { studio } from '../i18n/studio';
import { loginHref } from '../lib/auth';
import * as api from '../lib/studio';
import DraftPlay from './DraftPlay';
import StudioReport from './StudioReport';
import Icon, { type IconName } from './ui/Icon';
import IconButton from './ui/IconButton';
import StatusIcon, { type Tone } from './ui/StatusIcon';

type View = 'loading' | 'anonymous' | 'ready' | { error: string };
type Shown = api.Job & { report: api.Report | null };
/** Hai việc của Studio; `#balance` trên địa chỉ mở thẳng phần cân bằng. */
const TABS = ['rules', 'balance'] as const;
type Tab = (typeof TABS)[number];

type Mark = { icon: IconName; tone: Tone };
const DRAFT_MARK: Record<api.DraftSummary['status'], Mark> = {
  converting: { icon: 'clock', tone: 'neutral' },
  valid: { icon: 'check', tone: 'ok' },
  invalid: { icon: 'warning', tone: 'warn' },
  failed: { icon: 'error', tone: 'danger' },
};
const JOB_MARK: Record<api.JobStatus, Mark> = {
  queued: { icon: 'clock', tone: 'neutral' },
  running: { icon: 'refresh', tone: 'accent' },
  done: { icon: 'check', tone: 'ok' },
  failed: { icon: 'error', tone: 'danger' },
  cancelled: { icon: 'close', tone: 'neutral' },
};

/** Thanh tiêu đề của Studio (cùng khung với `PageBar.astro`); tab nằm ở hàng dưới. */
function Bar({ title, children, tabs }: { title: string; children?: ReactNode; tabs?: ReactNode }) {
  return (
    <div className="page-bar">
      <div className="wrap">
        <div className="page-bar-row">
          <h1>{title}</h1>
          {children}
        </div>
        {tabs}
      </div>
    </div>
  );
}

/** Trang /studio: tải luật, bản nháp Rule Spec và việc đánh giá cân bằng. */
export default function StudioApp({ locale = 'vi' }: { locale?: Locale }) {
  const t = studio[locale];
  const a = account[locale];
  const [view, setView] = useState<View>('loading');
  const [data, setData] = useState<api.Studio | null>(null);
  const [title, setTitle] = useState('');
  const [rules, setRules] = useState('');
  const [mode, setMode] = useState<'variant' | 'new'>('variant');
  const [base, setBase] = useState('mnk');
  const [draft, setDraft] = useState<api.Draft | null>(null);
  const [spec, setSpec] = useState('');
  const [shown, setShown] = useState<Shown | null>(null);
  const [busy, setBusy] = useState<'convert' | 'other' | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [tab, setTab] = useState<Tab>('rules');
  const draftHead = useRef<HTMLHeadingElement>(null);
  const id = useId();

  async function reload() {
    const r = await api.loadStudio();
    if (r.ok) {
      setData(r.data);
      setView('ready');
    } else if (r.status === 401) setView('anonymous');
    else setView({ error: api.studioErrorText(r, locale) });
  }
  useEffect(() => void reload(), []);
  useEffect(() => {
    if (location.hash === '#balance') setTab('balance');
  }, []);
  useEffect(() => draftHead.current?.focus(), [draft?.id]);

  if (view !== 'ready' || !data) {
    return (
      <>
        <Bar title={t.heading} />
        <div className="wrap studio-page">
          {view === 'loading' ? (
            <p className="muted" role="status">{a.loading}</p>
          ) : view === 'anonymous' ? (
            <div className="card auth-card studio-gate">
              <p>{t.intro}</p>
              <p>{t.signInNeeded}</p>
              <a className="btn btn-primary" href={loginHref(localePath(locale, '/studio'), locale)}>{a.signIn}</a>
            </div>
          ) : (
            <div className="card auth-card studio-gate">
              <p className="error" role="alert">{typeof view === 'object' ? view.error : ''}</p>
              <button type="button" className="btn" onClick={() => { setView('loading'); void reload(); }}>{t.refresh}</button>
            </div>
          )}
        </div>
      </>
    );
  }

  const { credits, limits } = data;
  const left = Math.max(0, credits.limit - credits.used);
  const time = (ms: number) => new Date(ms).toLocaleString(INTL_TAG[locale], { dateStyle: 'short', timeStyle: 'short' });

  /** Chạy một thao tác: khoá nút, báo lỗi, rồi lấy lại danh sách (credit, trạng thái). */
  async function act<T>(run: () => Promise<api.Result<T>>, done: (value: T) => void, kind: 'convert' | 'other' = 'other') {
    if (busy) return;
    setBusy(kind);
    setMsg(null);
    setConfirming(false);
    const r = await run();
    if (r.ok) done(r.data);
    else if (r.status === 401) setView('anonymous');
    else setMsg({ ok: false, text: api.studioErrorText(r, locale) });
    await reload();
    setBusy(null);
  }
  const show = (d: api.Draft) => {
    setDraft(d);
    setSpec(d.spec ?? '');
  };

  async function onFile(file: File | undefined) {
    if (!file) return;
    const text = file.size <= api.MAX_FILE_BYTES ? await file.text() : null;
    if (text === null || text.length > limits.rulesChars) return setMsg({ ok: false, text: fmt(t.fileTooBig, { max: limits.rulesChars }) });
    setMsg(null);
    setRules(text);
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 80));
  }

  function download() {
    const url = URL.createObjectURL(new Blob([spec], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = api.specFileName(draft!.title);
    link.click();
    URL.revokeObjectURL(url);
  }

  function openTab(next: Tab) {
    setTab(next);
    history.replaceState(history.state, '', next === 'rules' ? location.pathname + location.search : `#${next}`);
  }
  function onTabKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + 1) % TABS.length]!;
    openTab(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  }
  const panel = (name: Tab) => ({ id: `${id}-panel-${name}`, role: 'tabpanel', 'aria-labelledby': `${id}-tab-${name}`, hidden: tab !== name });

  const dirty = draft !== null && spec !== (draft.spec ?? '');
  const check = draft?.check;
  const reset = fmt(t.creditsReset, { time: time(credits.resetsAt) });

  const tabs = (
    <div className="subnav" role="tablist" aria-label={t.sections}>
      {TABS.map((name) => (
        <button
          key={name}
          type="button"
          role="tab"
          id={`${id}-tab-${name}`}
          aria-selected={tab === name}
          aria-controls={`${id}-panel-${name}`}
          tabIndex={tab === name ? 0 : -1}
          onClick={() => openTab(name)}
          onKeyDown={onTabKey}
        >
          <Icon name={name === 'rules' ? 'edit' : 'chart'} size={18} />
          {t.tabs[name]}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <Bar title={t.heading} tabs={tabs}>
        <span className="badge tone-accent studio-credits" role="status" title={reset}>{fmt(t.credits, { left, limit: credits.limit })}</span>
      </Bar>
      <div className="wrap studio-page">
        {msg && <p className={msg.ok ? 'hint' : 'error'} role="alert">{msg.text}</p>}

        <div {...panel('rules')}>
          <div className="studio-grid">
            <section className="card card-pad studio-drafts" aria-labelledby={`${id}-drafts`}>
              <h2 id={`${id}-drafts`}>{t.drafts}</h2>
              {data.drafts.length === 0 && <p className="muted">{t.noDrafts}</p>}
              <ul className="studio-list">
                {data.drafts.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      className="studio-item"
                      aria-label={`${t.open}: ${d.title}`}
                      aria-current={draft?.id === d.id ? 'true' : undefined}
                      title={`${t.open}: ${d.title}`}
                      disabled={busy !== null}
                      onClick={() => void act(() => api.getDraft(d.id), (r) => show(r.draft))}
                    >
                      <span>{d.title}</span>
                      <small className="muted">{time(d.updatedAt)}</small>
                    </button>
                    <StatusIcon {...DRAFT_MARK[d.status]} label={t.draftStatus[d.status]} />
                  </li>
                ))}
              </ul>
            </section>

            <section className="card card-pad" aria-labelledby={`${id}-new`}>
              <h2 id={`${id}-new`}>{t.newDraft}</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(
                    () => api.createDraft({ title: title.trim(), rules: rules.trim(), mode, base: mode === 'variant' ? base : null }),
                    (r) => show(r.draft),
                    'convert',
                  );
                }}
              >
                <div className="field">
                  <label htmlFor={`${id}-title`}>{t.nameLabel}</label>
                  <input id={`${id}-title`} value={title} maxLength={80} required onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor={`${id}-rules`}>{t.rulesLabel}</label>
                  <textarea id={`${id}-rules`} rows={10} value={rules} required minLength={10} maxLength={limits.rulesChars} onChange={(e) => setRules(e.target.value)} />
                  <span className="hint">{fmt(t.counter, { n: rules.length, max: limits.rulesChars })}</span>
                </div>
                <label className="btn studio-file">
                  <Icon name="openFile" size={18} />
                  <span>{t.fileLabel}</span>
                  <input className="sr-only" type="file" accept=".txt,.md,text/plain,text/markdown" onChange={(e) => void onFile(e.target.files?.[0])} />
                </label>
                <div className="studio-pickers">
                  <div className="field">
                    <label htmlFor={`${id}-mode`}>{t.modeLabel}</label>
                    <select id={`${id}-mode`} value={mode} onChange={(e) => setMode(e.target.value as 'variant' | 'new')}>
                      <option value="variant">{t.modeVariant}</option>
                      <option value="new">{t.modeNew}</option>
                    </select>
                  </div>
                  {mode === 'variant' && (
                    <div className="field">
                      <label htmlFor={`${id}-base`}>{t.baseLabel}</label>
                      <select id={`${id}-base`} value={base} onChange={(e) => setBase(e.target.value)}>
                        {data.bases.map((b) => <option key={b.id} value={b.id}>{isGameId(b.id) ? gameName(b.id, locale) : b.name}</option>)}
                      </select>
                    </div>
                  )}
                </div>
                <p className="hint">{t.notice}</p>
                <p className="hint">{t.aiWarning}</p>
                {!data.aiAvailable && <p className="error">{t.aiOff}</p>}
                <div className="studio-actions">
                  <button type="submit" className="btn btn-primary" disabled={busy !== null || !data.aiAvailable || left < credits.convertCost}>
                    {fmt(t.convert, { cost: credits.convertCost })}
                  </button>
                </div>
                <p className="hint">{reset}</p>
                {busy === 'convert' && <p className="hint" role="status">{t.converting}</p>}
              </form>
            </section>

            {draft ? (
              <section className="card card-pad studio-draft" aria-labelledby={`${id}-draft`}>
                <h2 id={`${id}-draft`} ref={draftHead} tabIndex={-1}>{draft.title}</h2>
                <p className={`badge ${check?.ok ? 'tone-ok' : 'tone-warn'}`}>
                  <Icon name={check?.ok ? 'check' : 'warning'} size={16} />
                  {check?.ok ? t.valid : t.invalid}
                </p>
                {check?.ok && check.info && (
                  <p className="hint">{fmt(t.info, { cells: check.info.cells, players: check.info.players.min, games: check.info.playouts.games, finished: check.info.playouts.finished })}</p>
                )}
                {([[t.errorsHead, check?.errors.map((x) => x.message)], [t.warningsHead, check?.warnings.map((x) => x.message)], [t.notesHead, check?.notes]] as const).map(
                  ([head, items]) =>
                    items && items.length > 0 ? (
                      <div key={head} className="studio-issues">
                        <h3>{head}</h3>
                        <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
                      </div>
                    ) : null,
                )}
                {draft.spec === null && <p>{t.noSpec}</p>}
                <div className="field">
                  <label htmlFor={`${id}-spec`}>{t.specLabel}</label>
                  <textarea id={`${id}-spec`} className="studio-code" rows={14} spellCheck={false} value={spec} onChange={(e) => setSpec(e.target.value)} />
                </div>
                {dirty && <p className="hint">{t.saveFirst}</p>}
                <div className="studio-actions">
                  <button type="button" className="btn" disabled={busy !== null || !dirty || spec.length < 2} onClick={() => void act(() => api.saveSpec(draft.id, spec), (r) => show(r.draft))}>{t.save}</button>
                  <IconButton icon="download" label={t.download} disabled={spec.length === 0} onClick={download} />
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busy !== null}
                    onClick={() => (confirming ? void act(() => api.deleteDraft(draft.id), () => setDraft(null)) : setConfirming(true))}
                  >
                    <Icon name="trash" size={18} />
                    {confirming ? t.confirmRemove : t.remove}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy !== null || dirty || draft.status !== 'valid' || left < credits.evaluateCost}
                    onClick={() =>
                      void act(
                        () => api.createJob(draft.id),
                        () => {
                          setMsg({ ok: true, text: `${t.queued} ${t.queueNote}` });
                          openTab('balance');
                        },
                      )
                    }
                  >
                    {fmt(t.evaluate, { cost: credits.evaluateCost })}
                  </button>
                </div>
              </section>
            ) : (
              <section className="card card-pad studio-draft" aria-labelledby={`${id}-nospec`}>
                <h2 id={`${id}-nospec`}>{t.specHeading}</h2>
                <p className="muted">{t.specEmpty}</p>
              </section>
            )}

            {draft && !dirty && draft.status === 'valid' && check?.ok && draft.spec !== null && (
              <div className="card card-pad studio-wide">
                <DraftPlay key={`${draft.id}:${draft.spec}`} spec={draft.spec} base={draft.mode === 'variant' ? draft.base : null} locale={locale} />
              </div>
            )}
          </div>
        </div>

        <div {...panel('balance')}>
          <div className="studio-balance">
            <section className="card card-pad" aria-labelledby={`${id}-jobs`}>
              <div className="studio-head">
                <h2 id={`${id}-jobs`}>{t.jobs}</h2>
                <IconButton icon="refresh" label={t.refresh} size="sm" disabled={busy !== null} onClick={() => void reload()} />
              </div>
              {data.jobs.length === 0 && <p className="muted">{t.noJobs}</p>}
              <ul className="studio-list">
                {data.jobs.map((j) => (
                  <li key={j.id}>
                    <StatusIcon {...JOB_MARK[j.status]} label={t.status[j.status]} />
                    <span className="studio-job">
                      <span>{j.title}</span>
                      <small className="muted">{time(j.createdAt)}</small>
                      {j.error && <small className="error">{(t.jobError as Record<string, string>)[j.error] ?? j.error}</small>}
                    </span>
                    <span className="btn-row btn-row-tight">
                      {j.status === 'done' && (
                        <IconButton icon="chart" size="sm" label={`${t.report}: ${j.title}`} aria-pressed={shown?.id === j.id} disabled={busy !== null} onClick={() => void act(() => api.getJob(j.id), (r) => setShown(r.job))} />
                      )}
                      {j.status !== 'running' && (
                        <IconButton
                          icon={j.status === 'queued' ? 'close' : 'trash'}
                          size="sm"
                          label={`${j.status === 'queued' ? t.cancel : t.remove}: ${j.title}`}
                          disabled={busy !== null}
                          onClick={() => void act(() => api.deleteJob(j.id), () => setShown((s) => (s?.id === j.id ? null : s)))}
                        />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="hint">{t.queueNote}</p>
            </section>
            <div className="studio-result">
              {shown?.report ? (
                <section aria-labelledby={`${id}-report`}>
                  <h2 id={`${id}-report`}>{fmt(t.reportHead, { title: shown.title })}</h2>
                  <StudioReport report={shown.report} locale={locale} />
                </section>
              ) : (
                <p className="card card-pad muted">{t.reportEmpty}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
