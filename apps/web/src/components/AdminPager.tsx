import { fmt, type Locale } from '../i18n';
import { account } from '../i18n/account';
import IconButton from './ui/IconButton';

/** Nút trang trước / sau dùng chung cho các bảng của trang quản trị. */
export default function AdminPager({ locale, page, pageSize, total, onPage }: { locale: Locale; page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const t = account[locale];
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav className="admin-pager" aria-label={t.pagination}>
      <IconButton size="sm" icon="chevronLeft" label={t.prevPage} disabled={page <= 1} onClick={() => onPage(page - 1)} />
      <span aria-live="polite">{fmt(t.pageOf, { page, pages, total })}</span>
      <IconButton size="sm" icon="chevronRight" label={t.nextPage} disabled={page >= pages} onClick={() => onPage(page + 1)} />
    </nav>
  );
}
