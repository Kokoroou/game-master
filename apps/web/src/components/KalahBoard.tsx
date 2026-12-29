/**
 * Bàn Kalah: hai hàng hố và hai kho, vẽ như hình bút mực trên giấy kẻ ô. Ghế 0 (đỏ) ngồi dưới: hàng dưới là hố của
 * ghế 0 từ trái sang phải, kho ở đầu phải; ghế 1 (xanh) ở hàng trên, hố từ phải sang trái, kho ở đầu trái — rải theo
 * chiều tăng chỉ số là ngược chiều kim đồng hồ. Hố bấm được lấy từ nước hợp lệ của engine (`kalahTargets`).
 * Oware dùng chung bàn này: hai kho là chỗ để hạt ăn được, không nằm trên vòng rải. Congkak rải theo chiều kim đồng hồ
 * nên bàn được vẽ đối xứng gương: kho của mỗi người ở bên trái họ.
 */
import { useRef, type KeyboardEvent } from 'react';
import Seeds from './play/Seeds';
import { kalahView, oppositeIndex, ownerOf, pitIndex, sownOrder, storeIndex } from '../engine/kalah';
import { owareCaptured, owareView } from '../engine/oware';
import type { Move } from '../engine/EngineClient';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  game?: 'kalah' | 'oware' | 'congkak';
  snap: Snapshot;
  /** State ngay trước nước cuối của vị trí đang xem (để làm hoạt ảnh rải hạt); null ở đầu ván. */
  prev: Snapshot | null;
  /** Nước đã đưa `prev` thành `snap`. */
  lastMove: Move | null;
  /** Hố bấm được → nước đi; null khi không tới lượt người chơi trên máy này. */
  targets: ReadonlyMap<number, Move> | null;
  onMove: (move: Move) => void;
  /** Bước rải đang phát: ô vừa đổi. */
  step?: { cell: number } | null;
  /** Không chạy hoạt ảnh rải cả nước (đã phát từng bước). */
  still?: boolean;
  /** Rê chuột hoặc focus vào một nước (null: rời đi). */
  onPreview?: (move: Move | null) => void;
  /** Ô hạt cuối của nước đang xem trước. */
  previewCell?: number | null;
  /** Tên từng ghế dùng trong nhãn ARIA ("người chơi đỏ"…). */
  owners: readonly string[];
  locale?: Locale;
}

const U = 64; // cạnh một cột
const PIT_R = U * 0.38;
const SEED_R = 3.4;
const LABEL = 22; // dải ghi số hạt phía ngoài mỗi hàng
const PAD = 6;

export default function KalahBoard({ game = 'kalah', snap, prev, lastMove, targets, onMove, step = null, still = false, onPreview, previewCell = null, owners, locale = 'vi' }: Props) {
  const L = play[locale];
  const oware = game === 'oware';
  const mirror = game === 'congkak';
  const viewOf = oware ? owareView : kalahView;
  const v = viewOf(snap);
  const { pits, board } = v;
  const root = useRef<SVGSVGElement>(null);
  const cols = pits + 2;
  const width = cols * U + PAD * 2;
  const height = 2 * U + 2 * LABEL + PAD * 2;
  const top = PAD + LABEL; // mép trên thân bàn
  const mover = prev?.current_player ?? null;
  const prevBoard = prev ? viewOf(prev).board : null;
  // Hố xuất phát của nước cuối (nước `sow` của người vừa đi).
  const origin = lastMove && mover !== null && lastMove.action === 'sow' ? pitIndex(mover, Number(lastMove.args['pit']), pits) : -1;
  const sown = step ? new Map([[step.cell, 0]]) : prevBoard && !still ? sownOrder(prevBoard, board, origin) : new Map<number, number>();
  const lastPos = prev && !step && !snap.terminal ? v.last : -1;
  // Hố vừa bị ăn hết hạt: Oware là các hố đối thủ tính ngược từ hạt cuối; Kalah là hố hạt cuối và hố đối diện.
  const capturedPits = new Set<number>();
  if (lastPos >= 0 && mover !== null) {
    const o = ownerOf(lastPos, pits);
    if (oware) owareCaptured(snap, mover).forEach((i) => capturedPits.add(i));
    else if (o.seat === mover && o.pit >= 0 && (board[lastPos] ?? 0) === 0) [lastPos, oppositeIndex(lastPos, pits)].forEach((i) => capturedPits.add(i));
  }

  /** Toạ độ tâm của ô `index` (hố hoặc kho). */
  const center = (index: number) => {
    const o = ownerOf(index, pits);
    if (o.pit < 0) return { x: PAD + ((o.seat === 0) !== mirror ? cols - 0.5 : 0.5) * U, y: top + U };
    const col = (o.seat === 0) !== mirror ? 1 + o.pit : pits - o.pit;
    return { x: PAD + (col + 0.5) * U, y: top + (o.seat === 0 ? 1.5 : 0.5) * U };
  };

  const pitList = [...Array.from({ length: pits }, (_, p) => pitIndex(1, pits - 1 - p, pits)), ...Array.from({ length: pits }, (_, p) => pitIndex(0, p, pits))];
  const tabIndexOf = (() => {
    const playable = pitList.filter((i) => targets?.has(i));
    return playable[0] ?? pitIndex(0, 0, pits);
  })();

  function focusPit(index: number) {
    root.current?.querySelector<SVGGElement>(`[data-pit="${index}"]`)?.focus();
  }

  function onKey(e: KeyboardEvent<SVGGElement>, index: number) {
    const o = ownerOf(index, pits);
    const flip = (n: number) => (mirror ? pits - 1 - n : n);
    const col = flip(o.seat === 0 ? o.pit : pits - 1 - o.pit); // cột trên màn hình, 0..pits-1
    const row = o.seat === 0 ? 1 : 0;
    const at = (r: number, c: number) => (r === 1 ? pitIndex(0, flip(c), pits) : pitIndex(1, pits - 1 - flip(c), pits));
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowLeft': next = col > 0 ? at(row, col - 1) : null; break;
      case 'ArrowRight': next = col < pits - 1 ? at(row, col + 1) : null; break;
      case 'ArrowUp': next = row === 1 ? at(0, col) : null; break;
      case 'ArrowDown': next = row === 0 ? at(1, col) : null; break;
      case 'Home': next = at(row, 0); break;
      case 'End': next = at(row, pits - 1); break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const m = targets?.get(index);
        if (m) onMove(m);
        return;
      }
      default:
        return;
    }
    e.preventDefault();
    if (next !== null) focusPit(next);
  }

  const countLabel = (index: number) => {
    const c = center(index);
    const o = ownerOf(index, pits);
    const y = o.seat === 0 ? top + 2 * U + LABEL * 0.72 : top - LABEL * 0.32;
    return (
      <text className="sow-count" x={c.x} y={y} textAnchor="middle" aria-hidden="true">
        {board[index] ?? 0}
      </text>
    );
  };

  const store = (seat: number) => {
    const index = storeIndex(seat, pits);
    const c = center(index);
    const n = board[index] ?? 0;
    const w = U * 0.72;
    const h = 2 * U - 16;
    return (
      <g
        key={`store-${seat}`}
        className={`sow-store${sown.has(index) ? ' is-sown' : ''}${previewCell === index ? ' is-preview' : ''}`}
        style={{ ['--seat' as string]: `var(--p${seat + 1})`, ['--d' as string]: sown.get(index) ?? 0 }}
        role="img"
        aria-label={(oware ? L.owareStore : L.kalahStore)(owners[seat] ?? '', n)}
      >
        <rect className="sow-store-body" x={c.x - w / 2} y={c.y - h / 2} width={w} height={h} rx={w / 2} />
        <g key={`s${snap.move_count}-${n}`} className="sow-pop">
          <Seeds n={n} cx={c.x} cy={c.y} radius={w / 2 - 2} seedR={SEED_R * 0.8} className="seed seed-faint" />
        </g>
        <text className="sow-store-count" x={c.x} y={c.y + 4} textAnchor="middle" aria-hidden="true">
          {n}
        </text>
        <text className="sow-store-label" x={c.x} y={c.y + 24} textAnchor="middle" aria-hidden="true">
          {oware ? L.owareStoreShort : L.kalahStoreShort}
        </text>
      </g>
    );
  };

  return (
    <div className="board-wrap sow-wrap">
      <svg
        ref={root}
        className="board sow-board kalah"
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        style={{ minWidth: cols * (mirror ? 36 : 40) + PAD * 2 }}
        role="group"
        aria-label={(oware ? L.owareBoard : mirror ? L.congkakBoard : L.kalahBoard)(pits)}
      >
        <rect className="sow-body" x={PAD} y={top} width={cols * U} height={2 * U} rx={U * 0.5} />
        <path className="sow-row-line p2-line" d={`M${PAD + U} ${top + 3}H${PAD + (cols - 1) * U}`} style={{ ['--seat' as string]: 'var(--p2)' }} />
        <path className="sow-row-line p1-line" d={`M${PAD + U} ${top + 2 * U - 3}H${PAD + (cols - 1) * U}`} style={{ ['--seat' as string]: 'var(--p1)' }} />
        {store(1)}
        {store(0)}
        {pitList.map((index) => {
          const c = center(index);
          const o = ownerOf(index, pits);
          const n = board[index] ?? 0;
          const move = targets?.get(index);
          const isLast = index === lastPos;
          const isCaptured = capturedPits.has(index);
          const notes = [move ? L.kalahSow : '', isLast ? L.kalahLast : ''].filter(Boolean);
          const label = `${L.kalahPit(owners[o.seat] ?? '', o.pit + 1, n)}${notes.length ? `, ${notes.join(', ')}` : ''}`;
          return (
            <g
              key={index}
              data-pit={index}
              className={`sow-pit${move ? ' can-sow' : ''}${sown.has(index) ? ' is-sown' : ''}${step?.cell === index ? ' is-step' : ''}${previewCell === index ? ' is-preview' : ''}${isCaptured ? ' is-captured' : ''}`}
              style={{ ['--seat' as string]: `var(--p${o.seat + 1})`, ['--d' as string]: sown.get(index) ?? 0 }}
              role="button"
              tabIndex={index === tabIndexOf ? 0 : -1}
              aria-label={label}
              aria-disabled={move ? undefined : 'true'}
              onClick={() => move && onMove(move)}
              onKeyDown={(e) => onKey(e, index)}
              onPointerEnter={() => move && onPreview?.(move)}
              onPointerLeave={() => onPreview?.(null)}
              onFocus={() => move && onPreview?.(move)}
              onBlur={() => onPreview?.(null)}
            >
              <circle className="sow-hit" cx={c.x} cy={c.y} r={U / 2 - 1} />
              <circle className="sow-pit-body" cx={c.x} cy={c.y} r={PIT_R} />
              <g key={`s${snap.move_count}-${n}`} className="sow-pop">
                <Seeds n={n} cx={c.x} cy={c.y} radius={PIT_R - 3} seedR={SEED_R} />
              </g>
              {isLast && <circle className="last-move" cx={c.x + PIT_R * 0.78} cy={c.y - PIT_R * 0.78} r={4} />}
              {countLabel(index)}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
