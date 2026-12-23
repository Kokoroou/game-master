import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { fmt, INTL_TAG, localePath, type Locale } from '../i18n';
import { account } from '../i18n/account';
import { studio } from '../i18n/studio';
import { loginHref } from '../lib/auth';
import * as api from '../lib/studio';
import DraftPlay from './DraftPlay';
import StudioReport from './StudioReport';

type View = 'loading' | 'anonymous' | 'ready' | { error: string };
type Shown = api.Job & { report: api.Report | null };
/** Hai việc của Studio; `#balance` trên địa chỉ mở thẳng phần cân bằng. */
const TABS = ['rules', 'balance'] as const;
type Tab = (typeof TABS)[number];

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

  if (view === 'loading') return <p className="muted" role="status">{a.loading}</p>;
  if (view === 'anonymous') {
    return (
      <div className="card auth-card">
        <p>{t.signInNeeded}</p>
        <a className="btn btn-primary" href={loginHref(localePath(locale, '/studio'), locale)}>{a.signIn}</a>
      </div>
    );
  }
  if (typeof view === 'object' || !data) {
    return (
      <div className="card auth-card">
        <p className="error" role="alert">{typeof view === 'object' ? view.error : ''}</p>
        <button type="button" className="btn" onClick={() => { setView('loading'); void reload(); }}>{t.refresh}</button>
      </div>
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

  return (
    <div>
      <p className="hint">{t.notice}</p>
      <p className="hint">{t.aiWarning}</p>
      <p role="status">{fmt(t.credits, { left, limit: credits.limit, time: time(credits.resetsAt) })}</p>
      {msg && <p className={msg.ok ? 'hint' : 'error'} role="alert">{msg.text}</p>}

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
            {t.tabs[name]}
          </button>
        ))}
      </div>

      <div {...panel('rules')}>
        <h2>{t.newDraft}</h2>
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
            <label htmlFor={`${id}-file`}>{t.fileLabel}</label>
            <input id={`${id}-file`} type="file" accept=".txt,.md,text/plain,text/markdown" onChange={(e) => void onFile(e.target.files?.[0])} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-rules`}>{t.rulesLabel}</label>
            <textarea id={`${id}-rules`} rows={10} value={rules} required minLength={10} maxLength={limits.rulesChars} onChange={(e) => setRules(e.target.value)} />
            <span className="hint">{fmt(t.counter, { n: rules.length, max: limits.rulesChars })}</span>
          </div>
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
                {data.bases.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          )}
          {!data.aiAvailable && <p className="error">{t.aiOff}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy !== null || !data.aiAvailable || left < credits.convertCost}>
            {fmt(t.convert, { cost: credits.convertCost })}
          </button>
          {busy === 'convert' && <p className="hint" role="status">{t.converting}</p>}
        </form>

        <h2>{t.drafts}</h2>
        {data.drafts.length === 0 && <p className="muted">{t.noDrafts}</p>}
        <ul className="row-list">
          {data.drafts.map((d) => (
            <li key={d.id}>
              <span>{d.title} <small className="muted">{t.draftStatus[d.status]}, {time(d.updatedAt)}</small></span>
              <button type="button" className="btn btn-sm" aria-label={`${t.open}: ${d.title}`} disabled={busy !== null} onClick={() => void act(() => api.getDraft(d.id), (r) => show(r.draft))}>{t.open}</button>
            </li>
          ))}
        </ul>

        {draft && (
          <section className="card auth-card studio-draft" aria-labelledby={`${id}-draft`}>
            <h3 id={`${id}-draft`} ref={draftHead} tabIndex={-1}>{draft.title}</h3>
            <p className={check?.ok ? 'studio-ok' : 'error'}>{check?.ok ? t.valid : t.invalid}</p>
            {check?.ok && check.info && (
              <p className="hint">{fmt(t.info, { cells: check.info.cells, players: check.info.players.min, games: check.info.playouts.games, finished: check.info.playouts.finished })}</p>
            )}
            {([[t.errorsHead, check?.errors.map((x) => x.message)], [t.warningsHead, check?.warnings.map((x) => x.message)], [t.notesHead, check?.notes]] as const).map(
              ([head, items]) =>
                items && items.length > 0 ? (
                  <div key={head}>
                    <h4>{head}</h4>
                    <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
                  </div>
                ) : null,
            )}
            {draft.spec === null && <p>{t.noSpec}</p>}
            <div className="field">
              <label htmlFor={`${id}-spec`}>{t.specLabel}</label>
              <textarea id={`${id}-spec`} className="code" rows={16} spellCheck={false} value={spec} onChange={(e) => setSpec(e.target.value)} />
            </div>
            {dirty && <p className="hint">{t.saveFirst}</p>}
            <div className="file-actions">
              <button type="button" className="btn" disabled={busy !== null || !dirty || spec.length < 2} onClick={() => void act(() => api.saveSpec(draft.id, spec), (r) => show(r.draft))}>{t.save}</button>
              <button type="button" className="btn" disabled={spec.length === 0} onClick={download}>{t.download}</button>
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
              <button
                type="button"
                className="btn btn-danger"
                disabled={busy !== null}
                onClick={() => (confirming ? void act(() => api.deleteDraft(draft.id), () => setDraft(null)) : setConfirming(true))}
              >
                {confirming ? t.confirmRemove : t.remove}
              </button>
            </div>
            {!dirty && draft.status === 'valid' && check?.ok && draft.spec !== null && (
              <DraftPlay key={`${draft.id}:${draft.spec}`} spec={draft.spec} base={draft.mode === 'variant' ? draft.base : null} locale={locale} />
            )}
          </section>
        )}
      </div>

      <div {...panel('balance')}>
        <h2>{t.jobs}</h2>
        <p className="hint">{t.queueNote}</p>
        <button type="button" className="btn btn-sm" disabled={busy !== null} onClick={() => void reload()}>{t.refresh}</button>
        {data.jobs.length === 0 && <p className="muted">{t.noJobs}</p>}
        <ul className="row-list">
          {data.jobs.map((j) => (
            <li key={j.id}>
              <span>
                {j.title}{' '}
                <small className="muted">
                  {t.status[j.status]}{j.error ? ` (${(t.jobError as Record<string, string>)[j.error] ?? j.error})` : ''}, {time(j.createdAt)}
                </small>
              </span>
              <span className="btn-row btn-row-tight">
                {j.status === 'done' && (
                  <button type="button" className="btn btn-sm" aria-label={`${t.report}: ${j.title}`} disabled={busy !== null} onClick={() => void act(() => api.getJob(j.id), (r) => setShown(r.job))}>{t.report}</button>
                )}
                {j.status !== 'running' && (
                  <button type="button" className="btn btn-sm" disabled={busy !== null} onClick={() => void act(() => api.deleteJob(j.id), () => setShown((s) => (s?.id === j.id ? null : s)))}>
                    {j.status === 'queued' ? t.cancel : t.remove}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
        {shown?.report && (
          <section className="card auth-card">
            <h3>{fmt(t.reportHead, { title: shown.title })}</h3>
            <StudioReport report={shown.report} locale={locale} />
          </section>
        )}
      </div>
    </div>
  );
}
