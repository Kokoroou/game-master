import { useEffect, useState } from 'react';
import type { Locale } from '../i18n';
import { studio } from '../i18n/studio';
import type { JobStatus } from '../lib/studio';
import { useAdminL } from './adminCommon';
import Donut, { Legend, type VizColor } from './ui/Donut';
import type { IconName } from './ui/Icon';
import StatusIcon, { type Tone } from './ui/StatusIcon';

interface Row {
  id: string;
  title: string;
  status: JobStatus;
  worker: string | null;
  attempts: number;
  createdAt: number;
  displayName: string;
}

const TEXT = {
  vi: { heading: 'Hàng đợi đánh giá', note: '100 việc mới nhất.', cols: ['Việc', 'Người gửi', 'Trạng thái', 'Máy chạy', 'Lần thử', 'Tạo lúc'] },
  en: { heading: 'Evaluation queue', note: 'The latest 100 jobs.', cols: ['Job', 'User', 'Status', 'Runner', 'Attempts', 'Created'] },
};
const STATUS: { id: JobStatus; icon: IconName; tone: Tone; color: VizColor }[] = [
  { id: 'queued', icon: 'clock', tone: 'warn', color: 'warn' },
  { id: 'running', icon: 'refresh', tone: 'accent', color: 'accent' },
  { id: 'done', icon: 'check', tone: 'ok', color: 'ok' },
  { id: 'failed', icon: 'error', tone: 'danger', color: 'danger' },
  { id: 'cancelled', icon: 'close', tone: 'neutral', color: 'draw' },
];

/** Hàng đợi đánh giá của Studio (100 việc mới nhất). */
export default function AdminStudio({ locale }: { locale: Locale }) {
  const { t, api, time, errorText } = useAdminL(locale);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ jobs: Row[] }>('/api/admin/studio/jobs').then(
      (r) => setRows(r.jobs),
      (e: unknown) => setError(errorText(e)),
    );
  }, []);
  const text = TEXT[locale];
  const name = studio[locale].status;
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!rows) return <p role="status">{t.loading}</p>;
  const parts = STATUS.map((s) => ({ ...s, value: rows.filter((r) => r.status === s.id).length, label: name[s.id] })).filter((s) => s.value > 0);
  const summary = parts.map((s) => `${s.label} ${s.value}`).join(', ');
  return (
    <section className="card card-pad">
      <h2>{text.heading}</h2>
      {rows.length === 0 ? (
        <p>{studio[locale].noJobs}</p>
      ) : (
        <>
          <div className="admin-viz">
            <Donut segments={parts.map((s) => ({ value: s.value, color: s.color, label: `${s.label} ${s.value}` }))} label={summary}>{rows.length}</Donut>
            <Legend items={parts.map((s) => ({ color: s.color, label: `${s.label} ${s.value}` }))} />
          </div>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={text.heading}>
            <table className="data-table admin-table">
              <thead>
                <tr>{text.cols.map((h) => <th key={h} scope="col">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((j) => {
                  const s = STATUS.find((x) => x.id === j.status)!;
                  return (
                    <tr key={j.id}>
                      <th scope="row">{j.title}</th>
                      <td>{j.displayName}</td>
                      <td><StatusIcon icon={s.icon} tone={s.tone} label={name[j.status]} /></td>
                      <td>{j.worker ?? '—'}</td>
                      <td>{j.attempts}</td>
                      <td>{time(j.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint">{text.note}</p>
        </>
      )}
    </section>
  );
}
