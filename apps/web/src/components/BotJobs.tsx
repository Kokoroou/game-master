import { useState } from 'react';
import { fmt, INTL_TAG, type Locale } from '../i18n';
import { botJobs } from '../i18n/botJobs';
import type { LotBoard } from '../lib/admin';
import type { Ratings } from '../lib/botRatings';
import { scaleJob } from '../lib/jobs';
import { jobCommand, PLANNED } from '../lib/plan';
import IconButton from './ui/IconButton';

/** Mỗi thang một hàng: đã đấu bao nhiêu, còn bao lâu, đang có máy nào và lệnh của một job. */
export default function BotJobs({ locale, scales, board, ratings }: {
  locale: Locale;
  scales: { id: string; name: string }[];
  board: LotBoard | null;
  ratings?: Ratings;
}) {
  const t = botJobs[locale];
  const [copied, setCopied] = useState<string | null>(null);
  const num = (n: number) => n.toLocaleString(INTL_TAG[locale]);
  const planned = scales.filter((s) => PLANNED.has(s.id));
  if (planned.length === 0) return null;

  async function copy(id: string, name: string) {
    await navigator.clipboard.writeText(jobCommand(id));
    setCopied(name);
  }

  return (
    <>
      <p className="muted">{t.intro}</p>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={t.allHeading}>
        <table className="data-table admin-table">
          <thead>
            <tr>
              <th scope="col">{t.colGame}</th>
              <th scope="col">{t.colProgress}</th>
              <th scope="col">{t.colLeft}</th>
              <th scope="col">{t.colRunning}</th>
              <th scope="col">{t.colCommand}</th>
            </tr>
          </thead>
          <tbody>
            {planned.map((s) => {
              const j = scaleJob(s.id, board, ratings);
              const text = fmt(t.progress, { done: num(j.done), total: num(j.total) });
              return (
                <tr key={s.id}>
                  <th scope="row">{s.name}</th>
                  <td>
                    <span className="bot-progress">
                      <meter min={0} max={j.total} value={j.done} aria-label={s.name} aria-valuetext={text} />
                      <span className="bot-num">{text}</span>
                    </span>
                  </td>
                  <td>
                    {j.hoursLeft === null ? t.unmeasured : j.hoursLeft === 0 ? t.finished : `${fmt(t.hours, { h: num(Math.max(0.1, Math.round(j.hoursLeft * 10) / 10)) })}, ${fmt(t.jobs, { n: j.jobs ?? 1 })}`}
                  </td>
                  <td>{j.running ? fmt(t.running, { n: j.running }) : t.idle}</td>
                  <td>
                    <span className="bot-command">
                      <code translate="no">{jobCommand(s.id)}</code>
                      <IconButton size="sm" icon="copy" label={fmt(t.copy, { name: s.name })} onClick={() => void copy(s.id, s.name)} />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="admin-note">{t.notebook}</p>
      <p role="status" className="admin-notice">{copied && fmt(t.copied, { name: copied })}</p>
    </>
  );
}
