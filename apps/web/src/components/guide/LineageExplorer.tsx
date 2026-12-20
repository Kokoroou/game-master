// Sơ đồ phả hệ dọc có tương tác: bấm vào game để xem tóm tắt luật, bấm vào đường nối để xem điểm khác nhau
// giữa hai game. Bố cục và nội dung tính sẵn lúc build (lib/lineage, lib/lineageDetails); island chỉ giữ trạng
// thái đang chọn và họ nào đang mở. Mỗi họ game mặc định thu gọn còn một thẻ (game đại diện); họ đang mở ghi
// trong hash của URL (`#mnk`, `#mnk,ludo`) để chia sẻ link. Không có JavaScript thì mọi họ hiện đầy đủ (CSS trong
// `<noscript>` ở LineageTree.astro). Chữ giao diện nhận qua props (`ui`) để island không phải tải cả từ điển dữ liệu.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { fmt } from '../../i18n';
import type { PanelUi } from '../../i18n/lineage';
import { edgeKey, LAYOUT, openHash, parseOpenHash, type Layout, type LayoutBlock, type LayoutEdge, type LayoutNode } from '../../lib/lineage';
import type { EdgeDetail, LineageView, NodeDetail } from '../../lib/lineageDetails';
import LineageThumb from './LineageThumb';

interface Props {
  layout: Layout;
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

/** Thứ tự duyệt (Tab) trong một khối: gốc trước, rồi tới từng con theo chiều sâu; cạnh đi ngay trước nút con. */
function blockOrder(block: LayoutBlock): (LayoutNode | LayoutEdge)[] {
  const out: (LayoutNode | LayoutEdge)[] = [];
  const seen = new Set<string>();
  const byId = new Map(block.nodes.map((n) => [n.id, n]));
  const visit = (n: LayoutNode) => {
    if (seen.has(n.id)) return;
    seen.add(n.id);
    out.push(n);
    for (const e of block.edges.filter((x) => x.to === n.id)) {
      const child = byId.get(e.from);
      if (!child || seen.has(child.id)) continue;
      // Cạnh tới các cha khác của con (game kết hợp) cũng đặt ngay trước con.
      for (const other of block.edges.filter((x) => x.from === child.id)) out.push(other);
      visit(child);
    }
  };
  for (const n of block.nodes.filter((x) => x.root)) visit(n);
  for (const n of block.nodes) visit(n);
  return out;
}

const isEdge = (x: LayoutNode | LayoutEdge): x is LayoutEdge => 'path' in x;

const px = (v: number) => `${v}px`;

export default function LineageExplorer({ layout, view, ui, loseText }: Props) {
  const [sel, setSel] = useState<Selection>(null);
  const [openFams, setOpenFams] = useState<Set<string>>(() => new Set());
  const ctx = useMemo<Ctx>(() => {
    const vi = new Set(view.fallback);
    return { ui, loseText, lang: (s) => (s && view.locale !== 'vi' && vi.has(s) ? 'vi' : undefined) };
  }, [view, ui, loseText]);
  const { lang } = ctx;
  const trigger = useRef<HTMLElement | SVGElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // Nút/cạnh → họ chứa nó; chỉ họ có nút ẩn được mới thu gọn.
  const { familyOf, edgeFamily, order } = useMemo(() => {
    const familyOf = new Map<string, string>();
    const edgeFamily = new Map<string, string>();
    for (const b of layout.blocks) {
      if (b.nodes.length < 2) continue;
      for (const n of b.nodes) familyOf.set(n.id, b.primary);
      for (const e of b.edges) edgeFamily.set(edgeKey(e), b.primary);
    }
    return { familyOf, edgeFamily, order: layout.blocks.map((b) => b.primary) };
  }, [layout]);

  const writeHash = useCallback(
    (next: Set<string>) => {
      const h = openHash(next, order);
      if (h === window.location.hash || (!h && !window.location.hash)) return;
      history.replaceState(history.state, '', h || window.location.pathname + window.location.search);
    },
    [order],
  );

  // Mở các họ ghi trong hash lúc tải trang và khi hash đổi (bấm link `#ludo` trên cùng trang).
  useEffect(() => {
    const sync = () => setOpenFams(parseOpenHash(window.location.hash, familyOf));
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [familyOf]);

  const setFamilies = useCallback(
    (update: (prev: Set<string>) => Set<string>) => {
      setOpenFams((prev) => {
        const next = update(prev);
        if (next !== prev) writeHash(next);
        return next;
      });
    },
    [writeHash],
  );

  const ensureOpen = useCallback(
    (fam: string | undefined) => {
      if (!fam) return;
      setFamilies((prev) => (prev.has(fam) ? prev : new Set(prev).add(fam)));
    },
    [setFamilies],
  );

  const open = useCallback(
    (next: Selection, el: HTMLElement | SVGElement | null) => {
      if (el) trigger.current = el;
      // Chọn một nút trong họ đang thu gọn thì mở họ đó.
      if (next) ensureOpen(next.type === 'node' ? familyOf.get(next.id) : edgeFamily.get(next.id));
      setSel(next);
    },
    [ensureOpen, familyOf, edgeFamily],
  );

  const toggleFamily = (fam: string) => {
    const closing = openFams.has(fam);
    setFamilies((prev) => {
      const next = new Set(prev);
      if (closing) next.delete(fam);
      else next.add(fam);
      return next;
    });
    if (closing && sel) {
      // Thu gọn họ đang chứa mục được chọn (trừ thẻ đại diện vẫn hiện) thì đóng panel.
      const selFam = sel.type === 'node' ? familyOf.get(sel.id) : edgeFamily.get(sel.id);
      if (selFam === fam && !(sel.type === 'node' && sel.id === fam)) setSel(null);
    }
  };

  const close = useCallback(() => {
    setSel(null);
    const el = trigger.current;
    // Trả focus về phần tử đã bấm sau khi panel đóng.
    if (el && 'focus' in el) requestAnimationFrame(() => (el as HTMLElement).focus());
  }, []);

  useEffect(() => {
    if (!sel) return;
    heading.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sel, close]);

  const onEdgeKey = (e: KeyboardEvent<SVGGElement>, id: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open({ type: 'edge', id }, e.currentTarget);
    }
  };

  const node = sel?.type === 'node' ? view.nodes[sel.id] : undefined;
  const edge = sel?.type === 'edge' ? view.edges[sel.id] : undefined;
  const isSel = (type: 'node' | 'edge', id: string) => sel?.type === type && sel.id === id;

  const hiddenText = (b: LayoutBlock) => {
    const parts: string[] = [];
    const { variant, preset, game, family } = b.hidden;
    if (variant) parts.push(fmt(variant === 1 ? ui.hiddenVariant : ui.hiddenVariants, { n: variant }));
    if (preset) parts.push(fmt(preset === 1 ? ui.hiddenPreset : ui.hiddenPresets, { n: preset }));
    if (!parts.length) parts.push(fmt(ui.hiddenOther, { n: game + family }));
    return parts.join(' · ');
  };

  return (
    <UiContext.Provider value={ctx}>
    <div className={sel ? 'lt lt-has-sel' : 'lt'}>
      <div className="lt-blocks">
        {layout.blocks.map((block) => {
          const collapsible = block.nodes.length > 1;
          const expanded = !collapsible || openFams.has(block.primary);
          const canvasId = `lt-family-${block.id.replace(/[^\w-]/g, '-')}`;
          const primaryName = view.nodes[block.primary]?.name ?? block.primary;
          const vars = {
            '--w': px(block.width),
            '--h': px(block.height),
            '--wc': px(block.collapsed.width),
            '--hc': px(block.collapsed.height),
          } as CSSProperties;
          return (
          <section
            key={block.id}
            className={expanded ? 'lt-block' : 'lt-block is-collapsed'}
            aria-label={fmt(ui.familyLabel, { name: primaryName })}
          >
          <div className="lt-canvas" id={canvasId} style={vars}>
            {blockOrder(block).map((item) => {
              if (isEdge(item)) {
                const key = edgeKey(item);
                const d = view.edges[key];
                const label = d ? fmt(ui.edgeLabel, { from: d.fromName, to: d.toName }) : key;
                const active = isSel('edge', key);
                return (
                  <svg key={key} className="lt-edge-layer lt-collapsible" width={block.width} height={block.height} aria-hidden={false}>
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
                    >
                      <title>{label}</title>
                      <path className="lt-edge-line" d={item.path} />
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
              const isPrimary = item.id === block.primary;
              const off = !!d?.play && !d.play.href;
              const cls = [
                'lt-node',
                `lt-node-${item.kind ?? (item.root ? 'game' : 'variant')}`,
                isPrimary ? 'is-primary' : 'lt-collapsible',
                off ? 'is-off' : '',
                active ? 'is-active' : '',
              ]
                .filter(Boolean)
                .join(' ');
              const style = {
                '--x': px(item.x),
                '--y': px(item.y),
                '--xc': px(LAYOUT.margin),
                '--yc': px(LAYOUT.margin),
                width: item.width,
                height: item.height,
              } as CSSProperties;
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
                >
                  <span className="lt-thumb" style={{ width: LAYOUT.thumb, height: LAYOUT.thumb }}>
                    {d && <LineageThumb thumb={d.thumb} size={LAYOUT.thumb} loseText={loseText} />}
                  </span>
                  <span className="lt-name">{d?.shortName ?? item.name}</span>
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
          {collapsible && (
            <button
              type="button"
              className="lt-toggle"
              aria-expanded={expanded}
              aria-controls={canvasId}
              onClick={() => toggleFamily(block.primary)}
            >
              <span className="lt-toggle-count">{hiddenText(block)}</span>
              <span className="lt-toggle-action">
                {expanded ? ui.collapse : ui.expand}
                <svg className="lt-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                  <path d="M2.5 4.5L6 8l3.5-3.5" />
                </svg>
              </span>
            </button>
          )}
          </section>
          );
        })}
      </div>

      <aside
        id={PANEL_ID}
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
          <LineageThumb thumb={d.thumb} size={88} loseText={loseText} />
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
  const childRole = d.kind === 'combines' ? ui.roleCombined : d.childKind === 'preset' ? ui.rolePreset : ui.roleVariant;
  return (
    <div className="lt-panel-body">
      <p className="lt-kicker">{ui.edgeKicker}</p>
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
                <LineageThumb thumb={n.thumb} size={56} loseText={loseText} />
                <span>
                  <span className="lt-pair-role">{i === 0 ? ui.roleRoot : childRole}</span>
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
