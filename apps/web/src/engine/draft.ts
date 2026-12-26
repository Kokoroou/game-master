/**
 * Bàn nào vẽ được một Rule Spec bản nháp của Studio. Spec là dữ liệu không tin cậy; các bàn có sẵn lại giả định hình
 * học, tên quân và hành động của game gốc, nên chỉ dùng chúng khi spec còn giữ đúng những phần đó. Không khớp thì trả
 * `null` (giao diện báo không chơi thử được) thay vì vẽ một bàn sai. Luật vẫn do engine chạy.
 */
import { CHESS_LIKE_IDS } from './chessLike';
import { isDarkSquare } from './draughts';
import type { Move } from './EngineClient';
import { HUNT_GAME_IDS, isHuntCell, isHuntGame } from './hunt';
import { ROYAL } from './royal';
import { BOARD_GAME_IDS, SPECS, type BoardGameId } from './specs';
import type { Snapshot } from './WasmEngine';

export type DraftFamily =
  /** Bàn lưới X/O: một hành động chọn ô (tên đối số `arg`), còn lại là hành động không đối số. */
  | { kind: 'grid'; action: string; arg: string }
  /** Biến thể vẽ được trên bàn của game gốc; `params` là tham số mặc định của bản nháp. */
  | { kind: 'base'; game: BoardGameId; params: Record<string, number> };

interface Action {
  id: string;
  args?: { name: string; domain: unknown }[];
  effects?: unknown;
}
interface Spec {
  players?: { min?: number };
  parameters?: { name: string; default: number }[];
  components?: { board?: { grid?: unknown }; pieces?: { id: string }[]; setup?: { cells?: unknown }[] };
  state?: { fields?: { name: string; scope?: string }[] };
  actions?: Action[];
  chance?: unknown;
}

/** Hướng đi được đổi thành ô đích ở giao diện, nên tác dụng của nước phải giống game gốc. */
const DIRECTIONAL: readonly BoardGameId[] = ['draughts', 'co-ganh', 'breakthrough', 'fox-and-hounds', ...HUNT_GAME_IDS];
/** Chỉ dùng ô tối: thế xuất phát không được đặt quân ở ô sáng. */
const DARK_ONLY: readonly BoardGameId[] = ['draughts', 'fox-and-hounds'];

/** JSON chuẩn hoá (khoá xếp theo thứ tự) để so hai phần spec. */
function canon(v: unknown): string {
  return JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x,
  );
}

const argNames = (a: Action) => (a.args ?? []).map((x) => x.name).join(',');
const fields = (s: Spec) => (s.state?.fields ?? []).map((f) => `${f.name}:${f.scope ?? ''}`);
const pieces = (s: Spec) => (s.components?.pieces ?? []).map((p) => p.id);

function keepsShape(game: BoardGameId, draft: Spec): boolean {
  const base = SPECS[game] as unknown as Spec;
  if (canon(draft.components?.board) !== canon(base.components?.board)) return false;
  if (!pieces(draft).every((p) => pieces(base).includes(p))) return false;
  if (!fields(base).every((f) => fields(draft).includes(f))) return false;
  const actions = draft.actions ?? [];
  for (const a of actions) {
    const like = base.actions?.find((b) => b.id === a.id);
    if (!like || argNames(a) !== argNames(like)) return false;
    if (DIRECTIONAL.includes(game) && canon(a.effects) !== canon(like.effects)) return false;
  }
  if ((CHESS_LIKE_IDS as readonly string[]).includes(game) && !pieces(draft).includes(ROYAL[game]!)) return false;
  return actions.length > 0;
}

export function draftFamily(specJson: string, base: string | null): DraftFamily | null {
  let spec: Spec;
  try {
    spec = JSON.parse(specJson) as Spec;
    // Web chỉ chơi thử ván hai người, không có nút may rủi.
    if (spec.players?.min !== 2 || spec.chance) return null;
    const game = BOARD_GAME_IDS.find((g) => g === base);
    if (game && keepsShape(game, spec)) {
      const params = Object.fromEntries((spec.parameters ?? []).map((p) => [p.name, p.default]));
      return { kind: 'base', game, params };
    }
    if (!spec.components?.board?.grid || pieces(spec).length > 1) return null;
    const actions = spec.actions ?? [];
    const onCell = actions.filter((a) => a.args?.length === 1 && a.args[0]!.domain === 'cell');
    if (onCell.length !== 1 || actions.some((a) => a !== onCell[0] && a.args?.length)) return null;
    return { kind: 'grid', action: onCell[0]!.id, arg: onCell[0]!.args![0]!.name };
  } catch {
    return null;
  }
}

/**
 * State vừa dựng có nằm trong khả năng vẽ của bàn không: tham số của bản nháp có thể lớn bất thường, thế xuất phát có
 * thể đặt quân ở ô mà bàn không dùng.
 */
export function draftFits(family: DraftFamily, snap: Snapshot): boolean {
  if (family.kind === 'grid') return true;
  const { game, params } = family;
  if (DARK_ONLY.includes(game)) return snap.board.cells.every((c, i) => !c || isDarkSquare(i));
  if (isHuntGame(game)) return snap.board.cells.every((c, i) => !c || isHuntCell(game, i));
  if (game === 'reversi') return snap.board.rows === snap.board.cols && snap.board.cols <= 16;
  if (game === 'nim') return (snap.vars.arrays?.['heaps'] ?? []).every((n, i) => n <= 20 && n === params[`heap${i + 1}`]);
  if (game === 'kalah' || game === 'oware' || game === 'congkak') {
    const n = snap.vars.arrays?.['board']?.length ?? 0;
    return n >= 4 && n <= 26 && n % 2 === 0;
  }
  if (game === 'o-an-quan') return snap.vars.arrays?.['cells']?.length === 12;
  if (game === 'dots-and-boxes') {
    const { rows, cols } = params;
    return !!rows && !!cols && rows <= 10 && cols <= 10 && snap.vars.arrays?.['boxes']?.length === rows * cols;
  }
  return true;
}

/** Ô → nước đi của hành động chọn ô (bàn lưới). */
export function gridTargets(family: { action: string; arg: string }, legal: readonly Move[]): Map<number, Move> {
  return new Map(legal.filter((m) => m.action === family.action).map((m) => [Number(m.args[family.arg]), m]));
}
