import { useEffect, useState } from 'react';
import { INTL_TAG, type Locale } from '../i18n';
import { studio } from '../i18n/studio';
import { adminFetch } from '../lib/admin';
import type { JobStatus } from '../lib/studio';

interface Row {
  id: string;
  title: string;
  status: JobStatus;
  worker: string | null;
  attempts: number;
  createdAt: number;
  displayName: string;
}

const HEAD = {
  vi: ['Việc', 'Người gửi', 'Trạng thái', 'Máy chạy', 'Lần thử', 'Tạo lúc'],
  en: ['Job', 'User', 'Status', 'Runner', 'Attempts', 'Created'],
};

/** Hàng đợi đánh giá của Studio (100 việc mới nhất). */
export default function AdminStudio({ locale }: { locale: Locale }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    adminFetch<{ jobs: Row[] }>('/api/admin/studio/jobs', { locale }).then(
      (r) => setRows(r.jobs),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  }, []);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!rows) return <p className="muted" role="status">…</p>;
  if (rows.length === 0) return <p className="muted">{studio[locale].noJobs}</p>;
  return (
    <div className="table-scroll" tabIndex={0}>
      <table>
        <thead>
          <tr>{HEAD[locale].map((h) => <th key={h} scope="col">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((j) => (
            <tr key={j.id}>
              <td>{j.title}</td>
              <td>{j.displayName}</td>
              <td>{studio[locale].status[j.status]}</td>
              <td>{j.worker ?? '—'}</td>
              <td>{j.attempts}</td>
              <td>{new Date(j.createdAt).toLocaleString(INTL_TAG[locale])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
