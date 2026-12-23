// Sơ đồ của một trang Hướng dẫn. Dựng tĩnh lúc build (không cần `client:*`).
import type { Locale } from '../../i18n';
import type { Diagram, Move } from '../../lib/guideDiagrams';
import MiniBoard, { boardSize, type BoardSpec } from '../GameArt/MiniBoard';
import '../GameArt/gameArt.css';

const SUIT: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

function Board({ b, label }: { b: BoardSpec; label: string }) {
  const { width, height } = boardSize(b);
  return (
    <svg className="dg-board" viewBox={`-1 -1 ${width + 2} ${height + 2}`} style={{ maxWidth: Math.min(320, (width + 2) * 4.4) }} role="img" aria-label={label}>
      <MiniBoard b={b} />
    </svg>
  );
}

/** Bàn 5×5 với quân ở giữa và các ô đi được. */
export function moveBoard(m: Move): BoardSpec {
  const inside = (x: number, y: number) => x >= 0 && x < 5 && y >= 0 && y < 5;
  const dots = (m.steps ?? []).map(([x, y]) => [2 + x, 2 + y] as const).filter(([x, y]) => inside(x, y));
  return {
    w: 5,
    h: 5,
    mode: 'cells',
    checker: false,
    dots,
    marks: (m.takes ?? []).map(([x, y]) => [2 + x, 2 + y] as const),
    arrows: (m.rays ?? []).map(([x, y]) => [2 + x * 0.55, 2 + y * 0.55, 2 + x * 2, 2 + y * 2] as const),
    ...(m.man ? { men: [[2, 2, m.man, 'white'] as const] } : { chars: [[2, 2, m.char ?? '', 'r'] as const] }),
  };
}

function Pits({ n, seeds, ends, label }: { n: number; seeds: number; ends: 'stores' | 'quan'; label: string }) {
  const step = 20;
  const width = n * step + 2 * 22;
  return (
    <svg className="dg-board" viewBox={`0 0 ${width} 46`} style={{ maxWidth: width * 2.4 }} role="img" aria-label={label}>
      <rect className="gd-wood" x="1" y="1" width={width - 2} height="44" rx={ends === 'quan' ? 22 : 9} />
      {[12, width - 12].map((x) =>
        ends === 'quan' ? (
          <circle key={x} className="gd-p-quan" cx={x} cy="23" r="6" />
        ) : (
          <ellipse key={x} className="gd-pit" cx={x} cy="23" rx="7" ry="17" />
        ),
      )}
      {ends === 'quan' && <path className="gd-line" d={`M22 3v40M${width - 22} 3v40`} />}
      {Array.from({ length: n }, (_, i) =>
        [12, 34].map((y) => (
          <g key={`${i}-${y}`}>
            <circle className="gd-pit" cx={22 + step / 2 + i * step} cy={y} r="9" />
            <text className="gd-rank" x={22 + step / 2 + i * step} y={y} textAnchor="middle" dominantBaseline="central" fontSize="9">
              {seeds}
            </text>
          </g>
        )),
      )}
    </svg>
  );
}

function CardRow({ cards }: { cards: string }) {
  return (
    <span className="dg-cards">
      {cards.split(' ').map((c, i) => {
        const suit = c.slice(-1);
        return (
          <span key={i} className={suit === 'h' || suit === 'd' ? 'dg-card dg-red' : 'dg-card'}>
            {c.slice(0, -1)}
            <span>{SUIT[suit]}</span>
          </span>
        );
      })}
    </span>
  );
}

export default function Diagrams({ diagrams, locale }: { diagrams: readonly Diagram[]; locale: Locale }) {
  return (
    <div className="dg-grid">
      {diagrams.map((d, i) => {
        const title = d.title[locale];
        return (
          <figure key={i} className={`card dg dg-is-${d.type}`}>
            <figcaption>{title}</figcaption>
            {d.type === 'board' && <Board b={d.board} label={title} />}
            {d.type === 'pits' && <Pits n={d.n} seeds={d.seeds} ends={d.ends} label={title} />}
            {d.type === 'moves' && (
              <ul className="dg-moves">
                {d.moves.map((m) => (
                  <li key={m.name.en}>
                    <Board b={moveBoard(m)} label={m.name[locale]} />
                    <span>{m.name[locale]}</span>
                  </li>
                ))}
              </ul>
            )}
            {d.type === 'cards' && (
              <dl className="dg-list">
                {d.groups.map(([label, cards]) => (
                  <div key={label.en}>
                    <dt>{label[locale]}</dt>
                    <dd>
                      <CardRow cards={cards} />
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {d.type === 'pairs' && (
              <dl className="dg-pairs">
                {d.items.map(([k, v]) => (
                  <div key={k.en}>
                    <dt>{k[locale]}</dt>
                    <dd>{v[locale]}</dd>
                  </div>
                ))}
              </dl>
            )}
          </figure>
        );
      })}
    </div>
  );
}
