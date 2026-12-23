import { describe, expect, it, vi } from 'vitest';
import { createDraft, firstSeatScore, specFileName, studioErrorText, type Play } from './studio';

const rate = (r: number) => ({ rate: r, ci95: [r, r] as [number, number] });

describe('studio', () => {
  it('điểm ghế đi trước tính hoà là nửa', () => {
    const play = { seats: [rate(0.5), rate(0.3)], draws: rate(0.2) } as unknown as Play;
    expect(firstSeatScore(play)).toBeCloseTo(0.6);
  });

  it('tên tệp chỉ gồm chữ không dấu, số và gạch ngang', () => {
    expect(specFileName('Cờ đảo ../ 2')).toBe('co-dao-2.spec.json');
    expect(specFileName('...')).toBe('game.spec.json');
  });

  it('lỗi của máy chủ thành lời theo ngôn ngữ', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { code: 'no_credits', message: 'x' } }), { status: 429 }));
    const r = await createDraft({ title: 't', rules: 'r', mode: 'new', base: null });
    vi.unstubAllGlobals();
    expect(r).toMatchObject({ ok: false, status: 429, code: 'no_credits' });
    if (!r.ok) expect(studioErrorText(r, 'en')).toContain('credits');
  });
});
