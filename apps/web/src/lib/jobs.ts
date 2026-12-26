/** Tiến độ đấu của từng thang, ghép từ kế hoạch, bảng chia việc và bản xếp hạng đã tải lên. */
import type { Lot, LotBoard } from './admin';
import type { Ratings } from './botRatings';
import { JOB_HOURS, JOB_THREADS, PLANNED } from './plan';

export interface ScaleJob {
  scaleId: string;
  done: number;
  total: number;
  /** Số lô đang giữ và còn hạn. */
  running: number;
  /** Giờ còn lại trên một máy `JOB_THREADS` luồng; `null` khi chưa đo được hết. */
  hoursLeft: number | null;
  /** Số job nên chạy song song để xong trong một phiên; `null` khi chưa ước được. */
  jobs: number | null;
}

export function scaleJob(scaleId: string, board: LotBoard | null, ratings: Ratings | undefined): ScaleJob {
  const rows = board?.scales.filter((s) => s.scale === scaleId) ?? [];
  const server = rows[rows.length - 1];
  const uploaded = ratings?.scales.find((s) => s.id === scaleId)?.pairs ?? [];
  const played = uploaded.reduce((n, p) => n + p.results.length - (p.results.split('-').length - 1), 0);
  const total = Math.max(PLANNED.get(scaleId) ?? 0, server?.total ?? 0);
  const done = Math.min(total, Math.max(played, server?.done ?? 0));
  const measured = server && server.unmeasured === 0 && server.done + server.unmeasured > 0 && server.total >= total;
  const hoursLeft = done >= total ? 0 : measured ? (server.msLeft ?? 0) / JOB_THREADS / 3_600_000 : null;
  return {
    scaleId,
    done,
    total,
    running: board?.open.filter((l: Lot) => l.scale === scaleId && l.state === 'claimed').length ?? 0,
    hoursLeft,
    jobs: hoursLeft === null ? null : Math.ceil(hoursLeft / JOB_HOURS),
  };
}
