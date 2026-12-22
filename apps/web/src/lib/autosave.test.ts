import { describe, expect, it, vi } from 'vitest';
import { ArchiveError } from './archive';
import { AutoSaver, type SaveStatus } from './autosave';

const job = (id: string, moves: number) => ({ id, moves, body: `${id}:${moves}` });
const settle = () => new Promise((r) => setTimeout(r));

function setup(send = vi.fn(async (_body: string, _keepalive: boolean) => ({ expiresAt: 7 }))) {
  const log: SaveStatus[] = [];
  return { saver: new AutoSaver(send, (s) => log.push(s)), send, log, bodies: () => send.mock.calls.map(([b]) => b) };
}

describe('AutoSaver', () => {
  it('không gửi lại cùng một ván khi chưa có nước mới', async () => {
    const { saver, bodies, log } = setup();
    void saver.save(job('a', 3), true);
    await saver.save(job('a', 3));
    await settle();
    await saver.save(job('a', 5));
    expect(bodies()).toEqual(['a:3', 'a:5']);
    expect(log.at(-1)).toEqual({ id: 'a', state: 'saved', expiresAt: 7 });
  });

  it('ván mở lại từ lịch sử chỉ gửi khi đi tiếp', async () => {
    const { saver, bodies } = setup();
    saver.mark('a', 4);
    await saver.save(job('a', 4));
    await saver.save(job('a', 5));
    expect(bodies()).toEqual(['a:5']);
  });

  it('mất mạng: báo lỗi, không ném, gửi lại khi có mạng', async () => {
    const { saver, send, bodies, log } = setup();
    send.mockRejectedValueOnce(new TypeError('offline'));
    await saver.save(job('a', 3));
    expect(log.at(-1)).toEqual({ id: 'a', state: 'error', message: 'offline' });
    saver.retryFailed();
    await settle();
    expect(bodies()).toEqual(['a:3', 'a:3']);
    expect(log.at(-1)).toMatchObject({ state: 'saved' });
  });

  it('ván lỗi tạm thời được gửi lại sau lần lưu thành công kế tiếp; ván bị từ chối thì không', async () => {
    const { saver, send, bodies } = setup();
    send.mockRejectedValueOnce(new ArchiveError(503, 'bận')).mockRejectedValueOnce(new ArchiveError(422, 'sai'));
    await saver.save(job('a', 3));
    await saver.save(job('b', 3));
    await saver.save(job('c', 3));
    await settle();
    expect(bodies()).toEqual(['a:3', 'b:3', 'c:3', 'a:3']);
    saver.retry('b');
    await settle();
    expect(bodies().at(-1)).toBe('b:3');
  });
});
