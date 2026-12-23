import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';

/** Nút trang trước / sau dùng chung cho các bảng của trang quản trị. */
export default function AdminPager({ locale, page, pageSize, total, onPage }: { locale: Locale; page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const t = account[locale];
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav className="admin-pager" aria-label={t.pagination}>
      <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>{t.prevPage}</button>
      <span aria-live="polite">{fmt(t.pageOf, { page, pages, total })}</span>
      <button type="button" className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>{t.nextPage}</button>
    </nav>
  );
}
