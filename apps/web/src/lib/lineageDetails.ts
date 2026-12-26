// Nội dung chi tiết cho sơ đồ phả hệ: tóm tắt luật của từng game, điểm khác nhau trên từng cạnh, hình đại diện và
// liên kết chơi. Tất cả tính lúc build từ dữ liệu trong `games/` (spec, spec-diff, ref), theo ngôn ngữ của trang
// (vi/en), rồi truyền cho island React dưới dạng JSON. Chỉ đọc dữ liệu, không chạy luật.

import { DEFAULT_LOCALE, fmt, localePath, type Locale } from '../i18n';
import {
  lineageUi,
  NODE_NAMES,
  NODE_NOTES_EN,
  RELATED_NOTES_EN,
  relatedKey,
  SPEC_TEXT_EN,
  VARIANT_TEXT_EN,
  type LineageUi,
} from '../i18n/lineage';
import { childrenOf, edgeKey, parentsOf, type EdgeKind, type Lineage, type LineageNode, type NodeKind } from './lineage';
import { playHref, type PlayTarget } from './playLink';

export { edgeKey };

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
  /** Slug của trang hướng dẫn (`/guide/<id>`, bản tiếng Anh `/en/guide/<id>`). */
  id: string;
  title: string;
  summary: string;
  /** Id game trong engine mà trang này hướng dẫn (frontmatter `game`); không có thì coi như trùng `id`. */
  game?: string;
  /** Ngôn ngữ của `title`/`summary` (mặc định: ngôn ngữ của trang sơ đồ). */
  lang?: Locale;
}

export interface DetailSources {
  /** Spec theo id. */
  specs: Record<string, SpecDoc>;
  /** Spec-diff theo id biến thể. */
  diffs: Record<string, DiffDoc>;
  /** Mô tả bằng lời (file `.ref.json`) theo id biến thể. */
  refs: Record<string, RefDoc>;
  /** Các trang hướng dẫn, ánh xạ sang game bằng `game` (hoặc `id`). */
  guides: GuideInfo[];
  /** Id các game có giao diện chơi ở `/play?game=<id>` (xem `GAME_IDS`). */
  playable: string[];
  /** Liên kết ngoài (wiki, hướng dẫn chơi) theo id nút (`games/links.json`; thiếu file thì không có). */
  links?: Record<string, ExternalLink[]>;
}

export interface ExternalLink {
  title: string;
  url: string;
  lang: Locale;
  /** Bài tương ứng bằng tiếng Việt (Wikipedia), dùng cho trang tiếng Việt. */
  vi?: { title: string; url: string };
}

/**
 * Chỉ giữ liên kết `https:` có tiêu đề, chọn theo ngôn ngữ trang: trang tiếng Việt dùng bài `vi` nếu có, không thì
 * rơi về bản tiếng Anh.
 */
export function safeLinks(raw: unknown, locale: Locale = DEFAULT_LOCALE): ExternalLink[] {
  if (!Array.isArray(raw)) return [];
  const read = (l: unknown, lang: Locale): ExternalLink | undefined => {
    if (!isRecord(l) || typeof l.title !== 'string' || !l.title || typeof l.url !== 'string') return undefined;
    if (!URL.canParse(l.url) || new URL(l.url).protocol !== 'https:') return undefined;
    return { title: l.title, url: l.url, lang };
  };
  return raw.flatMap((l): ExternalLink[] => {
    const vi = locale === 'vi' && isRecord(l) ? read(l.vi, 'vi') : undefined;
    const out = vi ?? (isRecord(l) ? read(l, l.lang === 'en' ? 'en' : 'vi') : undefined);
    return out ? [out] : [];
  });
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

/** Họ game chưa có bộ luật: hình vẽ riêng theo id nút (xem LineageThumb). */
export const GLYPHS = [
  'reversi',
  'dots-and-boxes',
  'mancala',
  'kalah',
  'o-an-quan',
  'draughts',
  'backgammon',
  'battleship',
  'catan',
  'carcassonne',
  'stratego',
  'cluedo',
  'chaturanga',
  'chess',
  'xiangqi',
  'shogi',
  'nine-mens-morris',
  'go',
  'co-ganh',
  'oware',
  'breakthrough',
  'fox-and-hounds',
  'alquerque',
  'fanorona',
  'fox-and-geese',
  'bagh-chal',
  'tafl',
  'shatranj',
  'makruk',
  'nim',
  'congkak',
  'snakes-and-ladders',
  'royal-game-of-ur',
  'game-of-the-goose',
] as const;
export type GlyphId = (typeof GLYPHS)[number];

/** Mô tả hình đại diện; island vẽ SVG từ đây. `family`: vẽ kiểu họ game (đơn sắc, xếp chồng). */
export type Thumb =
  /** `line`: số quân cần xếp thẳng hàng, 0 nếu luật không xét. */
  | { kind: 'grid'; rows: number; cols: number; line: number; mark?: ThumbMark; family?: boolean }
  | { kind: 'race'; seats: number; pieces: number; mark?: ThumbMark; family?: boolean }
  | { kind: 'dice'; badge?: number; mark?: ThumbMark; family?: boolean }
  /** Hình vẽ riêng theo id: họ game chưa có luật (`family: true`), hoặc game có spec mà bàn không suy ra được từ spec. */
  | { kind: 'glyph'; glyph: GlyphId; family?: boolean }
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

/**
 * Nút "Chơi" của một game/biến thể: có `href` (đã chọn sẵn game, preset) khi chơi được trên web; không có `href`
 * thì hiện nút xám "Chưa chơi được". Họ game (không có luật để chơi) không có trường này.
 */
export interface PlayAction {
  href?: string;
  /** Tên đầy đủ của thứ sẽ chơi, cho nhãn trợ năng ("Chơi Tic-tac-toe 3×3…"). */
  label: string;
}

export interface NodeDetail {
  id: string;
  name: string;
  /** Tên ngắn trên thẻ (preset dài chỉ giữ phần trước dấu ":"). */
  shortName: string;
  /** Loại nút (game, variant, preset, family). */
  type: NodeKind;
  /** Nhãn loại nút để hiển thị ("Game gốc", "Biến thể luật"…). */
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
  /** Liên kết ngoài về game thật dùng luật này. */
  links: ExternalLink[];
  /** Các thay đổi so với game cha (biến thể cấu trúc). */
  changes: string[];
  /** Liên kết tới trang luật đầy đủ; `own`: trang hướng dẫn của chính nút này. */
  guide?: Link & { own: boolean };
  play?: PlayAction;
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
  /** Loại của nút con (quyết định nhãn vai trò "Cấu hình" hay "Biến thể"). */
  childKind: NodeKind;
  /** Nhãn kiểu quan hệ, ví dụ "Biến thể luật của". */
  relation: string;
  note?: string;
  changes: string[];
  params: ParamDiff[];
  ruleText?: string;
  /** Câu thay thế khi không có khác biệt nào để liệt kê. */
  empty?: string;
}

// ---------- Ngữ cảnh ngôn ngữ ----------

/**
 * Ngữ cảnh dựng chữ: ngôn ngữ, từ điển giao diện và tập các chuỗi tiếng Việt phải giữ nguyên trong bản tiếng Anh
 * vì chưa có bản dịch (island đánh dấu `lang="vi"` cho những chuỗi này).
 */
export interface TextCtx {
  locale: Locale;
  ui: LineageUi;
  fallback: Set<string>;
}

export function textCtx(locale: Locale = DEFAULT_LOCALE): TextCtx {
  return { locale, ui: lineageUi[locale], fallback: new Set() };
}

/** Chọn bản dịch tiếng Anh nếu có; thiếu thì giữ tiếng Việt và ghi lại để đánh dấu ngôn ngữ. */
function tr(ctx: TextCtx, vi: string, en: string | undefined): string {
  if (ctx.locale === 'vi') return vi;
  if (en !== undefined) return en;
  if (vi) ctx.fallback.add(vi);
  return vi;
}

const BASE_PREFIX = /^(?:như (?:luật gốc|bản gốc)(?: nhưng| và)?|(?:same as|like) (?:the )?(?:base|original)(?: rules)?,?(?: but| and)?)[\s,:]*/i;

/** Tên biến thể không lặp "Như luật gốc…": đường nối từ luật gốc đã nói điều đó. */
export function stripBasePrefix(name: string): string {
  const rest = name.replace(BASE_PREFIX, '');
  return rest === name || rest === '' ? name : rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** Tên hiển thị của một nút theo id: tên thông dụng (nếu có) hoặc bản dịch, rơi về tên trong dữ liệu. */
export function nodeName(id: string, dataName: string, locale: Locale, ctx?: TextCtx): string {
  const entry = NODE_NAMES[id];
  const vi = stripBasePrefix(entry?.vi ?? dataName);
  if (locale === 'vi') return vi;
  if (entry?.en) return stripBasePrefix(entry.en);
  ctx?.fallback.add(vi);
  return vi;
}

/** Ghi chú quan hệ của một nút theo ngôn ngữ. */
function nodeNote(ctx: TextCtx, id: string, vi: string): string {
  return tr(ctx, vi, NODE_NOTES_EN[id]);
}

/**
 * Bản sao phả hệ với tên và ghi chú theo ngôn ngữ (dựng bố cục và danh sách văn bản bằng bản này). Gọi lại trên
 * bản đã dịch cho cùng kết quả (tra theo id).
 */
export function localizeLineage(lineage: Lineage, locale: Locale, ctx: TextCtx = textCtx(locale)): Lineage {
  return {
    nodes: lineage.nodes.map((n) => {
      const name = locale !== 'vi' && n.nameEn ? n.nameEn : nodeName(n.id, n.name, locale, ctx);
      const out: LineageNode = { ...n, name };
      if (n.note) out.note = nodeNote(ctx, n.id, n.note);
      if (n.description) {
        const presetEn = n.kind === 'preset' && n.preset ? SPEC_TEXT_EN[n.id.split('/')[0]!]?.presets?.[n.preset] : undefined;
        out.description = tr(ctx, n.description, presetEn ?? NODE_NOTES_EN[n.id]);
      }
      return out;
    }),
    edges: lineage.edges.map((e) => (e.note ? { ...e, note: tr(ctx, e.note, e.noteEn ?? RELATED_NOTES_EN[relatedKey(e.from, e.to)]) } : e)),
  };
}

/** Tên ngắn trên thẻ: preset có tên dài ("Luật chuẩn: 10 điểm, …") chỉ giữ phần trước dấu ":". */
export function shortName(name: string, kind: NodeKind | undefined): string {
  if (kind !== 'preset') return name;
  const cut = name.split(':')[0]!.trim();
  return cut.length >= 4 ? cut : name;
}

const VI_CTX = (): TextCtx => textCtx('vi');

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

// ---------- Văn bản lấy từ spec, theo ngôn ngữ ----------

function specParamLabel(ctx: TextCtx, spec: SpecDoc | undefined, p: SpecParam): string {
  return tr(ctx, paramLabel(p), spec ? SPEC_TEXT_EN[spec.id]?.params?.[p.name] : undefined);
}

function specPresetText(ctx: TextCtx, spec: SpecDoc, key: string, vi: string): string {
  return stripBasePrefix(tr(ctx, stripBasePrefix(vi), SPEC_TEXT_EN[spec.id]?.presets?.[key]));
}

// ---------- Diễn đạt biểu thức và hiệu ứng bằng lời ----------

const CMP: Record<string, string> = { lt: '<', le: '≤', gt: '>', ge: '≥', eq: '=', ne: '≠' };
const ARITH: Record<string, string> = { add: ' + ', sub: ' − ', mul: ' × ', div: ' ÷ ' };

/** Diễn đạt một biểu thức của Rule Spec thành chuỗi ngắn dễ đọc (dùng ký hiệu toán học). */
export function describeExpr(v: Json, spec?: SpecDoc, nested = false, arith = false, ctx: TextCtx = VI_CTX()): string {
  const T = ctx.ui.expr;
  const sub = (x: Json, n = nested, a = false) => describeExpr(x, spec, n, a, ctx);
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? T.yes : T.no;
  if (typeof v === 'string') return T.tokens[v] ?? v;
  if (Array.isArray(v)) return v.map((x) => sub(x)).join(', ');
  if (!isRecord(v)) return '…';
  const [key] = Object.keys(v);
  const body = key === undefined ? undefined : v[key];
  switch (key) {
    case 'param': {
      // Trong phép tính dùng tên ngắn (m × n); đứng riêng thì dùng mô tả của tham số.
      const p = arith ? undefined : spec?.parameters?.find((x) => x.name === body);
      if (!p) return String(body);
      const label = specParamLabel(ctx, spec, p);
      return ctx.locale === 'vi' ? label.toLowerCase() : label.charAt(0).toLowerCase() + label.slice(1);
    }
    case 'var':
    case 'arg':
      return String(body);
    case 'add':
    case 'sub':
    case 'mul':
    case 'div': {
      const s = (Array.isArray(body) ? body : [body]).map((x) => sub(x, true, true)).join(ARITH[key]);
      return nested ? `(${s})` : s;
    }
    case 'max':
    case 'min':
      return `${key}(${sub(body, false, true)})`;
    case 'compare': {
      const c = isRecord(body) ? body : {};
      return `${sub(c.left)} ${CMP[String(c.op)] ?? String(c.op)} ${sub(c.right)}`;
    }
    case 'any':
    case 'all': {
      const parts = (Array.isArray(body) ? body : []).map((x) => sub(x, true));
      const s = parts.join(key === 'any' ? T.or : T.and);
      return nested && parts.length > 1 ? `(${s})` : s;
    }
    case 'not': {
      if (isRecord(body) && 'cell_empty' in body) return fmt(T.cellTaken, { cell: sub(body.cell_empty, true) });
      return fmt(T.not, { x: sub(body) });
    }
    case 'cell_empty':
      return fmt(T.cellEmpty, { cell: sub(body, true) });
    case 'line': {
      const l = isRecord(body) ? body : {};
      const exact = l.exact === true;
      return fmt(T.line, {
        owner: sub(l.owner),
        exact: exact ? T.lineExact : '',
        len: sub(l.length, true, true),
        note: exact ? T.lineExactNote : '',
      });
    }
    case 'count_pieces': {
      const c = isRecord(body) ? body : {};
      const progress = typeof c.min_progress === 'number' ? fmt(T.progress, { n: c.min_progress }) : '';
      return fmt(T.countPieces, { piece: pieceName(spec, c.kind, ctx), owner: sub(c.owner), progress });
    }
    default:
      return key ?? '…';
  }
}

function pieceName(spec: SpecDoc | undefined, id: Json, ctx: TextCtx = VI_CTX()): string {
  const pieces = spec?.components?.pieces;
  if (Array.isArray(pieces)) {
    const p = pieces.find((x) => isRecord(x) && x.id === id);
    if (isRecord(p) && typeof p.description === 'string') {
      const name = p.description.split(/[;(]/)[0]!.trim();
      const vi = name.charAt(0).toLowerCase() + name.slice(1);
      return tr(ctx, vi, SPEC_TEXT_EN[spec!.id]?.pieces?.[String(id)]);
    }
  }
  return String(id);
}

const EFFECT_KEYS = ['capture', 'place', 'move_piece', 'chance'] as const;

/** Gọi tên ngắn một hiệu ứng (dùng khi bỏ hiệu ứng). */
function effectName(e: Json, spec: SpecDoc | undefined, ctx: TextCtx): string {
  for (const k of EFFECT_KEYS) if (findDeep(e, k)) return ctx.ui.expr.effectNames[k]!;
  return fmt(ctx.ui.expr.effectGeneric, { x: describeEffect(e, spec, ctx) });
}

/** Diễn đạt một hiệu ứng thành câu ngắn. */
export function describeEffect(e: Json, spec?: SpecDoc, ctx: TextCtx = VI_CTX()): string {
  const T = ctx.ui.expr;
  if (e === 'end_turn') return T.endTurn;
  if (typeof e === 'string') return e;
  if (!isRecord(e)) return '…';
  const [key] = Object.keys(e);
  const body = key === undefined ? undefined : e[key];
  const b = isRecord(body) ? body : {};
  const ex = (x: Json) => describeExpr(x, spec, false, false, ctx);
  const who = (p: Json) => (p === undefined ? '' : fmt(T.who, { p: ex(p) }));
  switch (key) {
    case 'if': {
      const then = Array.isArray(b.then) ? b.then.map((x) => describeEffect(x, spec, ctx)).join(', ') : '';
      return fmt(T.if, { cond: ex(b.cond), then });
    }
    case 'add_var':
      return fmt(T.addVar, { value: ex(b.value), var: String(b.var), who: who(b.player) });
    case 'set_var':
      return fmt(T.setVar, { value: ex(b.value), var: String(b.var), who: who(b.player) });
    case 'for_each_player':
      return fmt(T.forEach, { x: (Array.isArray(body) ? body : []).map((x) => describeEffect(x, spec, ctx)).join(', ') });
    case 'capture':
      return T.capture;
    case 'place':
      return T.place;
    case 'move_piece':
      return T.move;
    default:
      return key ?? '…';
  }
}

function outcomeText(v: Json, ctx: TextCtx): string {
  const T = ctx.ui.expr;
  if (v === 'draw') return T.draw;
  if (isRecord(v) && 'winner' in v) {
    if (v.winner === 'last_mover') return T.lastMoverWins;
    if (v.winner === 'current') return T.currentWins;
    return fmt(T.wins, { x: describeExpr(v.winner, undefined, false, false, ctx) });
  }
  return describeExpr(v, undefined, false, false, ctx);
}

const ANCHORS = new Set(['cond', 'when', 'precondition']);

/**
 * Dịch các phép của một spec-diff thành câu (tiếng Việt hoặc tiếng Anh theo `ctx`). Phép `test` (chỉ để kiểm) được
 * bỏ qua. Câu tra tên hành động, hướng, quân… trong spec gốc để dễ hiểu; phép lạ dùng câu chung "Thêm/Bỏ/Đổi
 * <đường dẫn>".
 */
export function describeDiff(diff: DiffDoc, base: SpecDoc | undefined, ctx: TextCtx = VI_CTX()): string[] {
  const D = ctx.ui.diff;
  const ex = (x: Json) => describeExpr(x, base, false, false, ctx);
  const ef = (x: Json) => describeEffect(x, base, ctx);
  const variantEn = VARIANT_TEXT_EN[diff.id];
  const out: string[] = [];
  const addedActions = new Map<string, string>();
  for (const o of diff.ops) {
    if (o.op === 'add' && o.path === '/actions/-' && isRecord(o.value) && typeof o.value.id === 'string') {
      const vi = typeof o.value.description === 'string' ? o.value.description : o.value.id;
      addedActions.set(o.value.id, tr(ctx, vi, variantEn?.actions?.[o.value.id]));
    }
  }
  const actionDesc = (id: string) => {
    const a = resolvePointer(base, ['actions', `@${id}`]);
    if (isRecord(a) && typeof a.description === 'string') {
      return tr(ctx, a.description, base ? SPEC_TEXT_EN[base.id]?.actions?.[id] : undefined);
    }
    return addedActions.get(id) ?? id;
  };
  const actionLabel = (id: string) => fmt(D.action, { d: actionDesc(id) });

  for (const o of diff.ops) {
    if (o.op === 'test') continue;
    const segs = pointerSegments(o.path);
    const old = resolvePointer(base, segs);
    const sentence = ((): string | undefined => {
      const [s0, s1, s2, s3] = segs;
      // Trước/sau của biểu thức chứa chỗ bị đổi (điều kiện, điều kiện kết thúc…).
      const beforeAfter = (): { before: string; after: string } | undefined => {
        let i = -1;
        segs.forEach((s, j) => {
          if (ANCHORS.has(s)) i = j;
        });
        if (i < 0 || o.op === 'remove') return undefined;
        const anchor = segs.slice(0, i + 1);
        const before = resolvePointer(base, anchor);
        if (before === undefined) return undefined;
        const after = applyOp(before, segs.slice(i + 1), o.op, o.value);
        return { before: ex(before), after: ex(after) };
      };

      if (s0 === 'actions') {
        if (s1 === '-' && o.op === 'add' && isRecord(o.value)) {
          return fmt(D.newAction, { d: addedActions.get(String(o.value.id)) ?? String(o.value.description ?? o.value.id) });
        }
        if (s1?.startsWith('@')) {
          const a = actionLabel(s1.slice(1));
          if (s2 === 'precondition') {
            if (o.op === 'add' && (s3 === '-' || segs.length === 4)) return fmt(D.addPre, { a, c: ex(o.value) });
            if (o.op === 'remove') return fmt(D.removePre, { a });
            const ba = beforeAfter();
            if (ba) return fmt(D.changePre, { a, ...ba });
          }
          if (s2 === 'effects') {
            if (o.op === 'remove' && segs.length === 4) return fmt(D.removeEffect, { a, e: effectName(old, base, ctx) });
            if (o.op === 'add' && segs.length === 4) return fmt(D.addEffect, { a, first: s3 === '0' ? D.first : '', e: ef(o.value) });
            if (segs.length === 4) return fmt(D.changeEffect, { a, e: ef(o.value) });
          }
        }
      }
      if (s0 === 'turn' && s1 === 'phases' && s3 === 'actions' && o.op === 'add' && typeof o.value === 'string') {
        return fmt(D.allowPhase, { a: actionLabel(o.value), phase: s2?.replace(/^@/, '') ?? '' });
      }
      if (s0 === 'termination' && s1 === 'rules' && s2 !== undefined) {
        const rules = resolvePointer(base, ['termination', 'rules']);
        const count = Array.isArray(rules) ? rules.length : 1;
        const name = count > 1 ? fmt(D.endNth, { n: Number(s2) + 1 }) : D.end;
        if (segs.at(-1) === 'outcome' && o.op === 'replace') {
          return fmt(D.changeOutcome, { name, before: outcomeText(old, ctx), after: outcomeText(o.value, ctx) });
        }
        const ba = beforeAfter();
        if (ba) return fmt(D.changeEnd, { name, ...ba });
      }
      if (s0 === 'components' && segs.includes('directions') && o.op === 'remove' && isRecord(old)) {
        const d = ctx.ui.expr.directions[`${String(old.dr)},${String(old.dc)}`] ?? String(old.name);
        return fmt(D.removeDirection, { d });
      }
      if (s0 === 'presets' && s1 !== undefined && o.op === 'add' && isRecord(o.value)) {
        return fmt(D.addPreset, { d: tr(ctx, String(o.value.description ?? s1), variantEn?.presets?.[s1]) });
      }
      if (s0 === 'chance' && s1?.startsWith('@') && s2 === 'then' && s3 !== undefined) {
        const branch = resolvePointer(base, segs.slice(0, 4));
        const cond = isRecord(branch) && isRecord(branch.if) ? branch.if.cond : undefined;
        const where = fmt(D.afterRoll, { s: s1.slice(1) });
        if (o.op === 'remove' && segs.length === 4) {
          return cond !== undefined ? fmt(D.removeBranchWhen, { c: ex(cond), where }) : fmt(D.removeBranch, { where });
        }
        const ba = beforeAfter();
        if (ba) return fmt(D.changeBranch, { where, ...ba });
      }
      return undefined;
    })();
    out.push(sentence ?? `${D.verbs[o.op] ?? o.op} ${o.path}${o.value !== undefined && o.op !== 'remove' ? `: ${ex(o.value)}` : ''}.`);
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
export function describePresetChanges(spec: SpecDoc, preset: string, ctx: TextCtx = VI_CTX()): ParamDiff[] {
  const eff = presetParams(spec, preset);
  return (spec.parameters ?? [])
    .filter((p) => eff[p.name] !== p.default)
    .map((p) => ({ label: specParamLabel(ctx, spec, p), parent: formatParam(p, p.default, ctx), child: formatParam(p, eff[p.name]!, ctx) }));
}

/**
 * Nhãn tham số (tiếng Việt): mô tả trong spec, bỏ tiền tố "1: " của tham số dạng cờ và phần giải thích giá trị 0
 * sau dấu ";".
 */
export function paramLabel(p: SpecParam): string {
  if (p.min === 0 && p.max === 1) {
    const s = p.description.replace(/^1:\s*/, '').split(';')[0]!.trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  return p.description;
}

/** Tham số dạng cờ 0/1 hiển thị "Có/Không"; còn lại hiển thị số. */
function formatParam(p: SpecParam, v: number, ctx: TextCtx): string {
  if (p.min === 0 && p.max === 1) return v === 1 ? ctx.ui.detail.yes : ctx.ui.detail.no;
  return String(v);
}

function paramRows(spec: SpecDoc, values: Record<string, number>, ctx: TextCtx): ParamRow[] {
  return (spec.parameters ?? []).map((p) => {
    const v = values[p.name] ?? p.default;
    const range = p.min === 0 && p.max === 1 ? '' : ` (${p.min}–${p.max})`;
    const row: ParamRow = { label: specParamLabel(ctx, spec, p), value: `${formatParam(p, v, ctx)}${range}` };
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
    // Thắng thua không xét quân thẳng hàng (Cờ lật, Cờ đam).
    if (!line) return { kind: 'grid', rows, cols, line: 0 };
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

function nodeKind(node: LineageNode, r: Resolved): NodeKind {
  if (node.kind) return node.kind;
  if (r.diff) return 'variant';
  if (r.spec && node.id !== r.spec.id) return 'preset';
  return r.spec ? 'game' : 'family';
}

function specFacts(spec: SpecDoc, params: Record<string, number>, ctx: TextCtx): Fact[] {
  const T = ctx.ui.detail;
  const facts: Fact[] = [];
  if (spec.players) {
    const { min, max } = spec.players;
    facts.push({ label: T.players, value: min === max ? `${min}` : `${min}–${max}` });
  }
  const t = thumbFromSpec(spec, params);
  if (t.kind === 'grid') {
    facts.push({ label: T.board, value: fmt(T.grid, { rows: t.rows, cols: t.cols }) });
    if (t.line > 0) facts.push({ label: T.winWhen, value: fmt(T.inRow, { n: t.line }) });
  } else if (t.kind === 'race') {
    const board = spec.components?.board;
    const cells = isRecord(board) && isRecord(board.graph) && typeof board.graph.cells === 'number' ? board.graph.cells : undefined;
    facts.push({ label: T.board, value: fmt(T.track, { cells: cells ? fmt(T.trackCells, { n: cells }) : '' }) });
    const piece = pieceName(spec, (spec.components?.pieces as { id?: string }[] | undefined)?.[0]?.id, ctx);
    facts.push({ label: T.pieces, value: fmt(T.piecesValue, { n: t.pieces, piece }) });
  }
  const dice = spec.components?.dice;
  if (Array.isArray(dice) && dice.length > 0) {
    const faces = isRecord(dice[0]) && Array.isArray(dice[0].faces) ? dice[0].faces.length : 6;
    facts.push({ label: T.dice, value: fmt(T.diceValue, { n: dice.length, faces }) });
  }
  if (t.kind === 'dice' && t.badge !== undefined) facts.push({ label: T.winWhen, value: fmt(T.reach, { n: t.badge }) });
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

/**
 * Thẻ có hiện màu trên sơ đồ phả hệ không: chỉ khi đã có nút Chơi dẫn tới `/play`. Họ game, game chưa thi công và
 * biến thể chưa chơi được đều hiện xám.
 */
export function isPlayableNode(detail: Pick<NodeDetail, 'play'> | undefined): boolean {
  return !!detail?.play?.href;
}

/**
 * Đích của nút "Chơi" (suy từ dữ liệu, không ghi tay theo từng nút):
 * - nút `game` có spec mà web chơi được (`playable`) → game đó, preset mặc định;
 * - nút `preset` thuộc một game chơi được, và preset có thật trong spec của game đó → game + preset;
 * - biến thể spec-diff mà web chơi được (id trong `playable`) → biến thể đó, preset mặc định của web;
 * - còn lại (biến thể spec-diff khác, game chưa có giao diện chơi, preset của game đó) → `null`: chưa chơi được.
 * Họ game không có luật nên không có nút chơi (trả `undefined`).
 */
export function playTargetOf(
  node: LineageNode,
  lineage: Lineage,
  src: Pick<DetailSources, 'specs' | 'playable'>,
): PlayTarget | null | undefined {
  const r = resolveNode(node, { ...src, diffs: {}, refs: {}, guides: [] } as DetailSources, lineage);
  const kind = node.kind ?? (r.spec ? (node.id === r.spec.id ? 'game' : 'preset') : 'family');
  if (kind === 'family' || kind === 'listed') return undefined;
  // Biến thể spec-diff có giao diện chơi riêng (id biến thể nằm trong `playable`, vd `mnk-gravity`).
  if (kind === 'variant') return src.playable.includes(node.id) ? { game: node.id as PlayTarget['game'] } : null;
  const spec = r.spec;
  if (!spec || !src.playable.includes(spec.id)) return null;
  const game = spec.id as PlayTarget['game'];
  if (kind === 'game') return { game };
  if (kind === 'preset' && node.preset && spec.presets?.[node.preset]) return { game, rule: node.preset };
  return null;
}

export interface LineageView {
  locale: Locale;
  nodes: Record<string, NodeDetail>;
  edges: Record<string, EdgeDetail>;
  /** Chuỗi hiển thị bằng tiếng Việt trong bản tiếng Anh vì chưa có bản dịch (island gắn `lang="vi"`). */
  fallback: string[];
}

/** Dựng toàn bộ chi tiết nút và cạnh cho sơ đồ, theo ngôn ngữ `locale`. */
export function buildLineageView(lineage: Lineage, src: DetailSources, locale: Locale = DEFAULT_LOCALE): LineageView {
  const ctx = textCtx(locale);
  const T = ctx.ui.detail;
  const shown = localizeLineage(lineage, locale, ctx);
  const names = new Map(shown.nodes.map((n) => [n.id, n.name]));
  const notes = new Map(shown.nodes.map((n) => [n.id, n.note]));
  const guides = new Map(src.guides.map((g) => [g.game ?? g.id, g]));
  const resolved = new Map(lineage.nodes.map((n) => [n.id, resolveNode(n, src, lineage)]));
  const kinds = new Map(lineage.nodes.map((n) => [n.id, nodeKind(n, resolved.get(n.id)!)]));
  const guideText = (g: GuideInfo, s: string) => {
    if ((g.lang ?? locale) !== locale && s) ctx.fallback.add(s);
    return s;
  };

  // Hình đại diện: từ spec (kèm tham số preset) hoặc spec gốc của diff; họ game mượn hình của hậu duệ đầu tiên.
  const thumbs = new Map<string, Thumb>();
  for (const n of lineage.nodes) {
    const r = resolved.get(n.id)!;
    if (!r.base) continue;
    const spec = thumbFromSpec(r.base, r.params);
    // Spec không cho hình (bàn kiểu `graph` chỉ ghi số ô, như Kalah, Ô ăn quan; bàn lưới không xếp hàng, như Cờ lật):
    // dùng hình vẽ riêng theo id nếu có.
    const glyph = spec.kind === 'none' || (spec.kind === 'grid' && spec.line === 0) ? (GLYPHS as readonly string[]).find((g) => g === n.id || g === r.base!.id) : undefined;
    const t: Thumb = glyph ? { kind: 'glyph', glyph: glyph as GlyphId } : spec;
    const mark = THUMB_MARKS[n.id];
    thumbs.set(n.id, mark && t.kind !== 'none' && t.kind !== 'glyph' ? { ...t, mark } : t);
  }
  const familyThumb = (id: string): Thumb => {
    if ((GLYPHS as readonly string[]).includes(id)) return { kind: 'glyph', glyph: id as GlyphId, family: true };
    const queue = [...childrenOf(lineage, id)];
    const seen = new Set<string>(queue);
    while (queue.length) {
      const c = queue.shift()!;
      const t = thumbs.get(c);
      if (t && t.kind !== 'none' && t.kind !== 'glyph' && kinds.get(c) === 'game') {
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
    const name = names.get(n.id)!;
    const detail: NodeDetail = {
      id: n.id,
      name,
      shortName: shortName(name, kind),
      type: kind,
      // Nút game chính là luật gốc của họ biến thể bên dưới nó.
      kind: T.kind[kind],
      facts: [],
      params: [],
      presets: [],
      changes: [],
      links: safeLinks(src.links?.[n.id], locale),
      thumb: thumbs.get(n.id) ?? familyThumb(n.id),
    };
    const parentName = parentsOf(lineage, n.id, 'variant_of').map((p) => names.get(p) ?? p)[0];
    const combines = parentsOf(lineage, n.id, 'combines').map((p) => names.get(p) ?? p);
    const note = (vi: string | undefined) => (vi ? nodeNote(ctx, n.id, vi) : undefined);
    if (kind === 'game' && r.spec) {
      if (r.spec.description) detail.description = tr(ctx, r.spec.description, SPEC_TEXT_EN[r.spec.id]?.description);
      detail.facts = specFacts(r.spec, r.params, ctx);
      detail.params = paramRows(r.spec, r.params, ctx);
      detail.paramsTitle = T.paramsDefault;
      detail.presets = Object.entries(r.spec.presets ?? {}).map(([k, p]) => specPresetText(ctx, r.spec!, k, p.description ?? ''));
      const nt = note(r.spec.lineage?.relation_note ?? n.note);
      if (nt) detail.note = nt;
    } else if (kind === 'variant' && r.diff) {
      const en = VARIANT_TEXT_EN[r.diff.id];
      if (r.diff.description) detail.description = tr(ctx, r.diff.description, en?.description);
      const ref = src.refs[r.diff.id];
      if (ref?.rule_text) detail.ruleText = tr(ctx, ref.rule_text, en?.ruleText);
      const nt = note(r.diff.relation_note ?? n.note);
      if (nt) detail.note = nt;
      detail.changes = describeDiff(r.diff, r.base, ctx);
      if (r.base) detail.facts = specFacts(r.base, r.params, ctx);
    } else if (kind === 'preset' && r.spec) {
      const vi = (n.preset && r.spec.presets?.[n.preset]?.description) || n.description;
      if (vi) detail.description = n.preset ? specPresetText(ctx, r.spec, n.preset, vi) : tr(ctx, vi, undefined);
      detail.facts = specFacts(r.spec, r.params, ctx);
      detail.params = paramRows(r.spec, r.params, ctx);
      detail.paramsTitle = T.paramsPreset;
    } else {
      const d = notes.get(n.id) ?? shown.nodes.find((x) => x.id === n.id)?.description;
      if (d) detail.description = d;
      const kids = childrenOf(lineage, n.id).map((c) => names.get(c) ?? c);
      if (kids.length) detail.facts.push({ label: T.includes, value: kids.join(', ') });
    }
    if (parentName) detail.facts.unshift({ label: kind === 'game' || kind === 'family' ? T.belongsTo : T.basedOn, value: parentName });
    if (combines.length) detail.facts.unshift({ label: T.combines, value: combines.join(T.and) });

    // Game trong danh mục có trang luật riêng theo id của nó, không mượn trang của game gốc.
    const game = guides.has(n.id) && kind === 'listed' ? n.id : rootGame(n.id, lineage, src);
    const guide = game ? guides.get(game) : undefined;
    if (guide) {
      const own = game === n.id;
      if (own) detail.summary = guideText(guide, guide.summary);
      detail.guide = {
        href: localePath(locale, `/guide/${guide.id}`),
        label: own ? T.fullRules : fmt(T.gameRules, { title: names.get(game!) ?? guideText(guide, guide.title) }),
        own,
      };
    }
    const target = playTargetOf(n, lineage, src);
    if (target !== undefined) {
      detail.play = target ? { href: playHref(locale, target), label: name } : { label: name };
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
      childKind: kind,
      relation:
        e.kind === 'related' ? T.relRelated : e.kind === 'combines' ? T.relCombines : kind === 'preset' ? T.relPreset : kind === 'variant' ? T.relVariant : T.relOther,
      changes: [],
      params: [],
    };
    if (e.kind === 'related') {
      const note = shown.edges.find((x) => edgeKey(x) === key)?.note;
      if (note) d.note = note;
      else d.empty = T.emptyNote;
    } else if (kind === 'preset' && r.spec && child.preset) {
      d.params = describePresetChanges(r.spec, child.preset, ctx);
      const desc = r.spec.presets?.[child.preset]?.description;
      if (desc) d.note = specPresetText(ctx, r.spec, child.preset, desc);
      if (d.params.length === 0) d.empty = T.emptyPreset;
    } else if (kind === 'variant' && r.diff) {
      if (r.diff.relation_note) d.note = nodeNote(ctx, e.from, r.diff.relation_note);
      d.changes = describeDiff(r.diff, r.base, ctx);
      const ref = src.refs[r.diff.id];
      if (ref?.rule_text) d.ruleText = tr(ctx, ref.rule_text, VARIANT_TEXT_EN[r.diff.id]?.ruleText);
    } else {
      // Quan hệ từ danh mục mang ghi chú trên cạnh (đã dịch trong `shown`); quan hệ từ spec lấy ở nút con.
      const own = shown.edges.find((x) => edgeKey(x) === key)?.note;
      const vi = r.spec?.lineage?.relation_note ?? child.note;
      if (own) d.note = own;
      else if (vi) d.note = nodeNote(ctx, e.from, vi);
      else d.empty = T.emptyNote;
    }
    edges[key] = d;
  }
  return { locale, nodes, edges, fallback: [...ctx.fallback].sort() };
}

// ---------- Trang hướng dẫn ----------

/** Phần cần dùng của một mục trong content collection `guide`. */
export interface GuideEntry {
  id: string;
  data: { title: string; summary: string; status?: string; game?: string; lang?: string; locale?: string };
}

/**
 * Chọn trang hướng dẫn cho sơ đồ ở ngôn ngữ `locale`. Hỗ trợ cả hai cách tổ chức nội dung: id có tiền tố ngôn ngữ
 * (`en/caro`, `vi/caro`) hoặc trường `lang`/`locale` trong frontmatter; mục không ghi ngôn ngữ coi là tiếng Việt.
 * Bản tiếng Anh thiếu trang nào thì dùng trang tiếng Việt cùng slug (đánh dấu `lang`).
 */
export function pickGuides(entries: GuideEntry[], locale: Locale): GuideInfo[] {
  const parsed = entries
    .filter((e) => (e.data.status ?? 'available') === 'available')
    .map((e) => {
      const m = e.id.match(/^(vi|en)\/(.+)$/);
      const lang: Locale = m ? (m[1] as Locale) : e.data.lang === 'en' || e.data.locale === 'en' ? 'en' : 'vi';
      const slug = m ? m[2]! : e.id;
      const info: GuideInfo = { id: slug, title: e.data.title, summary: e.data.summary, lang };
      if (e.data.game) info.game = e.data.game;
      return info;
    });
  const out = new Map<string, GuideInfo>();
  for (const g of parsed) if (g.lang === locale) out.set(g.game ?? g.id, g);
  for (const g of parsed) if (!out.has(g.game ?? g.id) && g.lang === DEFAULT_LOCALE) out.set(g.game ?? g.id, g);
  return [...out.values()];
}

// ---------- Nạp dữ liệu lúc build ----------

function idFromKey(key: string): string {
  return key.split('/').at(-1)!.replace(/(\.ref)?\.json$/, '');
}

/** Nạp spec, spec-diff và ref từ `games/` (lúc build). */
export function loadDetailSources(guides: GuideInfo[], playable: string[]): DetailSources {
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
  // Glob: chưa có `links.json` thì chỉ là không có liên kết.
  const linkFiles = import.meta.glob<Record<string, ExternalLink[]>>('../../../../games/links.json', { eager: true, import: 'default' });
  return { specs, diffs, refs, guides, playable, links: Object.values(linkFiles)[0] ?? {} };
}

/** Nạp dữ liệu từ `games/` rồi dựng chi tiết theo ngôn ngữ. */
export function loadLineageView(lineage: Lineage, guides: GuideInfo[], playable: string[], locale: Locale = DEFAULT_LOCALE): LineageView {
  return buildLineageView(lineage, loadDetailSources(guides, playable), locale);
}
