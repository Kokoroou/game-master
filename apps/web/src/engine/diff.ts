/**
 * Dựng spec đầy đủ của một biến thể cấu trúc (`games/<gốc>/variants/<id>.json`, ADR 0006) để nạp vào engine WASM.
 * Đây chỉ là phép biến đổi JSON (JSON Patch có bộ chọn `@id`), làm theo đúng `gm_core::diff::apply_diff`; engine
 * vẫn kiểm schema, biên dịch và băm spec kết quả như mọi spec khác. Không có logic luật ở đây.
 *
 * Gói WASM hiện chưa có hàm áp diff; khi có thì nên dùng hàm đó thay cho module này.
 */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type JsonObject = { [k: string]: Json };

export interface DiffOp {
  op: 'add' | 'remove' | 'replace' | 'test';
  path: string;
  value?: Json;
}

export interface SpecDiff {
  diff_version: string;
  id: string;
  name: string;
  description?: string;
  base: string;
  base_hash?: string;
  relation_note?: string;
  ops: DiffOp[];
}

const isObject = (v: Json | undefined): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

function parsePath(path: string): string[] {
  if (path === '') return [];
  if (!path.startsWith('/')) throw new Error('path must start with `/`');
  return path
    .slice(1)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
}

/** Chỉ số phần tử mảng được chọn bởi `seg` (số hoặc `@key`: so `id`, phần tử không có `id` thì so `name`). */
function select(xs: Json[], seg: string): number {
  if (seg.startsWith('@')) {
    const key = seg.slice(1);
    const found = xs.flatMap((x, i) => {
      if (!isObject(x)) return [];
      const hit = 'id' in x ? x['id'] === key : x['name'] === key;
      return hit ? [i] : [];
    });
    if (found.length === 0) throw new Error(`no element with id \`${key}\``);
    if (found.length > 1) throw new Error(`several elements with id \`${key}\``);
    return found[0]!;
  }
  if (!/^\d+$/.test(seg)) throw new Error(`\`${seg}\` is not an array index or \`@id\``);
  const i = Number(seg);
  if (i >= xs.length) throw new Error(`index ${i} out of range`);
  return i;
}

function walk(root: Json, segs: readonly string[]): Json {
  let v = root;
  for (const seg of segs) {
    if (Array.isArray(v)) v = v[select(v, seg)]!;
    else if (isObject(v)) {
      if (!(seg in v)) throw new Error(`no key \`${seg}\``);
      v = v[seg]!;
    } else throw new Error(`cannot index a scalar with \`${seg}\``);
  }
  return v;
}

const clone = <T extends Json>(v: T): T => structuredClone(v);

function sameJson(a: Json, b: Json): boolean {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]!));
  if (isObject(a)) {
    if (!isObject(b)) return false;
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => k in b && sameJson(a[k]!, b[k]!));
  }
  return a === b;
}

function applyOp(root: Json, op: DiffOp): Json {
  const segs = parsePath(op.path);
  if (op.op === 'test') {
    if (!sameJson(walk(root, segs), op.value ?? null)) throw new Error('test failed');
    return root;
  }
  const last = segs[segs.length - 1];
  if (last === undefined) {
    if (op.op === 'replace') return clone(op.value ?? null);
    throw new Error('only `replace` and `test` may target the root');
  }
  const parent = walk(root, segs.slice(0, -1));
  if (isObject(parent)) {
    if (op.op === 'add') {
      if (last in parent) throw new Error(`key \`${last}\` already exists`);
      parent[last] = clone(op.value ?? null);
    } else if (op.op === 'remove') {
      if (!(last in parent)) throw new Error(`no key \`${last}\``);
      delete parent[last];
    } else {
      if (!(last in parent)) throw new Error(`no key \`${last}\``);
      parent[last] = clone(op.value ?? null);
    }
  } else if (Array.isArray(parent)) {
    if (op.op === 'add') {
      let i: number;
      if (last === '-') i = parent.length;
      else if (last.startsWith('@')) i = select(parent, last);
      else {
        if (!/^\d+$/.test(last)) throw new Error(`\`${last}\` is not an array index`);
        i = Number(last);
        if (i > parent.length) throw new Error(`index ${i} out of range`);
      }
      parent.splice(i, 0, clone(op.value ?? null));
    } else if (op.op === 'remove') {
      parent.splice(select(parent, last), 1);
    } else {
      parent[select(parent, last)] = clone(op.value ?? null);
    }
  } else {
    throw new Error('parent is not an object or array');
  }
  return root;
}

/**
 * Áp `diff` lên spec gốc `base` (JSON đã parse), trả spec mới (không sửa `base`). Đầu spec theo diff: `id`, `name`,
 * `description` (để trống thì giữ của gốc), `lineage = {variant_of, relation_note}` (không tính vào mã băm).
 * Không kiểm `base_hash` (cần hàm băm của engine); engine kiểm phần còn lại khi nạp spec.
 */
export function applyDiff<T extends object>(base: T, diff: SpecDiff): T {
  if (diff.diff_version !== '0') throw new Error(`unsupported diff_version \`${diff.diff_version}\``);
  const baseId = (base as { id?: unknown }).id;
  if (diff.base !== baseId) throw new Error(`diff \`${diff.id}\` is for base \`${diff.base}\`, not \`${String(baseId)}\``);
  let value = clone(base as unknown as Json);
  diff.ops.forEach((op, i) => {
    try {
      value = applyOp(value, op);
    } catch (e) {
      throw new Error(`diff \`${diff.id}\`: op ${i} \`${op.path}\`: ${(e as Error).message}`);
    }
  });
  if (!isObject(value)) throw new Error(`diff \`${diff.id}\`: result is not an object`);
  value['id'] = diff.id;
  value['name'] = diff.name;
  if (diff.description) value['description'] = diff.description;
  value['lineage'] = { variant_of: diff.base, relation_note: diff.relation_note ?? '' };
  return value as unknown as T;
}
