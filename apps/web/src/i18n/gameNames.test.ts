import { describe, expect, it } from 'vitest';
import catalog from '../../../../games/catalog.json';
import { REGISTRY } from '../engine/botRegistry';
import { GAME_IDS, isGameId } from '../engine/specs';
import { GAME_ACTIONS } from '../lib/apiGuide';
import { catalogGameId, gameName, SCALE_NAMES, scaleName } from './gameNames';
import { LOCALES } from './index';
import { NODE_NAMES } from './lineage';
import { play } from './play';

const guides = import.meta.glob('../content/guide/*/*.mdx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const field = (text: string, key: string) => text.match(new RegExp(`^${key}: *(.+)$`, 'm'))?.[1]!.trim().replace(/^"(.*)"$/, '$1');

describe.each(LOCALES)('tên game (%s)', (locale) => {
  it('mọi game trên web có tên', () => {
    for (const id of GAME_IDS) expect(play[locale].gameTitle[id], id).toBeTruthy();
  });

  it('mọi thang điểm có tên riêng, không trùng nhau', () => {
    const names = REGISTRY.games.map((g) => scaleName(g.id, locale));
    REGISTRY.games.forEach((g, i) => expect(names[i], g.id).not.toBe(g.id));
    expect(new Set(names).size).toBe(names.length);
    for (const g of REGISTRY.games) expect(gameName(g.game, locale), g.game).not.toBe(g.game);
    // Game một thang, chơi được trên web: thang phải trùng tên game.
    for (const g of REGISTRY.games) {
      if (isGameId(g.game) && REGISTRY.games.filter((x) => x.game === g.game).length === 1) expect(scaleName(g.id, locale), g.id).toBe(play[locale].gameTitle[g.game]);
    }
  });

  it('tiêu đề trang hướng dẫn, phả hệ và trang developers khớp tên game', () => {
    for (const [path, text] of Object.entries(guides)) {
      const id = field(text, 'game');
      if (isGameId(id) && path.includes(`/guide/${locale}/`)) expect(field(text, 'title'), path).toBe(play[locale].gameTitle[id]);
    }
    // Bản en có thể không ghi `game`: đối chiếu theo tên tệp của bản vi.
    for (const [path, text] of Object.entries(guides)) {
      const id = field(text, 'game');
      const other = guides[path.replace('/guide/vi/', `/guide/${locale}/`)];
      if (path.includes('/guide/vi/') && isGameId(id) && other) expect(field(other, 'title'), path).toBe(play[locale].gameTitle[id]);
    }
    for (const id of GAME_IDS) expect(NODE_NAMES[id]?.[locale], id).toBe(play[locale].gameTitle[id]);
    for (const a of GAME_ACTIONS) if (isGameId(a.id)) expect(a.name[locale].startsWith(play[locale].gameTitle[a.id]), a.id).toBe(true);
  });
});

it('SCALE_NAMES chỉ chứa thang có đăng ký', () => {
  const ids = REGISTRY.games.map((g) => g.id);
  for (const id of Object.keys(SCALE_NAMES)) expect(ids).toContain(id);
});

it('mục danh mục của game chơi trên web lấy tên trang chơi', () => {
  const web = Object.fromEntries(catalog.games.flatMap((g) => (catalogGameId(g) ? [[g.id, catalogGameId(g)]] : [])));
  expect(web).toMatchObject({ gomoku: 'mnk', 'connect-four': 'mnk-gravity', chess: 'chess' });
});
