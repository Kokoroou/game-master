/**
 * Đọc `docs/api/openapi.yaml` lúc build thành mô hình để vẽ phần tra cứu endpoint của `/developers`.
 * Không tự thêm nội dung: mọi mô tả lấy nguyên từ file nguồn.
 */
import { parse } from 'yaml';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

type Json = Record<string, unknown>;

export interface TypeRef {
  label: string;
  /** Tên schema trong `components.schemas`, để liên kết tới bảng của nó. */
  ref?: string;
}

export interface Field {
  name: string;
  types: TypeRef[];
  required: boolean;
  description?: string;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  maxItems?: number;
}

export interface Shape {
  fields: Field[];
  /** `oneOf` chỉ gồm `required`: body cần đúng một trong các nhóm trường này. */
  exactlyOne: string[];
  /** Không nhận trường lạ. */
  closed: boolean;
}

export interface Response {
  status: string;
  description: string;
  schema?: string;
  fields: Field[];
  codes: string[];
}

export interface Operation {
  id: string;
  method: string;
  path: string;
  summary: string;
  description?: string;
  auth: string[];
  params: (Field & { in: string })[];
  body?: Shape & { required: boolean; examples: string[] };
  responses: Response[];
}

export interface Named extends Shape {
  name: string;
  /** Có khi schema không phải object (ví dụ enum, `oneOf`). */
  types: TypeRef[];
  description?: string;
}

export interface Header {
  name: string;
  description: string;
  types: TypeRef[];
}

export interface ApiModel {
  tags: { name: string; description?: string; operations: Operation[] }[];
  /** Schema xuất hiện trong phản hồi hoặc trong trường của body. */
  schemas: Named[];
  securitySchemes: { name: string; description: string }[];
  headers: Header[];
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Json => (isObject(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);
const refName = (v: Json): string | undefined => (typeof v.$ref === 'string' ? v.$ref.split('/').pop() : undefined);

export function parseApi(source: string): ApiModel {
  const doc = obj(parse(source));
  const components = obj(doc.components);
  const used = new Set<string>();

  /** Đi theo `$ref` nội bộ; ref hỏng thì dừng build thay vì vẽ thiếu. */
  function deref(value: unknown): Json {
    const node = obj(value);
    if (typeof node.$ref !== 'string') return node;
    let target: unknown = doc;
    for (const part of node.$ref.replace(/^#\//, '').split('/')) target = obj(target)[part];
    if (!isObject(target)) throw new Error(`openapi.yaml: $ref không tồn tại: ${node.$ref}`);
    return deref(target);
  }

  function typesOf(value: unknown): TypeRef[] {
    const schema = obj(value);
    const ref = refName(schema);
    if (ref) {
      used.add(ref);
      return [{ label: ref, ref }];
    }
    if (schema.oneOf) return list(schema.oneOf).flatMap(typesOf);
    if (schema.enum) return list(schema.enum).map((v) => ({ label: JSON.stringify(v) }));
    const types = Array.isArray(schema.type) ? (schema.type as string[]) : [String(schema.type ?? 'object')];
    return types.flatMap((type): TypeRef[] => {
      if (type === 'array') return typesOf(schema.items).map((t) => ({ ...t, label: `${t.label}[]` }));
      if (type === 'object' && isObject(schema.additionalProperties)) {
        return typesOf(schema.additionalProperties).map((t) => ({ ...t, label: `map<string, ${t.label}>` }));
      }
      return [{ label: schema.format ? `${type} (${String(schema.format)})` : type }];
    });
  }

  function fieldOf(name: string, value: unknown, required: boolean, description?: unknown): Field {
    const schema = obj(value);
    return {
      name,
      types: typesOf(schema),
      required,
      description: text(description ?? schema.description),
      default: schema.default,
      minimum: num(schema.minimum),
      maximum: num(schema.maximum),
      minLength: num(schema.minLength),
      maxLength: num(schema.maxLength),
      maxItems: num(schema.maxItems),
    };
  }

  /** Trường của một object, gồm cả object lồng tại chỗ (`error.code`, `sessions[].ply`). */
  function fieldsOf(value: unknown, prefix = ''): Field[] {
    const schema = obj(value);
    const required = new Set(list(schema.required));
    return Object.entries(obj(schema.properties)).flatMap(([key, raw]) => {
      const child = obj(raw);
      const field = fieldOf(prefix + key, child, required.has(key));
      if (child.properties) return [field, ...fieldsOf(child, `${prefix}${key}.`)];
      const items = obj(child.items);
      return items.properties ? [{ ...field, types: [{ label: 'object[]' }] }, ...fieldsOf(items, `${prefix}${key}[].`)] : [field];
    });
  }

  const shapeOf = (value: unknown): Shape => {
    const schema = obj(value);
    return {
      fields: fieldsOf(schema),
      exactlyOne: list(schema.oneOf).flatMap((o) => (obj(o).required ? [list(obj(o).required).join(', ')] : [])),
      closed: schema.additionalProperties === false,
    };
  };

  const contentOf = (node: Json): Json => obj(obj(node.content)['application/json']);
  const exampleValues = (content: Json): unknown[] => Object.values(obj(content.examples)).map((e) => obj(e).value);

  function responseOf(status: string, value: unknown): Response {
    const node = deref(value);
    const content = contentOf(node);
    const schema = obj(content.schema);
    const ref = refName(schema);
    const isError = Number(status) >= 400;
    if (ref) used.add(ref);
    return {
      status,
      description: text(node.description) ?? '',
      schema: ref,
      fields: ref ? [] : fieldsOf(schema),
      codes: isError
        ? exampleValues(content).flatMap((v) => {
            const code = obj(obj(v).error).code;
            return typeof code === 'string' ? [code] : [];
          })
        : [],
    };
  }

  const defaultAuth = list(doc.security);
  const paramOf = (value: unknown) => {
    const p = deref(value);
    return { ...fieldOf(String(p.name), p.schema, p.required === true, p.description), in: String(p.in) };
  };

  const operations = Object.entries(obj(doc.paths)).flatMap(([path, rawPath]) => {
    const item = obj(rawPath);
    return METHODS.filter((m) => item[m]).map((method) => {
      const op = obj(item[method]);
      const request = obj(op.requestBody);
      const content = contentOf(request);
      const operation: Operation = {
        id: String(op.operationId),
        method: method.toUpperCase(),
        path,
        summary: text(op.summary) ?? '',
        description: text(op.description),
        auth: list(op.security ?? defaultAuth).flatMap((s) => Object.keys(obj(s))),
        params: [...list(item.parameters), ...list(op.parameters)].map(paramOf),
        body: op.requestBody
          ? {
              ...shapeOf(deref(content.schema)),
              required: request.required === true,
              examples: exampleValues(content).map((v) => JSON.stringify(v)),
            }
          : undefined,
        responses: Object.entries(obj(op.responses)).map(([status, r]) => responseOf(status, r)),
      };
      return { tag: String(list(op.tags)[0] ?? ''), operation };
    });
  });

  const tags = list(doc.tags).map((raw) => {
    const tag = obj(raw);
    const name = String(tag.name);
    return { name, description: text(tag.description), operations: operations.filter((o) => o.tag === name).map((o) => o.operation) };
  });
  const listed = tags.reduce((n, t) => n + t.operations.length, 0);
  if (listed !== operations.length) throw new Error('openapi.yaml: có operation không thuộc tag nào trong `tags`');

  // `used` lớn thêm khi đọc trường của schema, nên duyệt tới khi hết.
  const all = obj(components.schemas);
  const named = new Map<string, Named>();
  for (const name of used) {
    const schema = obj(all[name]);
    if (!all[name]) throw new Error(`openapi.yaml: không có schema ${name}`);
    const shape = shapeOf(schema);
    named.set(name, {
      name,
      ...shape,
      types: schema.properties ? [] : typesOf(schema),
      description: text(schema.description),
    });
  }
  const order = Object.keys(all);

  return {
    tags,
    schemas: [...named.values()].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)),
    securitySchemes: Object.entries(obj(components.securitySchemes)).map(([name, s]) => ({
      name,
      description: text(obj(s).description) ?? '',
    })),
    headers: Object.entries(obj(components.headers)).map(([name, h]) => ({
      name,
      description: text(obj(h).description) ?? '',
      types: typesOf(obj(h).schema),
    })),
  };
}

/** Mọi câu chữ của nguồn mà trang hiển thị, để kiểm bản dịch đủ. */
export function sourceTexts(api: ApiModel): string[] {
  const fields = (fs: Field[]) => fs.map((f) => f.description);
  const all = [
    ...api.tags.flatMap((t) => [
      t.name,
      t.description,
      ...t.operations.flatMap((o) => [
        o.summary,
        o.description,
        ...fields(o.params),
        ...fields(o.body?.fields ?? []),
        ...o.responses.flatMap((r) => [r.description, ...fields(r.fields)]),
      ]),
    ]),
    ...api.schemas.flatMap((s) => [s.description, ...fields(s.fields)]),
    ...api.securitySchemes.map((s) => s.description),
    ...api.headers.map((h) => h.description),
  ];
  return [...new Set(all.filter((s): s is string => !!s))];
}
