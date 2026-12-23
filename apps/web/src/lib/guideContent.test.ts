import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUIDE_DIAGRAMS } from './guideDiagrams';
import { GUIDE_FACTS } from './guideFacts';

const slugs = (locale: 'vi' | 'en') =>
  readdirSync(new URL(`../content/guide/${locale}/`, import.meta.url))
    .map((f) => f.replace(/\.mdx?$/, ''))
    .sort();

describe('nhìn nhanh và sơ đồ của Hướng dẫn', () => {
  it('mọi trang game có đủ ba ý, cả hai ngôn ngữ, ngắn gọn', () => {
    expect(Object.keys(GUIDE_FACTS).sort()).toEqual(slugs('vi'));
    expect(Object.keys(GUIDE_FACTS).sort()).toEqual(slugs('en'));
    for (const [slug, facts] of Object.entries(GUIDE_FACTS))
      for (const text of [...facts.vi, ...facts.en]) {
        expect(text.length, `${slug}: ${text}`).toBeGreaterThan(0);
        expect(text.length, `${slug}: ${text}`).toBeLessThanOrEqual(60);
      }
  });

  it('sơ đồ chỉ gắn với trang có thật; bàn vẽ đúng kích thước đã khai', () => {
    for (const [slug, diagrams] of Object.entries(GUIDE_DIAGRAMS)) {
      expect(slugs('vi'), slug).toContain(slug);
      for (const d of diagrams) {
        expect(d.title.vi && d.title.en, slug).toBeTruthy();
        if (d.type !== 'board') continue;
        const b = d.board;
        if (b.pieces) {
          expect(b.pieces.length, `${slug}: ${d.title.vi}`).toBe(b.h);
          for (const row of b.pieces) expect(row.length, `${slug}: ${d.title.vi}`).toBe(b.w);
        }
        for (const [x, y] of [...(b.chars ?? []), ...(b.men ?? [])]) {
          expect(x >= 0 && x < b.w && y >= 0 && y < b.h, `${slug}: quân ngoài bàn`).toBe(true);
        }
      }
    }
  });
});
