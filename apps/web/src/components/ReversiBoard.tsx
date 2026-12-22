/**
 * Bàn Cờ lật: lưới ô ly, quân hai mặt. Sau mỗi nước, quân bị kẹp lật lan dần từ quân vừa đặt. Ô đặt được và nước bỏ
 * lượt lấy từ nước hợp lệ của engine (`reversiTargets`); khi phải bỏ lượt thì hiện nút bấm ngay dưới bàn.
 */
import { useEffect, useRef, type KeyboardEvent } from 'react';
import Disc from './play/Disc';
import GridMarks from './play/GridMarks';
import type { Move } from '../engine/EngineClient';
import { cellText } from '../engine/mnk';
import { flippedCells, gridDistance, reversiView, type ReversiTargets } from '../engine/reversi';
import { sideName, sideOf } from '../engine/sides';
import { capitalize } from '../engine/ludo';
import type { Snapshot } from '../engine/WasmEngine';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

interface Props {
  snap: Snapshot;
  /** Trạng thái ngay trước nước cuối, để vẽ các quân vừa lật; null ở đầu ván. */
  prev: Snapshot | null;
  lastMove: Move | null;
  targets: ReversiTargets | null;
  onMove: (move: Move) => void;
  /** Tên người đang tới lượt ("người chơi đen"), dùng trong lời nhắc bỏ lượt. */
  who: string;
  locale?: Locale;
}

const PAD = 24;
const EDGE = 4;
const side = (seat: number) => sideOf('reversi', seat)!;

export default function ReversiBoard({ snap, prev, lastMove, targets, onMove, who, locale = 'vi' }: Props) {
  const L = play[locale];
  const v = reversiView(snap);
  const n = v.size;
  const S = Math.floor(528 / n);
  const R = S * 0.4;
  const total = n * S + PAD + EDGE;
  const root = useRef<SVGSVGElement>(null);
  const passBtn = useRef<HTMLButtonElement>(null);
  const last = lastMove?.action === 'place' ? Number(lastMove.args['cell']) : null;
  const flipped = new Set(prev && last !== null ? flippedCells(prev, snap) : []);
  const seat = snap.current_player ?? 0;
  const pass = targets?.pass ?? null;
  const tabCell = last ?? targets?.place.keys().next().value ?? 0;
  const at = (cell: number) => ({ x: PAD + ((cell % n) + 0.5) * S, y: PAD + (Math.floor(cell / n) + 0.5) * S });

  // Phải bỏ lượt mà người chơi đang dùng bàn phím trên bàn: đưa focus tới nút bỏ lượt.
  useEffect(() => {
    if (pass && root.current?.contains(document.activeElement)) passBtn.current?.focus();
  }, [pass]);

  function focusCell(cell: number) {
    root.current?.querySelector<SVGGElement>(`[data-cell="${cell}"]`)?.focus();
  }

  function onPass() {
    if (!pass) return;
    focusCell(tabCell);
    onMove(pass);
  }

  function onKey(e: KeyboardEvent<SVGGElement>, cell: number) {
    let r = Math.floor(cell / n);
    let c = cell % n;
    switch (e.key) {
      case 'ArrowUp': r--; break;
      case 'ArrowDown': r++; break;
      case 'ArrowLeft': c--; break;
      case 'ArrowRight': c++; break;
      case 'Home': c = 0; break;
      case 'End': c = n - 1; break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const m = targets?.place.get(cell);
        if (m) onMove(m);
        return;
      }
      default:
        return;
    }
    e.preventDefault();
    if (r >= 0 && r < n && c >= 0 && c < n) focusCell(r * n + c);
  }

  return (
    <div className="rv">
      <div className="board-wrap sow-wrap">
        <svg
          ref={root}
          className="board pc-board"
          viewBox={`0 0 ${total} ${total}`}
          width={total}
          style={{ minWidth: Math.min(total, n * 32) }}
          role="group"
          aria-label={L.reversiBoard(n)}
        >
          <g aria-hidden="true">
            <rect className="board-paper" x={PAD} y={PAD} width={n * S} height={n * S} />
            <path className="rv-grid" d={Array.from({ length: n - 1 }, (_, i) => `M${PAD} ${PAD + (i + 1) * S}h${n * S}M${PAD + (i + 1) * S} ${PAD}v${n * S}`).join('')} />
            <rect className="board-frame" x={PAD} y={PAD} width={n * S} height={n * S} />
          </g>
          <GridMarks n={n} size={S} pad={PAD} />
          <g aria-hidden="true">
            {v.owners.map((owner, i) => {
              if (owner < 0) return null;
              const p = at(i);
              const turned = flipped.has(i);
              const fresh = turned || i === last;
              return (
                <g
                  key={fresh ? `${i}-${snap.move_count}` : i}
                  className={turned ? 'rv-turned' : i === last ? 'pc-drop' : undefined}
                  style={turned ? { ['--d' as string]: gridDistance(last!, i, n) } : undefined}
                >
                  {turned && (
                    <g className="rv-back">
                      <Disc side={side(1 - owner)} cx={p.x} cy={p.y} r={R} />
                    </g>
                  )}
                  <g className="rv-face">
                    <Disc side={side(owner)} cx={p.x} cy={p.y} r={R} />
                  </g>
                  {i === last && <circle className="pc-last" cx={p.x + S * 0.36} cy={p.y - S * 0.36} r={S * 0.085} />}
                </g>
              );
            })}
          </g>
          {v.owners.map((owner, i) => {
            const p = at(i);
            const move = targets?.place.get(i);
            const label = [
              capitalize(cellText(i, n, locale)),
              owner < 0 ? L.pieceEmpty : L.pieceOf(sideName(side(owner), locale)),
              i === last ? L.pieceLast : '',
              move ? L.pieceCanPlace : '',
            ];
            return (
              <g
                key={i}
                data-cell={i}
                className={`pc-cell${move ? ' is-active' : ''}`}
                role="button"
                tabIndex={i === tabCell ? 0 : -1}
                aria-label={label.filter(Boolean).join(', ')}
                aria-disabled={move ? undefined : 'true'}
                onClick={() => move && onMove(move)}
                onKeyDown={(e) => onKey(e, i)}
              >
                <rect className="pc-hit" x={p.x - S / 2 + 1.5} y={p.y - S / 2 + 1.5} width={S - 3} height={S - 3} />
                {move && <Disc side={side(seat)} cx={p.x} cy={p.y} r={R} className="pc-ghost" />}
                {move && <circle className="pc-goal" cx={p.x} cy={p.y} r={S * 0.1} />}
              </g>
            );
          })}
        </svg>
      </div>
      {pass && (
        <div className="rv-pass">
          <p>{capitalize(L.reversiMustPass(who))}.</p>
          <button ref={passBtn} type="button" className="btn btn-primary" onClick={onPass}>{L.reversiPass}</button>
        </div>
      )}
    </div>
  );
}
