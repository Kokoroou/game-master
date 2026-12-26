// Sơ đồ phả hệ dọc có tương tác: bấm vào game để xem tóm tắt luật, bấm vào đường nối để xem điểm khác nhau
// giữa hai game. Bố cục và nội dung tính sẵn lúc build (lib/lineage, lib/lineageDetails); island chỉ giữ trạng
// thái đang chọn và họ nào đang xem. Hai màn: lưới thẻ họ game cùng cỡ (chơi được trước, tên A–Z, lọc theo tên) và
// sơ đồ của MỘT họ, có thanh dính đầu màn để quay lại hoặc chuyển họ từ bất kỳ đâu. Họ đang xem ghi trong hash của
// URL (`#mnk`) để chia sẻ link và để nút Back hoạt động. Không có JavaScript thì mọi họ hiện đầy đủ (CSS trong
// `<noscript>` ở LineageTree.astro). Chữ giao diện nhận qua props (`ui`) để island không phải tải cả từ điển dữ liệu.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { fmt } from '../../i18n';
import type { PanelUi } from '../../i18n/lineage';
import {
  edgeKey,
  LAYOUT,
  layoutLineage,
  parseFamilyHash,
  type LayoutBlock,
  type LayoutEdge,
  type LayoutNode,
  type Lineage,
} from '../../lib/lineage';
import { isPlayableNode, type EdgeDetail, type LineageView, type NodeDetail } from '../../lib/lineageDetails';
import LineageThumb from './LineageThumb';
import GameArt from '../GameArt/GameArt';
import { artSlug } from '../GameArt/art';

interface Props {
  /** Phả hệ đã dịch; bố cục tính trong island theo bề rộng màn hình. */
  lineage: Lineage;
  view: LineageView;
  ui: PanelUi;
  /** Chữ trên hình đại diện ("thua"/"lose"). */
  loseText: string;
}

interface Ctx {
  ui: PanelUi;
  loseText: string;
  /** `lang="vi"` cho chuỗi chưa dịch trong bản tiếng Anh. */
  lang: (s: string | undefined) => 'vi' | undefined;
}
const UiContext = createContext<Ctx>(null as unknown as Ctx);

type Selection = { type: 'node'; id: string } | { type: 'edge'; id: string } | null;

const PANEL_ID = 'lineage-panel';

/** Hình của một nút: hình suy từ spec; nút không có thì mượn hình của trang hướng dẫn cùng id. */
function NodeArt({ node, size, loseText }: { node: NodeDetail; size: number; loseText: string }) {
  if (node.thumb.kind === 'none' && artSlug(node.id)) return <GameArt id={node.id} size={size} />;
  return <LineageThumb thumb={node.thumb} size={size} loseText={loseText} />;
}

/** Số thẻ tối đa trên một hàng con theo bề rộng vùng sơ đồ. */
const columnsFor = (width: number) =>
  Math.max(2, Math.min(5, Math.floor((width - 2 * LAYOUT.margin + LAYOUT.gapSibling) / (LAYOUT.cardWidth + LAYOUT.gapSibling))));

/** Thứ tự duyệt (Tab) trong một khối: gốc trước, rồi tới từng con theo chiều sâu; cạnh đi ngay trước nút con. */
function blockOrder(block: LayoutBlock): (LayoutNode | LayoutEdge)[] {
  const out: (LayoutNode | LayoutEdge)[] = [];
  const seen = new Set<string>();
  const byId = new Map(block.nodes.map((n) => [n.id, n]));
  const visit = (n: LayoutNode) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    out.push(n);
    for (const e of block.edges.filter((x) => x.to === n.id && x.kind !== 'related')) {
      const child = byId.get(e.from);
      if (!child || seen.has(child.id)) continue;
      // Cạnh tới các cha khác của con (game kết hợp) cũng đặt ngay trước con.
      for (const other of block.edges.filter((x) => x.from === child.id && x.kind !== 'related')) out.push(other);
      visit(child);
    }
  };
  for (const n of block.nodes.filter((x) => x.root)) visit(n);
  for (const n of block.nodes) visit(n);
  // Đường "liên quan" duyệt sau cùng của khối.
  out.push(...block.edges.filter((x) => x.kind === 'related'));
  return out;
}

/** Bỏ dấu tiếng Việt để tìm không cần gõ dấu. */
const fold = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

const isEdge = (x: LayoutNode | LayoutEdge): x is LayoutEdge => 'path' in x;

const px = (v: number) => `${v}px`;

export default function LineageExplorer({ lineage, view, ui, loseText }: Props) {
  const [sel, setSel] = useState<Selection>(null);
  const [hover, setHover] = useState<Selection>(null);
  const [columns, setColumns] = useState<number>(LAYOUT.columns);
  const blocksRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => {
    const playable = new Set(Object.values(view.nodes).filter((n) => n.play?.href).map((n) => n.id));
    return layoutLineage(lineage, { columns, playable });
  }, [lineage, view, columns]);

  useEffect(() => {
    const el = blocksRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => entry && setColumns(columnsFor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [fam, setFam] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const ctx = useMemo<Ctx>(() => {
    const vi = new Set(view.fallback);
    return { ui, loseText, lang: (s) => (s && view.locale !== 'vi' && vi.has(s) ? 'vi' : undefined) };
  }, [view, ui, loseText]);
  const { lang } = ctx;
  const trigger = useRef<HTMLElement | SVGElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  // Người dùng vừa mở/đóng một họ trên trang (khác với tải link sâu hay nút Back): khi đó mới dời focus.
  const moved = useRef<{ to: 'family' } | { to: 'card'; fam: string } | null>(null);

  // Nút/cạnh → họ chứa nó; danh sách họ cho lưới thẻ.
  const { familyOf, edgeFamily, cards } = useMemo(() => {
    const familyOf = new Map<string, string>();
    const edgeFamily = new Map<string, string>();
    const collator = new Intl.Collator(view.locale);
    const cards = layout.blocks.map((b) => {
      for (const n of b.nodes) familyOf.set(n.id, b.primary);
      for (const e of b.edges) edgeFamily.set(edgeKey(e), b.primary);
      const d = view.nodes[b.primary];
      const name = d?.name ?? b.primary;
      const others = b.nodes.filter((n) => n.id !== b.primary);
      const named = others.filter((n) => n.kind !== 'preset');
      return {
        key: b.primary,
        name,
        detail: d,
        size: b.nodes.length,
        playable: b.nodes.filter((n) => view.nodes[n.id]?.play?.href).length,
        members: (named.length ? named : others).map((n) => view.nodes[n.id]?.shortName ?? n.name).join(', '),
        text: fold(b.nodes.map((n) => view.nodes[n.id]?.name ?? n.name).join(' ')),
      };
    });
    cards.sort((a, b) => collator.compare(a.name, b.name));
    return { familyOf, edgeFamily, cards };
  }, [layout, view]);

  const familyOfSel = useCallback(
    (s: NonNullable<Selection>) => (s.type === 'node' ? familyOf.get(s.id) : edgeFamily.get(s.id)),
    [familyOf, edgeFamily],
  );

  // Họ ghi trong hash lúc tải trang, khi bấm thẻ (link `#mnk`) và khi bấm Back/Forward.
  useEffect(() => {
    const sync = () => setFam(parseFamilyHash(window.location.hash, familyOf));
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [familyOf]);

  // Đổi họ: đóng chi tiết của họ cũ; họ chỉ có một mục thì mở luôn chi tiết của mục đó.
  useEffect(() => {
    const single = fam !== null && cards.find((c) => c.key === fam)?.size === 1;
    setSel((s) => (single ? { type: 'node', id: fam } : s && familyOfSel(s) === fam ? s : null));
    if (single) trigger.current = null;
    const m = moved.current;
    moved.current = null;
    if (m?.to === 'family' && fam) {
      const el = root.current;
      if (el) {
        const top = el.getBoundingClientRect().top;
        if (top < 0 || top > window.innerHeight / 3) el.scrollIntoView();
      }
      document.getElementById(`lt-title-${fam}`)?.focus({ preventScroll: true });
    } else if (m?.to === 'card' && !fam) {
      document.getElementById(`lt-card-${m.fam}`)?.focus();
    }
    // Chỉ chạy khi đổi họ: bố cục tính lại theo bề rộng không được mở lại panel đã đóng.
  }, [fam]);

  const showAll = useCallback(() => {
    if (!fam) return;
    moved.current = { to: 'card', fam };
    history.pushState(null, '', window.location.pathname + window.location.search);
    setSel(null);
    setFam(null);
  }, [fam]);

  const showFamily = (next: string) => {
    moved.current = { to: 'family' };
    history.pushState(null, '', `#${next}`);
    setFam(next);
  };

  const open = useCallback((next: Selection, el: HTMLElement | SVGElement | null) => {
    if (el) trigger.current = el;
    setSel(next);
  }, []);

  const close = useCallback(() => {
    setSel(null);
    const el = trigger.current;
    // Trả focus về phần tử đã bấm sau khi panel đóng.
    requestAnimationFrame(() => (el?.isConnected ? (el as HTMLElement) : back.current)?.focus());
  }, []);

  useEffect(() => {
    if (sel) heading.current?.focus();
  }, [sel]);

  // Esc đóng panel chi tiết trước, lần nữa thì về danh sách họ.
  useEffect(() => {
    if (!sel && !fam) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.target instanceof HTMLSelectElement) return;
      e.preventDefault();
      if (sel) close();
      else showAll();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sel, fam, close, showAll]);

  const onEdgeKey = (e: KeyboardEvent<SVGGElement>, id: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open({ type: 'edge', id }, e.currentTarget);
    }
  };

  const node = sel?.type === 'node' ? view.nodes[sel.id] : undefined;
  const edge = sel?.type === 'edge' ? view.edges[sel.id] : undefined;
  const isSel = (type: 'node' | 'edge', id: string) => sel?.type === type && sel.id === id;

  // Nút đang rê chuột/focus (ưu tiên) hoặc đang chọn: làm nổi các đường nối của nó và nút ở đầu kia.
  const focus = hover ?? sel;
  const { litEdges, litNodes } = useMemo(() => {
    const litEdges = new Set<string>();
    const litNodes = new Set<string>();
    if (focus) {
      for (const e of lineage.edges) {
        const key = edgeKey(e);
        if (focus.type === 'edge' ? key === focus.id : e.from === focus.id || e.to === focus.id) {
          litEdges.add(key);
          litNodes.add(e.from).add(e.to);
        }
      }
    }
    return { litEdges, litNodes };
  }, [focus, lineage]);
  const hoverProps = (next: NonNullable<Selection>) => ({
    onPointerEnter: () => setHover(next),
    onPointerLeave: () => setHover(null),
    onFocus: () => setHover(next),
    onBlur: () => setHover(null),
  });

  const current = cards.find((c) => c.key === fam);
  const shown = cards.filter((c) => c.text.includes(fold(query.trim())));
  const groups = [
    { id: 'playable', title: ui.groupPlayable, items: shown.filter((c) => c.playable > 0) },
    { id: 'other', title: ui.groupOther, items: shown.filter((c) => c.playable === 0) },
  ].filter((g) => g.items.length > 0);

  return (
    <UiContext.Provider value={ctx}>
    <div className={`lt ${fam ? 'is-family' : 'is-overview'}${sel ? ' lt-has-sel' : ''}`} ref={root}>
      <div className="lt-finder" hidden={fam !== null}>
        <div className="lt-search">
          <label htmlFor="lineage-q">{ui.searchLabel}</label>
          <input id="lineage-q" name="q" type="search" autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
          <p className="muted" role="status">{shown.length === 0 ? ui.searchEmpty : ''}</p>
        </div>
        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`lt-group-${g.id}`}>
            <h2 id={`lt-group-${g.id}`} className="lt-group">{g.title}</h2>
            <ul className="lt-cards">
              {g.items.map((c) => (
                <li key={c.key}>
                  <a
                    id={`lt-card-${c.key}`}
                    className={c.playable > 0 ? 'lt-card' : 'lt-card is-off'}
                    href={`#${c.key}`}
                    onClick={(e) => {
                      // Ctrl/⌘/Shift + bấm: để trình duyệt mở tab mới.
                      if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) moved.current = { to: 'family' };
                    }}
                  >
                    <span className="lt-card-thumb">{c.detail && <NodeArt node={c.detail} size={64} loseText={loseText} />}</span>
                    <span className="lt-card-body">
                      <span className="lt-card-name" lang={lang(c.name)}>{c.name}</span>
                      <span className="lt-card-meta">
                        {c.size === 1
                          ? c.detail?.kind
                          : [fmt(ui.items, { n: c.size }), c.playable > 0 && fmt(ui.playableCount, { n: c.playable })].filter(Boolean).join(', ')}
                      </span>
                      <span className="lt-card-members">{c.members}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {fam && (
        <div className="lt-bar">
          <button type="button" className="btn lt-back" ref={back} onClick={showAll}>
            <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
              <path d="M7.5 2.5L4 6l3.5 3.5" />
            </svg>
            {ui.allFamilies}
          </button>
          {current?.detail && (
            <span className="lt-bar-art" aria-hidden="true">
              <NodeArt node={current.detail} size={44} loseText={loseText} />
            </span>
          )}
          <label className="lt-switch">
            <span className="sr-only">{ui.switchFamily}</span>
            <select value={fam} onChange={(e) => showFamily(e.target.value)}>
              {[true, false].map((playable) => (
                <optgroup key={String(playable)} label={playable ? ui.groupPlayable : ui.groupOther}>
                  {cards.filter((c) => c.playable > 0 === playable).map((c) => (
                    <option key={c.key} value={c.key}>{c.name}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
      )}

      <div className="lt-blocks" ref={blocksRef}>
        {layout.blocks.map((block) => {
          const primaryName = view.nodes[block.primary]?.name ?? block.primary;
          const vars = { '--w': px(block.width), '--h': px(block.height) } as CSSProperties;
          return (
          <section
            key={block.id}
            className="lt-block"
            hidden={block.primary !== fam}
            aria-label={fmt(ui.familyLabel, { name: primaryName })}
          >
          <h2 id={`lt-title-${block.primary}`} className="sr-only" tabIndex={-1}>
            {fmt(ui.familyLabel, { name: primaryName })}
          </h2>
          <div className="lt-scroll">
          <div className={block.edges.some((e) => litEdges.has(edgeKey(e))) ? 'lt-canvas has-focus' : 'lt-canvas'} style={vars}>
            {blockOrder(block).map((item) => {
              if (isEdge(item)) {
                const key = edgeKey(item);
                const d = view.edges[key];
                const label = d
                  ? fmt(item.kind === 'related' ? ui.relatedLabel : ui.edgeLabel, { from: d.fromName, to: d.toName })
                  : key;
                const active = isSel('edge', key);
                return (
                  <svg key={key} className={`lt-edge-layer${litEdges.has(key) ? ' is-linked' : ''}`} width={block.width} height={block.height} aria-hidden={false}>
                    <g
                      className={`lt-edge lt-edge-${item.kind}${active ? ' is-active' : ''}`}
                      role="button"
                      tabIndex={0}
                      aria-label={label}
                      aria-haspopup="dialog"
                      aria-expanded={active}
                      aria-controls={PANEL_ID}
                      onClick={(e) => open({ type: 'edge', id: key }, e.currentTarget)}
                      onKeyDown={(e) => onEdgeKey(e, key)}
                      {...hoverProps({ type: 'edge', id: key })}
                    >
                      <title>{label}</title>
                      <path className="lt-edge-line" d={item.path} />
                      {item.arrow && <path className="lt-edge-arrow" d={item.arrow} />}
                      <path className="lt-edge-hit" d={item.hit} />
                      <circle className="lt-edge-halo" cx={item.handle.x} cy={item.handle.y} r="11" />
                      <circle className="lt-edge-handle" cx={item.handle.x} cy={item.handle.y} r="5.5" />
                    </g>
                  </svg>
                );
              }
              const d = view.nodes[item.id];
              const active = isSel('node', item.id);
              const name = d?.name ?? item.name;
              // Chỉ game đã có giao diện chơi (có nút Chơi) mới hiện màu; họ game, game chưa thi công và biến thể chưa chơi được đều xám.
              const off = !isPlayableNode(d);
              const cls = [
                'lt-node',
                `lt-node-${item.kind ?? (item.root ? 'game' : 'variant')}`,
                off ? 'is-off' : '',
                active ? 'is-active' : '',
                litNodes.has(item.id) ? 'is-linked' : '',
              ]
                .filter(Boolean)
                .join(' ');
              const style = { '--x': px(item.x), '--y': px(item.y), width: item.width, height: item.height } as CSSProperties;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={cls}
                  style={style}
                  title={name}
                  lang={lang(name)}
                  aria-haspopup="dialog"
                  aria-expanded={active}
                  aria-controls={PANEL_ID}
                  onClick={(e) => open({ type: 'node', id: item.id }, e.currentTarget)}
                  {...hoverProps({ type: 'node', id: item.id })}
                >
                  <span className="lt-thumb" style={{ width: LAYOUT.thumb, height: LAYOUT.thumb }}>
                    {d && <NodeArt node={d} size={LAYOUT.thumb} loseText={loseText} />}
                  </span>
                  <span className="lt-name">{d?.shortName ?? item.name}</span>
                  {d?.type === 'game' && <span className="lt-tag">{ui.baseTag}</span>}
                  {d?.play?.href && (
                    <span className="lt-badge is-playable">
                      <PlayIcon />
                    </span>
                  )}
                  {d?.play && (
                    <span className="sr-only" lang={view.locale}>, {d.play.href ? ui.playableSr : ui.notPlayableSr}</span>
                  )}
                </button>
              );
            })}
          </div>
          </div>
          </section>
          );
        })}
      </div>

      <aside
        id={PANEL_ID}
        hidden={!fam}
        className={sel ? 'lt-panel is-open' : 'lt-panel'}
        role={sel ? 'dialog' : undefined}
        aria-modal={sel ? false : undefined}
        aria-labelledby={sel ? 'lineage-panel-title' : undefined}
      >
        {!sel && (
          <div className="lt-hint">
            <p>
              <strong>{ui.hintNode}</strong>
              {ui.hintNodeRest}
            </p>
            <p>
              <strong>{ui.hintEdge}</strong>
              {ui.hintEdgeRest}
            </p>
          </div>
        )}
        {sel && (
          <button type="button" className="lt-close" onClick={close} aria-label={ui.close}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 3l10 10M13 3L3 13" />
            </svg>
          </button>
        )}
        {node && <NodePanel d={node} headingRef={heading} />}
        {edge && (
          <EdgePanel
            d={edge}
            headingRef={heading}
            onPick={(id) => setSel({ type: 'node', id })}
            thumbs={[view.nodes[edge.to], view.nodes[edge.from]]}
          />
        )}
      </aside>
    </div>
    </UiContext.Provider>
  );
}

function PlayIcon() {
  return (
    <svg className="lt-play-icon" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M3 1.8v8.4L10 6z" />
    </svg>
  );
}


const PLAY_NOTE_ID = 'lineage-play-note';

/** Nút "Chơi" ở đầu panel: liên kết vào /play đã chọn sẵn game/preset, hoặc nút xám khi chưa chơi được. */
function PlayButton({ play, type }: { play: NonNullable<NodeDetail['play']>; type: NodeDetail['type'] }) {
  const { ui, lang } = useContext(UiContext);
  // Game: "Chơi"; biến thể/cấu hình: nói rõ là chơi đúng mục này (trang chơi mở sẵn luật tương ứng).
  const label = type === 'variant' ? ui.playVariant : type === 'preset' ? ui.playPreset : ui.play;
  if (play.href) {
    return (
      <p className="lt-play">
        <a className="btn btn-primary lt-wide" href={play.href}>
          <PlayIcon />
          {label}
          <span className="sr-only">
            {' '}
            <span lang={lang(play.label)}>{play.label}</span>
          </span>
        </a>
      </p>
    );
  }
  return (
    <div className="lt-play">
      <button type="button" className="btn lt-wide lt-play-off" aria-disabled="true" aria-describedby={PLAY_NOTE_ID}>
        <PlayIcon />
        {label}
      </button>
      <p id={PLAY_NOTE_ID} className="lt-play-note">
        <strong>{ui.notPlayable}.</strong> {ui.notPlayableHint}
      </p>
    </div>
  );
}

function NodePanel({ d, headingRef }: { d: NodeDetail; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const { ui, lang, loseText } = useContext(UiContext);
  return (
    <div className="lt-panel-body">
      <div className="lt-panel-head">
        <span className="lt-panel-thumb">
          <NodeArt node={d} size={88} loseText={loseText} />
        </span>
        <div>
          <p className="lt-kicker">{d.kind}</p>
          <h2 id="lineage-panel-title" ref={headingRef} tabIndex={-1} lang={lang(d.name)}>
            {d.name}
          </h2>
        </div>
      </div>
      {d.play && <PlayButton play={d.play} type={d.type} />}
      {d.summary && (
        <p className="lt-lead" lang={lang(d.summary)}>
          {d.summary}
        </p>
      )}
      {d.facts.length > 0 && (
        <dl className="lt-facts">
          {d.facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd lang={lang(f.value)}>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {d.ruleText ? (
        <>
          <h3>{ui.variantRules}</h3>
          <p lang={lang(d.ruleText)}>{d.ruleText}</p>
        </>
      ) : (
        d.description && (
          <>
            <h3>{d.type === 'family' ? ui.intro : ui.summary}</h3>
            <p lang={lang(d.description)}>{d.description}</p>
          </>
        )
      )}
      {d.changes.length > 0 && (
        <>
          <h3>{ui.changes}</h3>
          <ul className="lt-changes">
            {d.changes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      )}
      {d.params.length > 0 && (
        <>
          <h3>{d.paramsTitle ?? ui.params}</h3>
          <dl className="lt-params">
            {d.params.map((p) => (
              <div key={p.label} className={p.changed ? 'is-changed' : undefined}>
                <dt lang={lang(p.label)}>{p.label}</dt>
                <dd>
                  {p.value}
                  {p.changed && <span className="sr-only">{ui.changedSr}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {d.presets.length > 0 && (
        <>
          <h3>{ui.presets}</h3>
          <ul className="lt-changes">
            {d.presets.map((p) => (
              <li key={p} lang={lang(p)}>
                {p}
              </li>
            ))}
          </ul>
        </>
      )}
      {d.links.length > 0 && (
        <>
          <h3>{ui.links}</h3>
          <ul className="lt-changes lt-links">
            {d.links.map((l) => (
              <li key={l.url}>
                <a href={l.url} target="_blank" rel="noopener noreferrer" lang={l.lang}>
                  {l.title}
                </a>{' '}
                <span className="lt-lang">{l.lang.toUpperCase()}</span>
                <span className="sr-only">{ui.newTabSr}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {d.guide && (
        <p className="lt-guide">
          <a className="btn lt-wide" href={d.guide.href} lang={lang(d.guide.label)}>
            {d.guide.label}
          </a>
        </p>
      )}
    </div>
  );
}

function EdgePanel({
  d,
  headingRef,
  onPick,
  thumbs,
}: {
  d: EdgeDetail;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onPick: (id: string) => void;
  thumbs: (NodeDetail | undefined)[];
}) {
  const { ui, lang, loseText } = useContext(UiContext);
  const [parent, child] = thumbs;
  const related = d.kind === 'related';
  const childRole = d.kind === 'combines' ? ui.roleCombined : d.childKind === 'preset' ? ui.rolePreset : ui.roleVariant;
  return (
    <div className="lt-panel-body">
      <p className="lt-kicker">{related ? ui.relatedKicker : ui.edgeKicker}</p>
      <h2 id="lineage-panel-title" ref={headingRef} tabIndex={-1} lang={lang(d.fromName)}>
        {d.fromName}
      </h2>
      <p className="lt-relation">
        {d.relation} <strong lang={lang(d.toName)}>{d.toName}</strong>
      </p>
      <div className="lt-pair">
        {[parent, child].map(
          (n, i) =>
            n && (
              <button key={n.id} type="button" className="lt-pair-item" onClick={() => onPick(n.id)}>
                <NodeArt node={n} size={56} loseText={loseText} />
                <span>
                  <span className="lt-pair-role">{related ? ui.roleRelated : i === 0 ? ui.roleRoot : childRole}</span>
                  <span lang={lang(n.name)}>{n.name}</span>
                </span>
              </button>
            ),
        )}
      </div>
      {d.note && d.note !== d.fromName && (
        <p className="lt-lead" lang={lang(d.note)}>
          {d.note}
        </p>
      )}
      {d.params.length > 0 && (
        <table className="lt-diff-table">
          <caption className="sr-only">{ui.diffCaption}</caption>
          <thead>
            <tr>
              <th scope="col">{ui.colParam}</th>
              <th scope="col">{ui.colRoot}</th>
              <th scope="col">{ui.colPreset}</th>
            </tr>
          </thead>
          <tbody>
            {d.params.map((p) => (
              <tr key={p.label}>
                <th scope="row" lang={lang(p.label)}>
                  {p.label}
                </th>
                <td>{p.parent}</td>
                <td>
                  <strong>{p.child}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {d.changes.length > 0 && (
        <>
          <h3>{ui.ruleChanges}</h3>
          <ul className="lt-changes">
            {d.changes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      )}
      {d.ruleText && (
        <>
          <h3>{ui.inWords}</h3>
          <p lang={lang(d.ruleText)}>{d.ruleText}</p>
        </>
      )}
      {d.empty && <p className="muted">{d.empty}</p>}
    </div>
  );
}
