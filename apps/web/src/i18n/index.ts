/**
 * Song ngữ vi/en. Tiếng Việt là mặc định và nằm ở gốc (`/guide`); tiếng Anh nằm dưới `/en` (`/en/guide`).
 * Mỗi mảng giao diện giữ từ điển riêng (`site.ts`, `play.ts`, `guide.ts`, `lineage.ts`...) dạng `{ vi, en }`;
 * dùng `defineDict` để trình biên dịch bắt thiếu khoá ở một trong hai ngôn ngữ.
 */
export type Locale = 'vi' | 'en';
export const LOCALES: readonly Locale[] = ['vi', 'en'];
export const DEFAULT_LOCALE: Locale = 'vi';

export const isLocale = (v: unknown): v is Locale => v === 'vi' || v === 'en';

/** Ngôn ngữ của một đường dẫn: `/en` và `/en/...` là tiếng Anh, còn lại là tiếng Việt. */
export function localeFromPath(pathname: string): Locale {
  return pathname === '/en' || pathname.startsWith('/en/') ? 'en' : 'vi';
}

/** Bỏ tiền tố ngôn ngữ: `/en/guide` → `/guide`, `/en` → `/`. */
export function stripLocale(pathname: string): string {
  if (pathname === '/en') return '/';
  return pathname.startsWith('/en/') ? pathname.slice(3) : pathname;
}

/** Gắn tiền tố ngôn ngữ vào đường dẫn gốc (bắt đầu bằng `/`, có thể kèm `?query` hoặc `#hash`). */
export function localePath(locale: Locale, path: string): string {
  if (locale === DEFAULT_LOCALE) return path;
  if (path === '/' || path.startsWith('/?') || path.startsWith('/#')) return `/en${path.slice(1)}`;
  return `/en${path}`;
}

/** Cùng trang ở ngôn ngữ kia (giữ nguyên query/hash); trang có slug khác nhau theo ngôn ngữ truyền `altPath` cho Base. */
export function otherLocale(locale: Locale): Locale {
  return locale === 'vi' ? 'en' : 'vi';
}

export type Dict<T> = Record<Locale, T>;

/** Từ điển hai ngôn ngữ phải cùng hình dạng: en bắt buộc có đủ khoá của vi. */
export function defineDict<T extends Record<string, unknown>>(d: { vi: T; en: T }): Dict<T> {
  return d;
}

/** Thay `{name}` trong chuỗi bằng giá trị tương ứng. */
export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** Mã BCP 47 cho `toLocaleString`, `Intl`... */
export const INTL_TAG: Record<Locale, string> = { vi: 'vi-VN', en: 'en-US' };
