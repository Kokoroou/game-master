/** Đối chiếu phản hồi thật với docs/api/openapi.yaml. */
import { Validator, type Schema } from "@cfworker/json-schema";
import { expect } from "vitest";
import { parse } from "yaml";
import source from "../../../../docs/api/openapi.yaml?raw";

type Json = Record<string, any>;
const doc = parse(source) as Json;

function deref(node: Json): Json {
  if (typeof node.$ref !== "string") return node;
  return deref((node.$ref as string).slice(2).split("/").reduce((at, k) => at[k], doc));
}

function operation(method: string, path: string): Json {
  for (const [template, item] of Object.entries(doc.paths as Json)) {
    const pattern = new RegExp(`^${template.replace(/\{[^}]+\}/g, "[^/]+")}$`);
    if (pattern.test(path) && item[method.toLowerCase()]) return item[method.toLowerCase()];
  }
  throw new Error(`openapi.yaml không có ${method} ${path}`);
}

function check(schema: Json, value: unknown, what: string) {
  const result = new Validator({ ...schema, components: doc.components } as Schema, "2020-12").validate(value);
  expect(result.errors.map((e) => `${e.instanceLocation}: ${e.error}`), what).toEqual([]);
}

/** Mã lỗi có trong `examples` của phản hồi; mã ngoài danh sách là lệch hợp đồng. */
export async function expectContract(method: string, path: string, res: Response): Promise<any> {
  const what = `${method} ${path} → ${res.status}`;
  const declared = operation(method, path).responses[String(res.status)];
  expect(declared, `${what}: status không có trong openapi.yaml`).toBeDefined();
  const spec = deref(declared);
  for (const name of Object.keys(spec.headers ?? {})) {
    expect(res.headers.get(name), `${what}: thiếu header ${name}`).toMatch(/^\d+$/);
  }
  const text = await res.text();
  const media = spec.content?.["application/json"];
  if (!media) {
    expect(text, what).toBe("");
    return null;
  }
  expect(res.headers.get("Content-Type"), what).toContain("application/json");
  const body = JSON.parse(text);
  check(media.schema, body, what);
  if (res.status >= 400) expect(Object.keys(media.examples), `${what}: mã lỗi lạ`).toContain(body.error.code);
  return body;
}

export function requestSchemaErrors(name: string, value: unknown): boolean {
  const schema = { ...(doc.components.schemas[name] as Json), components: doc.components } as Schema;
  return !new Validator(schema, "2020-12").validate(value).valid;
}
