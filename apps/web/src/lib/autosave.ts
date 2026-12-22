/**
 * Tự ghi ván vào lịch sử trên máy chủ. Chạy tách khỏi ván: lỗi chỉ đổi trạng thái lưu, không ném ra ngoài. Mỗi ván có một
 * `id`; cùng số nước thì không gửi lại, nên có thể gọi `save` ở mọi thời điểm ván có thể bị bỏ dở.
 */
import { ArchiveError } from './archive';

export interface SaveJob {
  id: string;
  /** Số nước đã đi; máy chủ chỉ nhận bản dài hơn bản đã có. */
  moves: number;
  body: string;
}

export type SaveStatus =
  | { id: string; state: 'saving' }
  | { id: string; state: 'saved'; expiresAt: number }
  | { id: string; state: 'error'; message: string };

type Send = (body: string, keepalive: boolean) => Promise<{ expiresAt: number }>;

/** Lỗi có thể tự hết: mất mạng, máy chủ bận. Lỗi khác (ván bị từ chối, hết phiên đăng nhập) chờ người chơi bấm thử lại. */
function transient(e: unknown): boolean {
  return !(e instanceof ArchiveError) || e.status >= 500 || e.status === 429;
}

export class AutoSaver {
  /** Số nước đã gửi hoặc đang gửi của mỗi ván. */
  private sent = new Map<string, number>();
  private failed = new Map<string, { job: SaveJob; auto: boolean }>();

  constructor(
    private readonly send: Send,
    private readonly onStatus: (s: SaveStatus) => void,
  ) {}

  /** Ván này đã có trên máy chủ (hoặc không cần lưu) tới nước thứ `moves`. */
  mark(id: string, moves: number): void {
    this.sent.set(id, moves);
  }

  /** Có nước nào chưa gửi không. */
  pending(id: string, moves: number): boolean {
    return moves > (this.sent.get(id) ?? 0);
  }

  async save(job: SaveJob, keepalive = false): Promise<void> {
    if (!this.pending(job.id, job.moves)) return;
    const before = this.sent.get(job.id) ?? 0;
    this.sent.set(job.id, job.moves);
    this.failed.delete(job.id);
    this.onStatus({ id: job.id, state: 'saving' });
    try {
      const { expiresAt } = await this.send(job.body, keepalive);
      // Bản mới hơn của ván này đã gửi trong lúc chờ: trạng thái do bản đó quyết định.
      if (this.sent.get(job.id) === job.moves) this.onStatus({ id: job.id, state: 'saved', expiresAt });
      this.retryFailed();
    } catch (e) {
      if (this.sent.get(job.id) !== job.moves) return;
      this.sent.set(job.id, before);
      this.failed.set(job.id, { job, auto: transient(e) });
      this.onStatus({ id: job.id, state: 'error', message: (e as Error).message });
    }
  }

  retry(id: string): void {
    const f = this.failed.get(id);
    if (f) void this.save(f.job);
  }

  /** Gửi lại các ván lỗi tạm thời: khi có mạng trở lại, hoặc sau một lần lưu thành công. */
  retryFailed(): void {
    for (const { job, auto } of [...this.failed.values()]) if (auto) void this.save(job);
  }
}
