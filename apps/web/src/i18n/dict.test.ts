import { describe, expect, it } from 'vitest';
import { account } from './account';
import { adminOverview } from './adminOverview';
import { apiKeys } from './apiKeys';
import { home } from './home';
import { online } from './online';
import { site } from './site';
import { tryApi } from './tryApi';

/** Mọi khoá (kể cả lồng) phải có ở cả vi và en, và mẫu `{biến}` phải giống nhau. */
function flat(v: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof v === 'string') out.set(prefix, v);
  else if (Array.isArray(v)) v.forEach((x, i) => flat(x, `${prefix}[${i}]`).forEach((s, k) => out.set(k, s)));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) flat(x, prefix ? `${prefix}.${k}` : k).forEach((s, kk) => out.set(kk, s));
  return out;
}
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe.each([
  ['site', site],
  ['home', home],
  ['account', account],
  ['adminOverview', adminOverview],
  ['apiKeys', apiKeys],
  ['online', online],
  ['tryApi', tryApi],
])('từ điển %s', (_name, dict) => {
  const vi = flat(dict.vi);
  const en = flat(dict.en);
  it('vi và en có cùng bộ khoá', () => {
    // `gameFallback` của home chỉ có ở en (vi dùng nội dung hướng dẫn).
    const strip = (m: Map<string, string>) => [...m.keys()].filter((k) => !k.startsWith('gameFallback')).sort();
    expect(strip(en)).toEqual(strip(vi));
  });
  it('biến {…} khớp nhau', () => {
    for (const [k, s] of vi) if (en.has(k)) expect(vars(en.get(k)!), k).toEqual(vars(s));
  });
  it('không có chuỗi rỗng', () => {
    for (const [k, s] of [...vi, ...en]) expect(s.length, k).toBeGreaterThan(0);
  });
});
