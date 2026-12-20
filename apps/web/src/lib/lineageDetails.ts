// Nội dung chi tiết cho sơ đồ phả hệ: tóm tắt luật của từng game, điểm khác nhau trên từng cạnh, và mô tả
// hình đại diện. Tất cả tính lúc build từ dữ liệu trong `games/` (spec, spec-diff, ref), rồi truyền cho island
// React dưới dạng JSON. Chỉ đọc dữ liệu, không chạy luật.

import { childrenOf, parentsOf, type EdgeKind, type Lineage, type LineageNode } from './lineage';

// ---------- Kiểu dữ liệu đầu vào (phần cần dùng của spec/diff/ref) ----------

type Json = unknown;

export interface SpecParam {
  name: string;
  description: string;
  default: number;
  min: number;
  max: number;
}

export interface SpecDoc {
  id: string;
  name: string;
  description?: string;
  players?: { min: number; max: number };
  parameters?: SpecParam[];
  presets?: Record<string, { description?: string; params?: Record<string, number> }>;
  components?: Record<string, Json>;
  termination?: Json;
  lineage?: { variant_of?: string; combines?: string[]; relation_note?: string };
  [key: string]: Json;
}

export interface DiffOp {
  op: 'add' | 'remove' | 'replace' | 'test' | string;
  path: string;
  value?: Json;
}

export interface DiffDoc {
  id: string;
  name: string;
  description?: string;
  base: string;
  relation_note?: string;
  ops: DiffOp[];
}

export interface RefDoc {
  variant: string;
  rule_text?: string;
}

export interface GuideInfo {
  id: string;
  title: string;
  summary: string;
}

export interface DetailSources {
  /** Spec theo id. */
  specs: Record<string, SpecDoc>;
  /** Spec-diff theo id biến thể. */
  diffs: Record<string, DiffDoc>;
  /** Mô tả bằng lời (file `.ref.json`) theo id biến thể. */
  refs: Record<string, RefDoc>;
  /** Các game có trang hướng dẫn `/guide/<id>`. */
  guides: GuideInfo[];
  /** Các game chơi được ở `/play?game=<id>`. */
  playable: string[];
}

// ---------- Kiểu dữ liệu đầu ra (truyền cho island) ----------

export type ThumbMark =
  | 'gravity'
  | 'center'
  | 'exact'
  | 'misere'
  | 'nodiag'
  | 'one-home'
  | 'no-capture'
  | 'retreat'
  | 'calm'
  | 'catchup'
  | 'cowrie';

/** Mô tả hình đại diện; island vẽ SVG từ đây. `family`: vẽ kiểu họ game (đơn sắc, xếp chồng). */
export type Thumb =
  | { kind: 'grid'; rows: number; cols: number; line: number; mark?: ThumbMark; family?: boolean }
  | { kind: 'race'; seats: number; pieces: number; mark?: ThumbMark; family?: boolean }
  | { kind: 'dice'; badge?: number; mark?: ThumbMark; family?: boolean }
  | { kind: 'none' };

export interface Fact {
  label: string;
  value: string;
}

export interface ParamRow {
  label: string;
  value: string;
  /** Giá trị khác mặc định của game gốc. */
  changed?: boolean;
}

export interface Link {
  href: string;
  label: string;
}

export interface NodeDetail {
  id: string;
  name: string;
  kind: string;
  /** Tóm tắt ngắn (lấy từ trang hướng dẫn nếu có). */
  summary?: string;
  /** Luật tóm tắt (từ spec/diff/preset). */
  description?: string;
  /** Luật biến thể diễn đạt bằng lời (`rule_text`). */
  ruleText?: string;
  /** Quan hệ với game cha. */
  note?: string;
  facts: Fact[];
  params: ParamRow[];
  paramsTitle?: string;
  presets: string[];
  /** Các thay đổi so với game cha (biến thể cấu trúc). */
  changes: string[];
  links: Link[];
  thumb: Thumb;
}

export interface ParamDiff {
  label: string;
  parent: string;
  child: string;
}

export interface EdgeDetail {
  key: string;
  from: string;
  to: string;
  fromName: string;
  toName: string;
  kind: EdgeKind;
  /** Nhãn kiểu quan hệ, ví dụ "Biến thể luật của". */
  relation: string;
  note?: string;
  changes: string[];
  params: ParamDiff[];
  ruleText?: string;
  /** Câu thay thế khi không có khác biệt nào để liệt kê. */
  empty?: string;
}

export const edgeKey = (e: { from: string; to: string; kind: EdgeKind }) => `${e.from}>${e.to}>${e.kind}`;

// ---------- Tiện ích JSON ----------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Tách JSON Pointer (RFC 6901) có mở rộng `@id`: chọn phần tử mảng có `id` hoặc `name` bằng giá trị đó. */
export function pointerSegments(path: string): string[] {
  if (path === '' || path === '/') return [];
  return path
    .replace(/^\//, '')
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function step(v: Json, seg: string): Json {
  if (Array.isArray(v)) {
    if (seg.startsWith('@')) {
      const key = seg.slice(1);
      return v.find((x) => isRecord(x) && (x.id === key || x.name === key));
    }
    return /^\d+$/.test(seg) ? v[Number(seg)] : undefined;
  }
  return isRecord(v) ? v[seg] : undefined;
}

export function resolvePointer(doc: Json, segs: string[]): Json {
  let v = doc;
  for (const s of segs) {
    v = step(v, s);
    if (v === undefined) return undefined;
  }
  return v;
}

/** Áp một phép add/replace/remove lên bản sao `doc` tại `segs` (tương đối). Trả bản sao mới. */
function applyOp(doc: Json, segs: string[], op: string, value: Json): Json {
  if (segs.length === 0) return op === 'remove' ? undefined : value;
  const copy: Json = Array.isArray(doc) ? [...doc] : isRecord(doc) ? { ...doc } : {};
  const [head, ...rest] = segs as [string, ...string[]];
  if (Array.isArray(copy)) {
    let i = head === '-' ? copy.length : head.startsWith('@') ? copy.findIndex((x) => isRecord(x) && (x.id === head.slice(1) || x.name === head.slice(1))) : Number(head);
    if (i < 0) i = copy.length;
    if (rest.length === 0) {
      if (op === 'add') copy.splice(i, 0, value);
      else if (op === 'remove') copy.splice(i, 1);
      else copy[i] = value;
    } else copy[i] = applyOp(copy[i], rest, op, value);
    return copy;
  }
  const rec = copy as Record<string, Json>;
  if (rest.length === 0) {
    if (op === 'remove') delete rec[head];
    else rec[head] = value;
  } else rec[head] = applyOp(rec[head], rest, op, value);
  return rec;
}

/** Giá trị của tham số: số giữ nguyên, `{param: tên}` tra trong `params`. */
function resolveNum(v: Json, params: Record<string, number>): number | undefined {
  if (typeof v === 'number') return v;
  if (isRecord(v) && typeof v.param === 'string') return params[v.param];
  return undefined;
}

/** Tìm (theo chiều sâu, thứ tự khoá) đối tượng đầu tiên có khoá `key`. */
function findDeep(v: Json, key: string): Record<string, Json> | undefined {
  if (Array.isArray(v)) {
    for (const x of v) {
      const f = findDeep(x, key);
      if (f) return f;
    }
  } else if (isRecord(v)) {
    if (key in v) return v;
    for (const k of Object.keys(v)) {
      const f = findDeep(v[k], key);
      if (f) return f;
    }
  }
  return undefined;
}

// ---------- Diễn đạt biểu thức và hiệu ứng bằng lời ----------

const TOKENS: Record<string, string> = {
  move_count: 'số nước đã đi',
  players: 'số người chơi',
  last_cell: 'ô vừa đặt',
  last_mover: 'người vừa đi',
  current: 'người đến lượt',
  each: 'mỗi người',
};

const CMP: Record<string, string> = { lt: '<', le: '≤', gt: '>', ge: '≥', eq: '=', ne: '≠' };
const ARITH: Record<string, string> = { add: ' + ', sub: ' − ', mul: ' × ', div: ' ÷ ' };

/** Diễn đạt một biểu thức của Rule Spec thành chuỗi ngắn dễ đọc (dùng ký hiệu toán học). */
export function describeExpr(v: Json, spec?: SpecDoc, nested = false, arith = false): string {
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'có' : 'không';
  if (typeof v === 'string') return TOKENS[v] ?? v;
  if (Array.isArray(v)) return v.map((x) => describeExpr(x, spec, nested)).join(', ');
  if (!isRecord(v)) return '…';
  const [key] = Object.keys(v);
  const body = key === undefined ? undefined : v[key];
  switch (key) {
    case 'param': {
      // Trong phép tính dùng tên ngắn (m × n); đứng riêng thì dùng mô tả của tham số.
      const p = arith ? undefined : spec?.parameters?.find((x) => x.name === body);
      return p ? paramLabel(p).toLowerCase() : String(body);
    }
    case 'var':
    case 'arg':
      return String(body);
    case 'add':
    case 'sub':
    case 'mul':
    case 'div': {
      const s = (Array.isArray(body) ? body : [body]).map((x) => describeExpr(x, spec, true, true)).join(ARITH[key]);
      return nested ? `(${s})` : s;
    }
    case 'max':
    case 'min':
      return `${key}(${describeExpr(body, spec, false, true)})`;
    case 'compare': {
      const c = isRecord(body) ? body : {};
      return `${describeExpr(c.left, spec)} ${CMP[String(c.op)] ?? String(c.op)} ${describeExpr(c.right, spec)}`;
    }
    case 'any':
    case 'all': {
      const parts = (Array.isArray(body) ? body : []).map((x) => describeExpr(x, spec, true));
      const s = parts.join(key === 'any' ? ' hoặc ' : ' và ');
      return nested && parts.length > 1 ? `(${s})` : s;
    }
    case 'not': {
      if (isRecord(body) && 'cell_empty' in body) return `ô ${describeExpr(body.cell_empty, spec, true)} đã có quân`;
      return `không phải (${describeExpr(body, spec)})`;
    }
    case 'cell_empty':
      return `ô ${describeExpr(body, spec, true)} trống`;
    case 'line': {
      const l = isRecord(body) ? body : {};
      const len = describeExpr(l.length, spec, true, true);
      const exact = l.exact === true;
      return `${describeExpr(l.owner, spec)} có ${exact ? 'đúng ' : ''}${len} quân liền nhau${exact ? ' (dài hơn không tính)' : ''}`;
    }
    case 'count_pieces': {
      const c = isRecord(body) ? body : {};
      const piece = pieceName(spec, c.kind);
      const progress = typeof c.min_progress === 'number' ? ` đã đi ít nhất ${c.min_progress} bước` : '';
      return `số ${piece} của ${describeExpr(c.owner, spec)}${progress}`;
    }
    default:
      return key ?? '…';
  }
}

function pieceName(spec: SpecDoc | undefined, id: Json): string {
  const pieces = spec?.components?.pieces;
  if (Array.isArray(pieces)) {
    const p = pieces.find((x) => isRecord(x) && x.id === id);
    if (isRecord(p) && typeof p.description === 'string') {
      const name = p.description.split(/[;(]/)[0]!.trim();
      return name.charAt(0).toLowerCase() + name.slice(1);
    }
  }
  return String(id);
}

const EFFECT_NAMES: [string, string][] = [
  ['capture', 'hiệu ứng đá quân'],
  ['place', 'hiệu ứng đặt quân'],
  ['move_piece', 'hiệu ứng đi quân'],
  ['chance', 'bước tung xúc xắc'],
];

/** Gọi tên ngắn một hiệu ứng (dùng khi bỏ hiệu ứng). */
function effectName(e: Json, spec?: SpecDoc): string {
  for (const [k, name] of EFFECT_NAMES) if (findDeep(e, k)) return name;
  return `hiệu ứng “${describeEffect(e, spec)}”`;
}

/** Diễn đạt một hiệu ứng thành câu ngắn. */
export function describeEffect(e: Json, spec?: SpecDoc): string {
  if (e === 'end_turn') return 'kết thúc lượt';
  if (typeof e === 'string') return e;
  if (!isRecord(e)) return '…';
  const [key] = Object.keys(e);
  const body = key === undefined ? undefined : e[key];
  const b = isRecord(body) ? body : {};
  const who = (p: Json) => (p === undefined ? '' : ` của ${describeExpr(p, spec)}`);
  switch (key) {
    case 'if': {
      const then = Array.isArray(b.then) ? b.then.map((x) => describeEffect(x, spec)).join(', ') : '';
      return `nếu ${describeExpr(b.cond, spec)} thì ${then}`;
    }
    case 'add_var':
      return `cộng ${describeExpr(b.value, spec)} vào ${String(b.var)}${who(b.player)}`;
    case 'set_var':
      return `đặt ${String(b.var)}${who(b.player)} = ${describeExpr(b.value, spec)}`;
    case 'for_each_player':
      return `với mỗi người: ${(Array.isArray(body) ? body : []).map((x) => describeEffect(x, spec)).join(', ')}`;
    case 'capture':
      return 'đá quân đối phương';
    case 'place':
      return 'đặt quân';
    case 'move_piece':
      return 'đi quân';
    default:
      return key ?? '…';
  }
}

function outcomeText(v: Json): string {
  if (v === 'draw') return 'hoà';
  if (isRecord(v) && 'winner' in v) {
    if (v.winner === 'last_mover') return 'người vừa đi thắng';
    if (v.winner === 'current') return 'người đến lượt (đối thủ của người vừa đi) thắng';
    return `${describeExpr(v.winner)} thắng`;
  }
  return describeExpr(v);
}

const DIRECTION_LABELS: Record<string, string> = {
  '0,1': 'ngang',
  '1,0': 'dọc',
  '1,1': 'chéo xuống phải (↘)',
  '1,-1': 'chéo xuống trái (↙)',
};

const ANCHORS = new Set(['cond', 'when', 'precondition']);

/**
 * Dịch các phép của một spec-diff thành câu tiếng Việt. Phép `test` (chỉ để kiểm) được bỏ qua. Câu tra tên
 * hành động, hướng, quân… trong spec gốc để dễ hiểu; phép lạ dùng câu chung "Thêm/Bỏ/Đổi <đường dẫn>".
 */
export function describeDiff(diff: DiffDoc, base: SpecDoc | undefined): string[] {
  const out: string[] = [];
  const addedActions = new Map<string, string>();
  for (const o of diff.ops) {
    if (o.op === 'add' && o.path === '/actions/-' && isRecord(o.value) && typeof o.value.id === 'string') {
      addedActions.set(o.value.id, typeof o.value.description === 'string' ? o.value.description : o.value.id);
    }
  }
  const actionLabel = (id: string) => {
    const a = resolvePointer(base, ['actions', `@${id}`]);
    const desc = isRecord(a) && typeof a.description === 'string' ? a.description : addedActions.get(id);
    return `hành động “${desc ?? id}”`;
  };
  const verb: Record<string, string> = { add: 'Thêm', remove: 'Bỏ', replace: 'Đổi' };

  for (const o of diff.ops) {
    if (o.op === 'test') continue;
    const segs = pointerSegments(o.path);
    const old = resolvePointer(base, segs);
    const sentence = ((): string | undefined => {
      const [s0, s1, s2, s3] = segs;
      // Trước/sau của biểu thức chứa chỗ bị đổi (điều kiện, điều kiện kết thúc…).
      const beforeAfter = (): [string, string] | undefined => {
        let i = -1;
        segs.forEach((s, j) => {
          if (ANCHORS.has(s)) i = j;
        });
        if (i < 0 || o.op === 'remove') return undefined;
        const anchor = segs.slice(0, i + 1);
        const before = resolvePointer(base, anchor);
        if (before === undefined) return undefined;
        const after = applyOp(before, segs.slice(i + 1), o.op, o.value);
        return [describeExpr(before, base), describeExpr(after, base)];
      };

      if (s0 === 'actions') {
        if (s1 === '-' && o.op === 'add' && isRecord(o.value)) {
          return `Thêm hành động mới: “${String(o.value.description ?? o.value.id)}”.`;
        }
        if (s1?.startsWith('@')) {
          const a = actionLabel(s1.slice(1));
          if (s2 === 'precondition') {
            if (o.op === 'add' && (s3 === '-' || segs.length === 4)) return `Thêm điều kiện cho ${a}: chỉ được đi khi ${describeExpr(o.value, base)}.`;
            if (o.op === 'remove') return `Bỏ một điều kiện của ${a}.`;
            const ba = beforeAfter();
            if (ba) return `Đổi điều kiện của ${a}: “${ba[0]}” thành “${ba[1]}”.`;
          }
          if (s2 === 'effects') {
            if (o.op === 'remove' && segs.length === 4) return `Bỏ ${effectName(old, base)} khỏi ${a}.`;
            if (o.op === 'add' && segs.length === 4) {
              return `Thêm vào ${a}${s3 === '0' ? ' (làm trước tiên)' : ''}: ${describeEffect(o.value, base)}.`;
            }
            if (segs.length === 4) return `Đổi một hiệu ứng của ${a}: ${describeEffect(o.value, base)}.`;
          }
        }
      }
      if (s0 === 'turn' && s1 === 'phases' && s3 === 'actions' && o.op === 'add' && typeof o.value === 'string') {
        return `Cho phép ${actionLabel(o.value)} ở bước “${s2?.replace(/^@/, '')}” của lượt.`;
      }
      if (s0 === 'termination' && s1 === 'rules' && s2 !== undefined) {
        const rules = resolvePointer(base, ['termination', 'rules']);
        const count = Array.isArray(rules) ? rules.length : 1;
        const name = count > 1 ? `điều kiện kết thúc ván thứ ${Number(s2) + 1}` : 'điều kiện kết thúc ván';
        if (segs.at(-1) === 'outcome' && o.op === 'replace') {
          return `Đổi kết quả của ${name}: “${outcomeText(old)}” thành “${outcomeText(o.value)}”.`;
        }
        const ba = beforeAfter();
        if (ba) return `Đổi ${name}: “${ba[0]}” thành “${ba[1]}”.`;
      }
      if (s0 === 'components' && segs.includes('directions') && o.op === 'remove' && isRecord(old)) {
        const label = DIRECTION_LABELS[`${String(old.dr)},${String(old.dc)}`] ?? String(old.name);
        return `Bỏ hướng ${label}: chuỗi quân theo hướng này không còn được tính.`;
      }
      if (s0 === 'presets' && s1 !== undefined && o.op === 'add' && isRecord(o.value)) {
        return `Thêm cấu hình dựng sẵn: “${String(o.value.description ?? s1)}”.`;
      }
      if (s0 === 'chance' && s1?.startsWith('@') && s2 === 'then' && s3 !== undefined) {
        const branch = resolvePointer(base, segs.slice(0, 4));
        const cond = isRecord(branch) && isRecord(branch.if) ? branch.if.cond : undefined;
        const where = `sau khi tung xúc xắc (${s1.slice(1)})`;
        if (o.op === 'remove' && segs.length === 4) {
          return cond !== undefined ? `Bỏ nhánh “khi ${describeExpr(cond, base)}” ${where}.` : `Bỏ một nhánh ${where}.`;
        }
        const ba = beforeAfter();
        if (ba) return `Đổi điều kiện một nhánh ${where}: “${ba[0]}” thành “${ba[1]}”.`;
      }
      return undefined;
    })();
    out.push(sentence ?? `${verb[o.op] ?? o.op} ${o.path}${o.value !== undefined && o.op !== 'remove' ? `: ${describeExpr(o.value, base)}` : ''}.`);
  }
  return out;
}

// ---------- Tham số ----------

function defaults(spec: SpecDoc): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of spec.parameters ?? []) out[p.name] = p.default;
  return out;
}

/** Tham số hiệu lực của preset: mặc định ← giá trị của preset. */
export function presetParams(spec: SpecDoc, preset: string): Record<string, number> {
  return { ...defaults(spec), ...(spec.presets?.[preset]?.params ?? {}) };
}

/** Các tham số preset đổi so với mặc định của spec, theo thứ tự khai báo tham số. */
export function describePresetChanges(spec: SpecDoc, preset: string): ParamDiff[] {
  const eff = presetParams(spec, preset);
  return (spec.parameters ?? [])
    .filter((p) => eff[p.name] !== p.default)
    .map((p) => ({ label: paramLabel(p), parent: formatParam(p, p.default), child: formatParam(p, eff[p.name]!) }));
}

/**
 * Nhãn tham số: mô tả trong spec, bỏ tiền tố "1: " của tham số dạng cờ và phần giải thích giá trị 0 sau dấu ";".
 */
export function paramLabel(p: SpecParam): string {
  if (p.min === 0 && p.max === 1) {
    const s = p.description.replace(/^1:\s*/, '').split(';')[0]!.trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  return p.description;
}

/** Tham số dạng cờ 0/1 hiển thị "Có/Không"; còn lại hiển thị số. */
function formatParam(p: SpecParam, v: number): string {
  if (p.min === 0 && p.max === 1) return v === 1 ? 'Có' : 'Không';
  return String(v);
}

function paramRows(spec: SpecDoc, values: Record<string, number>): ParamRow[] {
  return (spec.parameters ?? []).map((p) => {
    const v = values[p.name] ?? p.default;
    const range = p.min === 0 && p.max === 1 ? '' : ` (${p.min}–${p.max})`;
    const row: ParamRow = { label: paramLabel(p), value: `${formatParam(p, v)}${range}` };
    if (v !== p.default) row.changed = true;
    return row;
  });
}

// ---------- Hình đại diện ----------

/**
 * Dấu hiệu riêng của biến thể và họ game trên hình đại diện. Phần còn lại của hình (kiểu bàn, cỡ bàn, số
 * người, số quân, ngưỡng thắng) sinh từ spec.
 */
export const THUMB_MARKS: Record<string, ThumbMark> = {
  'mnk-gravity': 'gravity',
  'mnk-center-first': 'center',
  'mnk-exact': 'exact',
  'mnk-misere': 'misere',
  'mnk-no-diagonal': 'nodiag',
  'ludo-first-home': 'one-home',
  'ludo-no-capture': 'no-capture',
  'ludo-retreat': 'retreat',
  'harvest-calm': 'calm',
  'harvest-catchup': 'catchup',
  pachisi: 'cowrie',
};

/** Hình đại diện sinh từ spec và bộ tham số. */
export function thumbFromSpec(spec: SpecDoc, params: Record<string, number>): Thumb {
  const board = spec.components?.board;
  const grid = isRecord(board) && isRecord(board.grid) ? board.grid : undefined;
  if (grid) {
    const rows = resolveNum(grid.rows, params) ?? 3;
    const cols = resolveNum(grid.cols, params) ?? 3;
    const line = findDeep(spec.termination, 'line');
    const len = line && isRecord(line.line) ? resolveNum(line.line.length, params) : undefined;
    return { kind: 'grid', rows, cols, line: Math.min(len ?? 3, rows, cols) };
  }
  const graph = isRecord(board) && isRecord(board.graph) ? board.graph : undefined;
  const tracks = graph && Array.isArray(graph.tracks) ? graph.tracks : [];
  const firstTrack = tracks[0];
  if (isRecord(firstTrack) && Array.isArray(firstTrack.per_seat)) {
    const pieces = spec.components?.pieces;
    const p0 = Array.isArray(pieces) ? pieces[0] : undefined;
    const n = isRecord(p0) ? resolveNum(p0.per_player, params) : undefined;
    return { kind: 'race', seats: firstTrack.per_seat.length, pieces: n ?? 4 };
  }
  if (Array.isArray(spec.components?.dice)) {
    const t = findDeep(spec.termination, 'compare');
    const right = t && isRecord(t.compare) ? t.compare.right : undefined;
    const badge = isRecord(right) && 'param' in right ? resolveNum(right, params) : undefined;
    return badge === undefined ? { kind: 'dice' } : { kind: 'dice', badge };
  }
  return { kind: 'none' };
}

// ---------- Dựng chi tiết ----------

interface Resolved {
  spec?: SpecDoc;
  diff?: DiffDoc;
  /** Spec gốc mà nút dựa vào (spec của chính nó, của preset, hoặc base của diff). */
  base?: SpecDoc;
  params: Record<string, number>;
}

function specIdFromPath(path: string | undefined): string | undefined {
  const m = path?.match(/games\/([^/]+)\/spec\.json$/);
  return m?.[1];
}

function variantIdFromPath(path: string | undefined): string | undefined {
  const m = path?.match(/games\/[^/]+\/variants\/([^/]+)\.json$/);
  return m?.[1];
}

function resolveNode(node: LineageNode, src: DetailSources, lineage: Lineage): Resolved {
  const vid = variantIdFromPath(node.spec);
  const diff = vid ? src.diffs[vid] : src.diffs[node.id];
  if (diff && node.kind !== 'game' && node.kind !== 'preset') {
    const base = src.specs[diff.base];
    return { diff, base, params: base ? defaults(base) : {} };
  }
  let spec = src.specs[specIdFromPath(node.spec) ?? node.id];
  if (!spec && node.kind === 'preset') {
    const parent = parentsOf(lineage, node.id, 'variant_of')[0];
    spec = parent ? src.specs[specIdFromPath(lineage.nodes.find((n) => n.id === parent)?.spec) ?? parent] : undefined;
  }
  if (!spec) return { params: {} };
  const params = node.kind === 'preset' && node.preset ? presetParams(spec, node.preset) : defaults(spec);
  return { spec, base: spec, params };
}

const KIND_LABEL: Record<string, string> = {
  game: 'Game',
  variant: 'Biến thể luật',
  preset: 'Cấu hình dựng sẵn',
  family: 'Họ game',
};

function nodeKind(node: LineageNode, r: Resolved): string {
  if (node.kind) return node.kind;
  if (r.diff) return 'variant';
  if (r.spec && node.id !== r.spec.id) return 'preset';
  return r.spec ? 'game' : 'family';
}

function specFacts(spec: SpecDoc, params: Record<string, number>): Fact[] {
  const facts: Fact[] = [];
  if (spec.players) {
    const { min, max } = spec.players;
    facts.push({ label: 'Số người', value: min === max ? `${min}` : `${min}–${max}` });
  }
  const t = thumbFromSpec(spec, params);
  if (t.kind === 'grid') {
    facts.push({ label: 'Bàn', value: `Lưới ${t.rows} × ${t.cols} ô` });
    facts.push({ label: 'Thắng khi', value: `Có ${t.line} quân liền nhau` });
  } else if (t.kind === 'race') {
    const board = spec.components?.board;
    const cells = isRecord(board) && isRecord(board.graph) && typeof board.graph.cells === 'number' ? board.graph.cells : undefined;
    facts.push({ label: 'Bàn', value: `Đường đua${cells ? ` ${cells} ô` : ''}, mỗi màu một đường về đích` });
    facts.push({ label: 'Quân', value: `${t.pieces} ${pieceName(spec, (spec.components?.pieces as { id?: string }[] | undefined)?.[0]?.id)} mỗi người` });
  }
  const dice = spec.components?.dice;
  if (Array.isArray(dice) && dice.length > 0) {
    const faces = isRecord(dice[0]) && Array.isArray(dice[0].faces) ? dice[0].faces.length : 6;
    facts.push({ label: 'Xúc xắc', value: `${dice.length} xúc xắc ${faces} mặt` });
  }
  if (t.kind === 'dice' && t.badge !== undefined) facts.push({ label: 'Thắng khi', value: `Đạt ${t.badge} điểm` });
  return facts;
}

/** Game gốc gần nhất có spec (đi ngược quan hệ biến thể). */
function rootGame(id: string, lineage: Lineage, src: DetailSources, seen = new Set<string>()): string | undefined {
  if (seen.has(id)) return undefined;
  seen.add(id);
  const node = lineage.nodes.find((n) => n.id === id);
  if (node && (node.kind === 'game' || (!node.kind && src.specs[id]))) return id;
  for (const p of parentsOf(lineage, id, 'variant_of')) {
    const g = rootGame(p, lineage, src, seen);
    if (g) return g;
  }
  return undefined;
}

export interface LineageView {
  nodes: Record<string, NodeDetail>;
  edges: Record<string, EdgeDetail>;
}

/** Dựng toàn bộ chi tiết nút và cạnh cho sơ đồ. */
export function buildLineageView(lineage: Lineage, src: DetailSources): LineageView {
  const names = new Map(lineage.nodes.map((n) => [n.id, n.name]));
  const guides = new Map(src.guides.map((g) => [g.id, g]));
  const resolved = new Map(lineage.nodes.map((n) => [n.id, resolveNode(n, src, lineage)]));
  const kinds = new Map(lineage.nodes.map((n) => [n.id, nodeKind(n, resolved.get(n.id)!)]));

  // Hình đại diện: từ spec (kèm tham số preset) hoặc spec gốc của diff; họ game mượn hình của hậu duệ đầu tiên.
  const thumbs = new Map<string, Thumb>();
  for (const n of lineage.nodes) {
    const r = resolved.get(n.id)!;
    if (!r.base) continue;
    const t = thumbFromSpec(r.base, r.params);
    const mark = THUMB_MARKS[n.id];
    thumbs.set(n.id, mark && t.kind !== 'none' ? { ...t, mark } : t);
  }
  const familyThumb = (id: string): Thumb => {
    const queue = [...childrenOf(lineage, id)];
    const seen = new Set<string>(queue);
    while (queue.length) {
      const c = queue.shift()!;
      const t = thumbs.get(c);
      if (t && t.kind !== 'none' && kinds.get(c) === 'game') {
        const base = { ...t };
        delete (base as { mark?: ThumbMark }).mark;
        const mark = THUMB_MARKS[id];
        return mark ? { ...base, family: true, mark } : { ...base, family: true };
      }
      for (const g of childrenOf(lineage, c)) if (!seen.has(g)) (seen.add(g), queue.push(g));
    }
    return { kind: 'none' };
  };

  const nodes: Record<string, NodeDetail> = {};
  for (const n of lineage.nodes) {
    const r = resolved.get(n.id)!;
    const kind = kinds.get(n.id)!;
    const isRoot = parentsOf(lineage, n.id).length === 0;
    const detail: NodeDetail = {
      id: n.id,
      name: n.name,
      kind: kind === 'game' && isRoot ? 'Game gốc' : (KIND_LABEL[kind] ?? kind),
      facts: [],
      params: [],
      presets: [],
      changes: [],
      links: [],
      thumb: thumbs.get(n.id) ?? familyThumb(n.id),
    };
    const parentName = parentsOf(lineage, n.id, 'variant_of').map((p) => names.get(p) ?? p)[0];
    const combines = parentsOf(lineage, n.id, 'combines').map((p) => names.get(p) ?? p);
    if (kind === 'game' && r.spec) {
      if (r.spec.description) detail.description = r.spec.description;
      detail.facts = specFacts(r.spec, r.params);
      detail.params = paramRows(r.spec, r.params);
      detail.paramsTitle = 'Tham số (giá trị mặc định)';
      detail.presets = Object.values(r.spec.presets ?? {}).map((p) => p.description ?? '');
      const note = r.spec.lineage?.relation_note ?? n.note;
      if (note) detail.note = note;
    } else if (kind === 'variant' && r.diff) {
      if (r.diff.description) detail.description = r.diff.description;
      const ref = src.refs[r.diff.id];
      if (ref?.rule_text) detail.ruleText = ref.rule_text;
      if (r.diff.relation_note ?? n.note) detail.note = r.diff.relation_note ?? n.note;
      detail.changes = describeDiff(r.diff, r.base);
      if (r.base) detail.facts = specFacts(r.base, r.params);
    } else if (kind === 'preset' && r.spec) {
      const desc = (n.preset && r.spec.presets?.[n.preset]?.description) || n.description;
      if (desc) detail.description = desc;
      detail.facts = specFacts(r.spec, r.params);
      detail.params = paramRows(r.spec, r.params);
      detail.paramsTitle = 'Tham số của cấu hình này';
    } else {
      const note = n.note ?? n.description;
      if (note) detail.description = note;
      const kids = childrenOf(lineage, n.id).map((c) => names.get(c) ?? c);
      if (kids.length) detail.facts.push({ label: 'Gồm', value: kids.join(', ') });
    }
    if (parentName) detail.facts.unshift({ label: kind === 'game' || kind === 'family' ? 'Thuộc' : 'Dựa trên', value: parentName });
    if (combines.length) detail.facts.unshift({ label: 'Kết hợp', value: combines.join(' và ') });

    const game = rootGame(n.id, lineage, src);
    const guide = game ? guides.get(game) : undefined;
    if (guide) {
      if (game === n.id) detail.summary = guide.summary;
      detail.links.push({ href: `/guide/${guide.id}`, label: game === n.id ? 'Đọc luật đầy đủ' : `Luật ${guide.title}` });
    }
    if (game && src.playable.includes(game) && kind !== 'variant') {
      detail.links.push({ href: `/play?game=${encodeURIComponent(game)}`, label: `Chơi ${names.get(game) ?? game}` });
    }
    nodes[n.id] = detail;
  }

  const edges: Record<string, EdgeDetail> = {};
  for (const e of lineage.edges) {
    const child = lineage.nodes.find((n) => n.id === e.from)!;
    const r = resolved.get(e.from)!;
    const kind = kinds.get(e.from)!;
    const key = edgeKey(e);
    const d: EdgeDetail = {
      key,
      from: e.from,
      to: e.to,
      fromName: names.get(e.from) ?? e.from,
      toName: names.get(e.to) ?? e.to,
      kind: e.kind,
      relation:
        e.kind === 'combines'
          ? 'Kết hợp luật từ'
          : kind === 'preset'
            ? 'Cấu hình dựng sẵn của'
            : kind === 'variant'
              ? 'Biến thể luật của'
              : 'Biến thể của',
      changes: [],
      params: [],
    };
    if (kind === 'preset' && r.spec && child.preset) {
      d.params = describePresetChanges(r.spec, child.preset);
      const desc = r.spec.presets?.[child.preset]?.description;
      if (desc) d.note = desc;
      if (d.params.length === 0) d.empty = 'Mọi tham số giữ giá trị mặc định: cấu hình này chỉ đặt tên cho luật gốc.';
    } else if (kind === 'variant' && r.diff) {
      if (r.diff.relation_note) d.note = r.diff.relation_note;
      d.changes = describeDiff(r.diff, r.base);
      const ref = src.refs[r.diff.id];
      if (ref?.rule_text) d.ruleText = ref.rule_text;
    } else {
      const note = r.spec?.lineage?.relation_note ?? child.note;
      if (note) d.note = note;
      else d.empty = 'Chưa có ghi chú về điểm khác nhau.';
    }
    edges[key] = d;
  }
  return { nodes, edges };
}

// ---------- Nạp dữ liệu lúc build ----------

function idFromKey(key: string): string {
  return key.split('/').at(-1)!.replace(/(\.ref)?\.json$/, '');
}

/** Nạp spec, spec-diff và ref từ `games/` (lúc build) rồi dựng chi tiết. */
export function loadLineageView(lineage: Lineage, guides: GuideInfo[], playable: string[]): LineageView {
  const specGlob = import.meta.glob<SpecDoc>('../../../../games/*/spec.json', { eager: true, import: 'default' });
  const variantGlob = import.meta.glob<DiffDoc | RefDoc>('../../../../games/*/variants/*.json', { eager: true, import: 'default' });
  const specs: Record<string, SpecDoc> = {};
  for (const s of Object.values(specGlob)) specs[s.id] = s;
  const diffs: Record<string, DiffDoc> = {};
  const refs: Record<string, RefDoc> = {};
  for (const [key, doc] of Object.entries(variantGlob)) {
    if (key.endsWith('.ref.json')) refs[(doc as RefDoc).variant ?? idFromKey(key)] = doc as RefDoc;
    else diffs[(doc as DiffDoc).id ?? idFromKey(key)] = doc as DiffDoc;
  }
  return buildLineageView(lineage, { specs, diffs, refs, guides, playable });
}
