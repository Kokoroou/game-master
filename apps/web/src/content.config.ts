import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const scale = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);

const schema = z.object({
  title: z.string(),
  /** Id game trong engine (`mnk`, `mnk-gravity`, `ludo`, `harvest`, `kalah`, `o-an-quan`, `dots-and-boxes`, `nine-mens-morris`, `reversi`, `draughts`, `co-ganh`, `oware`, `breakthrough`, `fox-and-hounds`, `alquerque`, `fanorona`, `fox-and-geese`, `bagh-chal`, `tafl`, `chess`, `xiangqi`, `shatranj`, `makruk`, `nim`, `congkak`, `snakes-and-ladders`, `royal-game-of-ur`, `game-of-the-goose`), khác với slug của trang hướng dẫn (`caro`, `ludo`…). */
  game: z.enum(['mnk', 'mnk-gravity', 'ludo', 'harvest', 'kalah', 'o-an-quan', 'dots-and-boxes', 'nine-mens-morris', 'reversi', 'draughts', 'co-ganh', 'oware', 'breakthrough', 'fox-and-hounds', 'alquerque', 'fanorona', 'fox-and-geese', 'bagh-chal', 'tafl', 'chess', 'xiangqi', 'shatranj', 'makruk', 'nim', 'congkak', 'snakes-and-ladders', 'royal-game-of-ur', 'game-of-the-goose']).optional(),
  summary: z.string(),
  order: z.number(),
  status: z.enum(['available', 'soon']).default('available'),
  /** Giá trị trung tính cho "tóm tắt bằng biểu tượng"; nhãn do `lib/guideMeta.ts` render theo ngôn ngữ. */
  meta: z
    .object({
      players: z.object({ min: z.number().int(), max: z.number().int() }),
      duration: z.object({ min: z.number(), max: z.number() }),
      balance: z.enum(['fair', 'slight-first', 'first-advantage', 'unknown']),
      balanceBasis: z.enum(['measured', 'published', 'estimate']),
      luck: scale,
      complexity: scale,
      age: z.number().int(),
    })
    .optional(),
});

// Hai bộ sưu tập cùng schema: `guide` là tiếng Việt (id = slug, ví dụ `caro`), `guideEn` là tiếng Anh (cùng slug).
const guide = defineCollection({ loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/guide/vi' }), schema });
const guideEn = defineCollection({ loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/guide/en' }), schema });

export const collections = { guide, guideEn };
