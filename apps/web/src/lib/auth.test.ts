import { describe, expect, it } from 'vitest';
import { apiErrorText, authErrorText, loginHref, providerLoginHref, safeNext } from './auth';

describe('safeNext với tiền tố ngôn ngữ', () => {
  it('chấp nhận /en/...', () => {
    expect(safeNext('/en/play?game=ludo')).toBe('/en/play?game=ludo');
    expect(safeNext('/en')).toBe('/en');
    expect(safeNext('/en/guide/caro#rules')).toBe('/en/guide/caro#rules');
  });
  it('loại trang đăng nhập và đường dẫn nguy hiểm, trả về fallback', () => {
    for (const bad of ['/en/login', '/en/login?next=/x', '//evil.com', 'https://x', '/api/me', '/login', '/\\x', null, '']) {
      expect(safeNext(bad, '/en/play')).toBe('/en/play');
    }
  });
  it('không nhầm /en/loginx hay /english là trang đăng nhập', () => {
    expect(safeNext('/en/logins')).toBe('/en/logins');
    expect(safeNext('/english')).toBe('/english');
  });
});

describe('loginHref', () => {
  it('giữ ngôn ngữ và next có tiền tố', () => {
    expect(loginHref('/en/play', 'en')).toBe('/en/login?next=%2Fen%2Fplay');
    expect(loginHref('/play')).toBe('/login?next=%2Fplay');
    expect(loginHref(undefined, 'en')).toBe('/en/login');
    expect(loginHref('//evil', 'en')).toBe('/en/login');
  });
  it('providerLoginHref giữ next /en', () => {
    expect(providerLoginHref('google', '/en/play')).toBe('/api/auth/google/login?next=%2Fen%2Fplay');
  });
});

describe('thông báo lỗi theo ngôn ngữ', () => {
  it('lỗi OAuth và mạng', () => {
    expect(authErrorText('access_denied', 'en')).toMatch(/cancel/i);
    expect(authErrorText('zzz', 'vi')).toMatch(/không thành công/);
    expect(apiErrorText({ code: 'network', message: '', status: 0 }, 'en')).toMatch(/Could not reach/);
    expect(apiErrorText({ code: 'http_error', message: '', status: 502 }, 'vi')).toContain('502');
    expect(apiErrorText({ code: 'x', message: 'Từ máy chủ', status: 422 }, 'en')).toBe('Từ máy chủ');
  });
});
