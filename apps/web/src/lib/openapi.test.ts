import { describe, expect, it } from 'vitest';
import source from '../../../../docs/api/openapi.yaml?raw';
import { openapiEn } from '../i18n/openapiEn';
import { parseApi, sourceTexts } from './openapi';

const api = parseApi(source);
const operations = api.tags.flatMap((t) => t.operations);
const byId = (id: string) => operations.find((o) => o.id === id)!;

/** Route thật của API v1, đọc từ mã nguồn. */
const appSource = Object.values(
  import.meta.glob<string>('../../../api/src/v1/core/app.ts', { query: '?raw', import: 'default', eager: true }),
)[0]!;

describe('parseApi', () => {
  it('tra cứu có đúng các route của API v1', () => {
    const routes = [...appSource.matchAll(/app\.(get|post|put|patch|delete)\("([^"]+)"/g)].map(
      (m) => `${m[1]!.toUpperCase()} /api/v1${m[2]!.replace(/:(\w+)/g, '{$1}')}`,
    );
    const documented = operations.filter((o) => o.path.startsWith('/api/v1/')).map((o) => `${o.method} ${o.path}`);
    expect(documented.sort()).toEqual(routes.sort());
  });

  it('đọc tham số của path, trường body và phản hồi', () => {
    const suggest = byId('suggest');
    expect(suggest.params.map((p) => [p.name, p.in, p.required])).toEqual([['id', 'path', true]]);
    expect(suggest.body!.fields.map((f) => f.name)).toEqual(['revision', 'ply', 'moves', 'tier', 'bot', 'top']);
    expect(suggest.body!.fields.find((f) => f.name === 'top')).toMatchObject({ default: 3, minimum: 1, maximum: 20 });
    expect(suggest.body!.fields.find((f) => f.name === 'moves')!.types).toEqual([{ label: 'MoveEntry[]', ref: 'MoveEntry' }]);
    expect(suggest.responses[0]).toMatchObject({ status: '200', schema: 'SuggestResponse' });
    expect(suggest.responses.find((r) => r.status === '429')!.codes).toEqual(['rate_limited', 'out_of_credits']);
  });

  it('giữ ràng buộc "đúng một trong" và trường lồng nhau', () => {
    expect(byId('createSession').body!.exactlyOne).toEqual(['game', 'transcript']);
    expect(api.schemas.find((s) => s.name === 'Error')!.fields.map((f) => f.name)).toContain('error.code');
    expect(byId('createApiKey').responses[0]!.fields.map((f) => f.name)).toEqual(['apiKey', 'key']);
    expect(byId('listApiKeys').auth).toEqual(['session']);
    expect(byId('listGames').auth).toEqual(['apiKey']);
  });

  it('mọi liên kết kiểu đều có bảng tương ứng', () => {
    const names = new Set(api.schemas.map((s) => s.name));
    const refs = [...operations.flatMap((o) => o.body?.fields ?? []), ...api.schemas.flatMap((s) => s.fields)]
      .flatMap((f) => f.types)
      .flatMap((t) => (t.ref ? [t.ref] : []));
    expect(refs.filter((r) => !names.has(r))).toEqual([]);
  });

  it('dừng khi $ref hỏng', () => {
    expect(() => parseApi(source.replace('"#/components/responses/AccountLocked"', '"#/components/responses/Missing"'))).toThrow(
      /Missing/,
    );
  });

  it('mọi câu của nguồn đều có bản tiếng Anh, không còn bản dịch thừa', () => {
    const texts = sourceTexts(api);
    expect(texts.filter((t) => !openapiEn[t])).toEqual([]);
    expect(Object.keys(openapiEn).filter((k) => !texts.includes(k))).toEqual([]);
  });
});
