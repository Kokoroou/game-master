// Sơ đồ phả hệ dọc có tương tác: bấm vào game để xem tóm tắt luật, bấm vào đường nối để xem điểm khác nhau
// giữa hai game. Bố cục và nội dung tính sẵn lúc build (lib/lineage, lib/lineageDetails); island chỉ giữ trạng
// thái đang chọn. Không có JavaScript thì sơ đồ vẫn hiện (HTML tĩnh), danh sách văn bản bên dưới có đủ nội dung.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Layout, LayoutBlock, LayoutEdge, LayoutNode } from '../../lib/lineage';
import { edgeKey, type EdgeDetail, type LineageView, type NodeDetail } from '../../lib/lineageDetails';
import { LAYOUT } from '../../lib/lineage';
import LineageThumb from './LineageThumb';

interface Props {
  layout: Layout;
  view: LineageView;
}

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

export default function LineageExplorer({ layout, view }: Props) {
  const [sel, setSel] = useState<Selection>(null);
  const trigger = useRef<HTMLElement | SVGElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const open = useCallback((next: Selection, el: HTMLElement | SVGElement | null) => {
    if (el) trigger.current = el;
    setSel(next);
  }, []);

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

  return (
    <div className={sel ? 'lt lt-has-sel' : 'lt'}>
      <div className="lt-blocks">
        {layout.blocks.map((block) => (
          <div key={block.id} className="lt-block" style={{ width: block.width, height: block.height }}>
            {blockOrder(block).map((item) => {
              if (isEdge(item)) {
                const key = edgeKey(item);
                const d = view.edges[key];
                const label = d ? `Khác nhau giữa ${d.fromName} và ${d.toName}` : key;
                const active = isSel('edge', key);
                return (
                  <svg key={key} className="lt-edge-layer" width={block.width} height={block.height} aria-hidden={false}>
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
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`lt-node lt-node-${item.kind ?? (item.root ? 'game' : 'variant')}${active ? ' is-active' : ''}`}
                  style={{ left: item.x, top: item.y, width: item.width, height: item.height }}
                  title={item.name}
                  aria-haspopup="dialog"
                  aria-expanded={active}
                  aria-controls={PANEL_ID}
                  onClick={(e) => open({ type: 'node', id: item.id }, e.currentTarget)}
                >
                  <span className="lt-thumb" style={{ width: LAYOUT.thumb, height: LAYOUT.thumb }}>
                    {d && <LineageThumb thumb={d.thumb} size={LAYOUT.thumb} />}
                  </span>
                  <span className="lt-name">{displayName(item)}</span>
                </button>
              );
            })}
          </div>
        ))}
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
              <strong>Bấm vào một game</strong> để xem tóm tắt luật.
            </p>
            <p>
              <strong>Bấm vào đường nối</strong> (hoặc chấm tròn trên đường) để xem hai game khác nhau ở đâu.
            </p>
          </div>
        )}
        {sel && (
          <button type="button" className="lt-close" onClick={close} aria-label="Đóng chi tiết">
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
  );
}

/** Tên ngắn trên thẻ: preset có tên dài ("Luật chuẩn: 10 điểm, …") chỉ giữ phần trước dấu ":". */
function displayName(n: LayoutNode): string {
  if (n.kind !== 'preset') return n.name;
  const cut = n.name.split(':')[0]!.trim();
  return cut.length >= 4 ? cut : n.name;
}

function NodePanel({ d, headingRef }: { d: NodeDetail; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <div className="lt-panel-body">
      <div className="lt-panel-head">
        <span className="lt-panel-thumb">
          <LineageThumb thumb={d.thumb} size={88} />
        </span>
        <div>
          <p className="lt-kicker">{d.kind}</p>
          <h2 id="lineage-panel-title" ref={headingRef} tabIndex={-1}>
            {d.name}
          </h2>
        </div>
      </div>
      {d.summary && <p className="lt-lead">{d.summary}</p>}
      {d.facts.length > 0 && (
        <dl className="lt-facts">
          {d.facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {d.ruleText ? (
        <>
          <h3>Luật biến thể</h3>
          <p>{d.ruleText}</p>
        </>
      ) : (
        d.description && (
          <>
            <h3>{d.kind === 'Họ game' ? 'Giới thiệu' : 'Luật tóm tắt'}</h3>
            <p>{d.description}</p>
          </>
        )
      )}
      {d.changes.length > 0 && (
        <>
          <h3>Đổi gì so với game gốc</h3>
          <ul className="lt-changes">
            {d.changes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      )}
      {d.params.length > 0 && (
        <>
          <h3>{d.paramsTitle ?? 'Tham số'}</h3>
          <dl className="lt-params">
            {d.params.map((p) => (
              <div key={p.label} className={p.changed ? 'is-changed' : undefined}>
                <dt>{p.label}</dt>
                <dd>
                  {p.value}
                  {p.changed && <span className="sr-only"> (khác mặc định)</span>}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {d.presets.length > 0 && (
        <>
          <h3>Cấu hình dựng sẵn</h3>
          <ul className="lt-changes">
            {d.presets.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </>
      )}
      {d.links.length > 0 && (
        <p className="lt-links">
          {d.links.map((l, i) => (
            <a key={l.href} className={i === d.links.length - 1 && l.href.startsWith('/play') ? 'btn btn-primary' : 'btn'} href={l.href}>
              {l.label}
            </a>
          ))}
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
  const [parent, child] = thumbs;
  return (
    <div className="lt-panel-body">
      <p className="lt-kicker">Khác nhau giữa hai game</p>
      <h2 id="lineage-panel-title" ref={headingRef} tabIndex={-1}>
        {d.fromName}
      </h2>
      <p className="lt-relation">
        {d.relation} <strong>{d.toName}</strong>
      </p>
      <div className="lt-pair">
        {[parent, child].map(
          (n, i) =>
            n && (
              <button key={n.id} type="button" className="lt-pair-item" onClick={() => onPick(n.id)}>
                <LineageThumb thumb={n.thumb} size={56} />
                <span>
                  <span className="lt-pair-role">{i === 0 ? 'Gốc' : d.kind === 'combines' ? 'Game kết hợp' : d.relation.startsWith('Cấu hình') ? 'Cấu hình' : 'Biến thể'}</span>
                  {n.name}
                </span>
              </button>
            ),
        )}
      </div>
      {d.note && d.note !== d.fromName && <p className="lt-lead">{d.note}</p>}
      {d.params.length > 0 && (
        <table className="lt-diff-table">
          <caption className="sr-only">Tham số khác nhau</caption>
          <thead>
            <tr>
              <th scope="col">Tham số</th>
              <th scope="col">Gốc</th>
              <th scope="col">Cấu hình</th>
            </tr>
          </thead>
          <tbody>
            {d.params.map((p) => (
              <tr key={p.label}>
                <th scope="row">{p.label}</th>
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
          <h3>Thay đổi trong luật</h3>
          <ul className="lt-changes">
            {d.changes.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </>
      )}
      {d.ruleText && (
        <>
          <h3>Diễn đạt bằng lời</h3>
          <p>{d.ruleText}</p>
        </>
      )}
      {d.empty && <p className="muted">{d.empty}</p>}
    </div>
  );
}
