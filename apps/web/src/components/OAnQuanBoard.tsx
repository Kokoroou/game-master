/**
 * Bàn Ô ăn quan: hình chữ nhật 2 × 5 ô dân, hai đầu là hai ô quan hình bán nguyệt — như bàn kẻ phấn trên sân, ở đây
 * kẻ bằng mực trên giấy. Ghế 0 (đỏ) ngồi dưới: hàng dưới là ô 1→5 từ trái sang phải, ô quan 6 ở đầu phải; hàng trên
 * là ô 7→11 từ phải sang trái, ô quan 0 ở đầu trái. Người chơi chọn ô rồi chọn hướng; mọi lựa chọn lấy từ nước hợp lệ
 * của engine (`oAnQuanTargets`).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import NearCell from './play/NearCell';
import Seeds from './play/Seeds';
import { SeatIcon, StepIcon } from './play/icons';
import Icon from './ui/Icon';
import { cellOwner, CELLS, isQuanCell, oAnQuanView, sownCells, type SowChoice } from '../engine/oAnQuan';
import type { Move } from '../engine/EngineClient';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  snap: Snapshot;
  prev: Snapshot | null;
  lastMove: Move | null;
  /** Ô bấm được → các hướng rải hợp lệ; null khi không tới lượt người chơi trên máy này. */
  targets: ReadonlyMap<number, readonly SowChoice[]> | null;
  onMove: (move: Move) => void;
  /** Bước rải đang phát: ô vừa đổi. */
  step?: { cell: number } | null;
  /** Không chạy hoạt ảnh rải cả nước (đã phát từng bước). */
  still?: boolean;
  /** Rê chuột hoặc focus vào một nước (null: rời đi). */
  onPreview?: (move: Move | null) => void;
  /** Ô hạt cuối của nước đang xem trước. */
  previewCell?: number | null;
  /** Tên hiển thị của từng ghế (bảng quân đã ăn). */
  names: readonly string[];
  /** Tên từng ghế dùng trong nhãn ARIA ("người chơi đỏ"…). */
  owners: readonly string[];
  locale?: Locale;
}

const U = 72; // cạnh ô dân
const R = U; // bán kính ô quan (bằng nửa chiều cao bàn 2U)
const PAD = 6;
const SEED_R = 3.6;
const ARROW = { left: 'M12 5l-6 5 6 5M6 10h9', right: 'M8 5l6 5-6 5M14 10H5' } as const;

/** Vị trí (cột 0..4, hàng 0 trên / 1 dưới) của ô dân `index`. */
function cellPos(index: number): { col: number; row: number } {
  return index < 6 ? { col: index - 1, row: 1 } : { col: 11 - index, row: 0 };
}

export default function OAnQuanBoard({ snap, prev, lastMove, targets, onMove, step = null, still = false, onPreview, previewCell = null, names, owners, locale = 'vi' }: Props) {
  const L = play[locale];
  const v = oAnQuanView(snap);
  const root = useRef<SVGSVGElement>(null);
    const [selected, setSelected] = useState<number | null>(null);
  const width = 2 * R + 5 * U + PAD * 2;
  const height = 2 * U + PAD * 2;
  const x0 = PAD + R; // mép trái của hàng ô dân
  const mover = prev?.current_player ?? null;

  // Bỏ chọn khi lượt đổi (nước mới, hoặc không còn tới lượt).
  const canPlay = targets !== null;
  useEffect(() => setSelected(null), [snap, canPlay]);

  const origin = lastMove && mover !== null && lastMove.action === 'sow' ? 1 + 6 * mover + Number(lastMove.args['cell']) : -1;
  const sown = step
    ? new Map([[step.cell, 0]])
    : prev && !still
      ? sownCells(oAnQuanView(prev).cells, v.cells, origin, Number(lastMove?.args['dir'] ?? 1))
      : new Map<number, number>();
  const playable = Array.from({ length: CELLS }, (_, i) => i).filter((i) => targets?.has(i));
  const choices = selected !== null ? (targets?.get(selected) ?? []) : [];

  function pick(index: number) {
    const list = targets?.get(index);
    if (!list?.length) return;
    setSelected(index);
    requestAnimationFrame(() => root.current?.parentElement?.parentElement?.querySelector<HTMLButtonElement>('.near-cell button:enabled')?.focus());
  }

  function choose(c: SowChoice) {
    const back = selected;
    setSelected(null);
    onMove(c.move);
    requestAnimationFrame(() => {
      if (back !== null) root.current?.querySelector<SVGGElement>(`[data-cell="${back}"]`)?.focus();
    });
  }

  function cancel() {
    const back = selected;
    setSelected(null);
    requestAnimationFrame(() => {
      if (back !== null) root.current?.querySelector<SVGGElement>(`[data-cell="${back}"]`)?.focus();
    });
  }

  const center = (index: number) => {
    if (index === 0) return { x: x0 - R * 0.52, y: PAD + U };
    if (index === 6) return { x: x0 + 5 * U + R * 0.52, y: PAD + U };
    const p = cellPos(index);
    return { x: x0 + (p.col + 0.5) * U, y: PAD + (p.row + 0.5) * U };
  };

  // Thứ tự duyệt bằng mũi tên: hàng trên trái→phải, hàng dưới trái→phải.
  const at = (row: number, col: number) => (row === 1 ? col + 1 : 11 - col);
  const tabCell = selected ?? playable[0] ?? 1;

  function onKey(e: KeyboardEvent<SVGGElement>, index: number) {
    const { col, row } = cellPos(index);
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowLeft': next = col > 0 ? at(row, col - 1) : null; break;
      case 'ArrowRight': next = col < 4 ? at(row, col + 1) : null; break;
      case 'ArrowUp': next = row === 1 ? at(0, col) : null; break;
      case 'ArrowDown': next = row === 0 ? at(1, col) : null; break;
      case 'Home': next = at(row, 0); break;
      case 'End': next = at(row, 4); break;
      case 'Escape': if (selected !== null) { e.preventDefault(); cancel(); } return;
      case 'Enter':
      case ' ':
        e.preventDefault();
        pick(index);
        return;
      default:
        return;
    }
    e.preventDefault();
    if (next !== null) root.current?.querySelector<SVGGElement>(`[data-cell="${next}"]`)?.focus();
  }

  const outline = `M${x0} ${PAD}H${x0 + 5 * U}A${R} ${R} 0 0 1 ${x0 + 5 * U} ${PAD + 2 * U}H${x0}A${R} ${R} 0 0 1 ${x0} ${PAD}Z`;
  const inner = [
    ...Array.from({ length: 6 }, (_, i) => `M${x0 + i * U} ${PAD}V${PAD + 2 * U}`),
    `M${x0} ${PAD + U}H${x0 + 5 * U}`,
  ].join('');

  const quanCell = (index: 0 | 6) => {
    const c = center(index);
    const dan = v.cells[index] ?? 0;
    const hasQuan = (v.quan[index] ?? 0) > 0;
    const discX = c.x;
    const discY = c.y - U * 0.3;
    return (
      <g
        key={index}
        data-cell={index}
        className={`oaq-quan${sown.has(index) ? ' is-sown' : ''}${step?.cell === index ? ' is-step' : ''}${previewCell === index ? ' is-preview' : ''}`}
        style={{ ['--d' as string]: sown.get(index) ?? 0 }}
        role="img"
        aria-label={L.oaqQuanCell(index === 0 ? 'left' : 'right', dan, hasQuan)}
      >
        <circle className="oaq-quan-bg" cx={c.x} cy={c.y} r={U * 0.45} />
        {hasQuan && <circle className="oaq-quan-disc" cx={discX} cy={discY} r={U * 0.2} />}
        <g key={`s${snap.move_count}-${dan}`} className="sow-pop">
          <Seeds n={dan} cx={c.x} cy={c.y + U * 0.22} radius={U * 0.3} seedR={SEED_R} />
        </g>
        <text className="sow-count" x={c.x} y={c.y + U * 0.78} textAnchor="middle" aria-hidden="true">
          {dan}
        </text>
      </g>
    );
  };

  const panel = (seat: 0 | 1) => (
    <p className="oaq-player" style={{ ['--seat' as string]: `var(--p${seat + 1})` }} aria-current={!snap.terminal && snap.current_player === seat ? 'true' : undefined}>
      <SeatIcon seat={seat} />
      <span className="oaq-player-name">{names[seat]}</span>
      <span className="oaq-player-stats">
        <span className="oaq-stat">{L.oaqDan(v.dan[seat])}</span>
        <span className="oaq-stat">{L.oaqQuan(v.quanWon[seat])}</span>
        {v.debt[seat] > 0 && <span className="oaq-stat oaq-debt">{L.oaqDebt(v.debt[seat])}</span>}
        {snap.terminal && <span className="oaq-stat oaq-score">{L.oaqScore(v.score[seat])}</span>}
      </span>
    </p>
  );

  return (
    <div className="oaq">
      {panel(1)}
      <div className="near-host">
      <div className="board-wrap sow-wrap">
        <svg
          ref={root}
          className="board sow-board oaq-board"
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          style={{ minWidth: 2 * 40 + 5 * 44 + PAD * 2 }}
          role="group"
          aria-label={L.oaqBoard}
        >
          <path className="sow-body" d={outline} />
          <path className="oaq-lines" d={inner} />
          {quanCell(0)}
          {quanCell(6)}
          {Array.from({ length: CELLS }, (_, i) => i)
            .filter((i) => !isQuanCell(i))
            .map((index) => {
              const o = cellOwner(index)!;
              const { col, row } = cellPos(index);
              const x = x0 + col * U;
              const y = PAD + row * U;
              const c = center(index);
              const n = v.cells[index] ?? 0;
              const can = !!targets?.get(index)?.length;
              const isSel = selected === index;
              const isOrigin = index === origin && !!prev;
              const label = `${L.oaqCell(owners[o.seat] ?? '', o.k + 1, n)}${isSel ? `, ${L.oaqSelected}` : ''}`;
              return (
                <g
                  key={index}
                  data-cell={index}
                  className={`oaq-cell${can ? ' can-sow' : ''}${isSel ? ' is-selected' : ''}${sown.has(index) ? ' is-sown' : ''}${step?.cell === index ? ' is-step' : ''}${previewCell === index ? ' is-preview' : ''}`}
                  style={{ ['--seat' as string]: `var(--p${o.seat + 1})`, ['--d' as string]: sown.get(index) ?? 0 }}
                  role="button"
                  tabIndex={index === tabCell ? 0 : -1}
                  aria-label={label}
                  aria-pressed={can ? isSel : undefined}
                  aria-disabled={can ? undefined : 'true'}
                  onClick={() => (isSel ? cancel() : pick(index))}
                  onKeyDown={(e) => onKey(e, index)}
                >
                  <rect className="oaq-cell-bg" x={x + 2} y={y + 2} width={U - 4} height={U - 4} rx="4" />
                  <g key={`s${snap.move_count}-${n}`} className="sow-pop">
                    <Seeds n={n} cx={c.x} cy={c.y - 4} radius={U * 0.32} seedR={SEED_R} />
                  </g>
                  <text className="sow-count" x={x + U - 8} y={row === 1 ? y + U - 8 : y + 17} textAnchor="end" aria-hidden="true">
                    {n}
                  </text>
                  {isOrigin && <circle className="last-move" cx={x + 9} cy={row === 1 ? y + U - 9 : y + 9} r={4} />}
                </g>
              );
            })}
        </svg>
      </div>
        {selected !== null && (
          <NearCell
            anchor={() => root.current?.querySelector(`[data-cell="${selected}"]`)}
            role="group"
            aria-label={L.oaqChooseDir(cellOwner(selected)!.k + 1)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') cancel();
            }}
          >
            {(['left', 'right'] as const).map((side) => {
              const ch = choices.find((c) => c.side === side);
              const text = L.oaqDir(side === 'left' ? L.oaqLeft : L.oaqRight);
              return (
                <button key={side} type="button" className="btn btn-primary near-btn" title={text} disabled={!ch} onClick={() => ch && choose(ch)} onPointerEnter={() => ch && onPreview?.(ch.move)} onPointerLeave={() => onPreview?.(null)} onFocus={() => ch && onPreview?.(ch.move)} onBlur={() => onPreview?.(null)}>
                  <StepIcon d={ARROW[side]} />
                  <span className="sr-only">{text}</span>
                </button>
              );
            })}
            <button type="button" className="btn near-btn" title={L.oaqCancel} onClick={cancel}>
              <Icon name="close" size={18} />
              <span className="sr-only">{L.oaqCancel}</span>
            </button>
          </NearCell>
        )}
      </div>
      {panel(0)}
    </div>
  );
}
