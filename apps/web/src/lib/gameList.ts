/**
 * Dựng danh sách game cho landing từ collection `guide`, chịu được cả hai cấu trúc:
 *  - hiện tại: mỗi game một file (`mnk`, `ludo`), chưa có bản dịch;
 *  - sắp tới: mỗi ngôn ngữ một thư mục (`vi/caro`, `en/caro`) kèm frontmatter `game: mnk|ludo`.
 */
import { isGameId, type GameId } from '../engine/specs';
import type { Locale } from '../i18n';

export interface GuideEntryLike {
  id: string;
  data: { title: string; summary: string; order: number; status: 'available' | 'soon'; game?: string };
}

const hasLocalePrefix = (id: string) => id.startsWith('vi/') || id.startsWith('en/');

/** Có bản theo ngôn ngữ (id `vi/...` hoặc `en/...`) thì lọc theo ngôn ngữ; chưa có thì giữ nguyên (một bản duy nhất). */
export function entriesForLocale<T extends GuideEntryLike>(entries: T[], locale: Locale): T[] {
  if (!entries.some((e) => hasLocalePrefix(e.id))) return entries;
  return entries.filter((e) => e.id.startsWith(`${locale}/`));
}

/** Id không có tiền tố ngôn ngữ. */
export const baseId = (id: string) => (hasLocalePrefix(id) ? id.slice(3) : id);

/** Game cho `playHref`: frontmatter `game` nếu có, không thì suy từ id. */
export function gameKey(e: GuideEntryLike): GameId {
  const g = e.data.game ?? baseId(e.id);
  return isGameId(g) ? g : 'mnk';
}

/**
 * Slug trang hướng dẫn. TẠM THỜI: trang caro đang đổi slug `mnk` → `caro`, nên ánh xạ cứng ở đây;
 * dọn hàm này sau khi collection mới (id `caro`) được merge.
 */
export function guideSlug(e: GuideEntryLike): string {
  const id = baseId(e.id);
  return id === 'mnk' ? 'caro' : id;
}

/** Entry chưa có bản dịch riêng (id không tiền tố) thì en dùng chuỗi dự phòng trong từ điển. */
export const needsFallback = (e: GuideEntryLike, locale: Locale) => locale === 'en' && !hasLocalePrefix(e.id);
