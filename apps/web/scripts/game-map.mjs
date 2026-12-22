// Bản đồ game: kiểm `games/catalog.json` và sinh `docs/game-map.md`.
//   node apps/web/scripts/game-map.mjs          ghi lại docs/game-map.md
//   node apps/web/scripts/game-map.mjs --check  chỉ kiểm, thoát 1 nếu catalog sai hoặc tài liệu lệch
// Trạng thái từng game (trang luật, Rule Spec, chơi trên web) luôn suy từ repo, không ghi trong catalog.
// `src/lib/catalog.test.ts` chạy cùng phép kiểm này trong CI.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const DOC_PATH = 'docs/game-map.md';

/** Đọc mọi thứ bản đồ phụ thuộc. `playable` lấy từ `GAME_IDS` trong mã web (test đối chiếu với bản import thật). */
export function loadSources(root = ROOT) {
  const read = (p) => readFileSync(join(root, p), 'utf8');
  const json = (p) => JSON.parse(read(p));
  const ids = /GAME_IDS[^=]*=\s*\[([^\]]*)\]/.exec(read('apps/web/src/engine/specs.ts'));
  if (!ids) throw new Error('Không đọc được GAME_IDS trong apps/web/src/engine/specs.ts');
  const guideDir = 'apps/web/src/content/guide/vi';
  const guides = readdirSync(join(root, guideDir))
    .filter((f) => /\.mdx?$/.test(f))
    .sort()
    .map((f) => {
      const head = read(`${guideDir}/${f}`).split(/^---\s*$/m)[1] ?? '';
      const slug = f.replace(/\.mdx?$/, '');
      const status = /^status:\s*(\S+)/m.exec(head)?.[1] ?? 'available';
      return { slug, game: /^game:\s*(\S+)/m.exec(head)?.[1] ?? slug, status };
    });
  const specDirs = readdirSync(join(root, 'games'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, 'games', d.name, 'spec.json')))
    .map((d) => d.name)
    .sort();
  return {
    catalog: json('games/catalog.json'),
    lineage: json('games/lineage.json'),
    links: json('games/links.json'),
    specPlayers: Object.fromEntries(specDirs.map((id) => [id, json(`games/${id}/spec.json`).players])),
    playable: [...ids[1].matchAll(/'([^']+)'/g)].map((m) => m[1]),
    guides: guides.filter((g) => g.status === 'available'),
  };
}

/** Id nút phả hệ của một mục (`node` khi khác `id`). */
export const nodeId = (game) => game.node ?? game.id;

/** Trạng thái suy từ repo. Preset `mnk/x` dùng chung trang luật và bàn chơi với spec `mnk`. */
export function statusOf(game, src) {
  const node = src.lineage.nodes.find((n) => n.id === nodeId(game));
  const base = nodeId(game).split('/')[0];
  return {
    spec: node?.spec !== undefined,
    guide: src.guides.find((g) => g.game === base)?.slug ?? null,
    web: src.playable.includes(base),
  };
}

/** Số người chơi: của Rule Spec nếu có, không thì của catalog. */
export function playersOf(game, src) {
  const spec = src.lineage.nodes.find((n) => n.id === nodeId(game))?.spec;
  return spec ? src.specPlayers[spec.split('/')[1]] : game.players;
}

/** Mọi quan hệ giữa các mục: cạnh của phả hệ trước, rồi quan hệ chỉ có trong catalog. */
export function allRelations(src) {
  const { games } = src.catalog;
  const byNode = new Map(games.map((g) => [nodeId(g), g.id]));
  const nodeIds = new Set(byNode.keys());
  const out = [];
  for (const e of src.lineage.edges) {
    // Bỏ cạnh trong nội bộ một spec (preset, biến thể cấu trúc): không phải quan hệ giữa hai game trong bản đồ.
    if (!nodeIds.has(e.from) || e.from.startsWith(`${e.to}/`) || (e.kind === 'related' && !nodeIds.has(e.to))) continue;
    out.push({ ...e, from: byNode.get(e.from), to: byNode.get(e.to) ?? e.to, origin: 'lineage' });
  }
  for (const g of games) for (const r of g.relations ?? []) out.push({ from: g.id, ...r, origin: 'catalog' });
  return out;
}

const GAME_KEYS = new Set(
  'id name aliases node family mechanics players players_note chance hidden kind trademark release_name popularity editorial_reason created note relations sources needs needs_other'.split(
    ' ',
  ),
);
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isUrl = (s) => typeof s === 'string' && /^https:\/\/\S+$/.test(s);

/** Trả về danh sách lỗi (rỗng = hợp lệ). */
export function validate(src) {
  const { catalog, lineage, links } = src;
  const errors = [];
  const err = (where, msg) => errors.push(`${where}: ${msg}`);
  const labels = {};
  for (const key of ['families', 'mechanics', 'kinds', 'needs', 'needs_other']) {
    labels[key] = new Set();
    for (const l of catalog[key]) {
      if (labels[key].has(l.id)) err(key, `nhãn trùng "${l.id}"`);
      if (!l.name || !l.definition) err(key, `nhãn "${l.id}" thiếu tên hoặc định nghĩa`);
      labels[key].add(l.id);
    }
  }
  const nodes = new Map(lineage.nodes.map((n) => [n.id, n]));
  const ids = new Set();
  const usedNodes = new Set();
  const used = new Set();
  const label = (g, key, value) => {
    if (!labels[key].has(value)) err(g.id, `${key}: nhãn lạ "${value}"`);
    used.add(`${key}/${value}`);
  };
  for (const g of catalog.games) {
    if (!KEBAB.test(g.id)) err(g.id, 'id không theo kebab-case');
    if (ids.has(g.id)) err(g.id, 'id trùng');
    ids.add(g.id);
    if (usedNodes.has(nodeId(g))) err(g.id, `nút phả hệ "${nodeId(g)}" đã có mục khác dùng`);
    usedNodes.add(nodeId(g));
  }
  const pairs = new Set();
  const pair = (a, b) => [a, b].sort().join(' ~ ');
  for (const r of allRelations(src)) if (r.origin === 'lineage') pairs.add(pair(r.from, r.to));
  const nodeToGame = new Map(catalog.games.map((g) => [nodeId(g), g.id]));

  for (const g of catalog.games) {
    for (const k of Object.keys(g)) if (!GAME_KEYS.has(k)) err(g.id, `trường lạ "${k}"`);
    if (!g.name) err(g.id, 'thiếu name');
    if (g.node !== undefined && !nodes.has(g.node)) err(g.id, `node "${g.node}" không có trong lineage.json`);
    const hasSpec = nodes.get(nodeId(g))?.spec !== undefined;
    label(g, 'families', g.family);
    label(g, 'kinds', g.kind);
    if (!g.mechanics?.length) err(g.id, 'cần ít nhất một cơ chế');
    if (new Set(g.mechanics).size !== g.mechanics?.length) err(g.id, 'cơ chế trùng');
    for (const m of g.mechanics ?? []) label(g, 'mechanics', m);
    if (!['none', 'setup', 'ongoing'].includes(g.chance)) err(g.id, `chance lạ "${g.chance}"`);
    if (typeof g.hidden !== 'boolean') err(g.id, 'hidden phải là true/false');
    if (typeof g.trademark !== 'boolean') err(g.id, 'trademark phải là true/false');
    if (g.kind === 'commercial' && !g.trademark) err(g.id, 'game thương mại phải ghi trademark: true');

    if (hasSpec) {
      for (const k of ['players', 'needs', 'needs_other']) if (k in g) err(g.id, `đã có Rule Spec, bỏ trường ${k}`);
      if (g.trademark && !g.release_name) err(g.id, 'đã có Rule Spec mà chưa có release_name (tên riêng của dự án)');
    } else {
      const p = g.players;
      if (p === undefined) err(g.id, 'thiếu players (null nếu không tra được)');
      if (p === null && !g.players_note) err(g.id, 'players null phải kèm players_note');
      if (p && !(Number.isInteger(p.min) && p.min >= 1 && (p.max === null || (Number.isInteger(p.max) && p.max >= p.min))))
        err(g.id, 'players sai khoảng');
      if (!Array.isArray(g.needs)) err(g.id, 'thiếu needs (mảng rỗng nếu engine đã đủ)');
      for (const n of g.needs ?? []) label(g, 'needs', n);
      for (const n of g.needs_other ?? []) label(g, 'needs_other', n);
    }

    if (links[nodeId(g)]) {
      if ('sources' in g) err(g.id, 'nguồn đã có trong links.json, bỏ trường sources');
    } else if (!g.sources?.length || !g.sources.every(isUrl)) err(g.id, 'cần sources là danh sách URL https');

    const pop = g.popularity;
    if (pop === undefined) err(g.id, 'thiếu popularity (null nếu không đo được)');
    if (pop && !(isUrl(pop.article) && Number.isInteger(pop.langlinks))) err(g.id, 'popularity cần article và langlinks');
    if (!(pop && pop.langlinks >= catalog.popularity.threshold) && !g.editorial_reason)
      err(g.id, 'dưới ngưỡng phổ biến, cần editorial_reason');

    for (const r of g.relations ?? []) {
      if (!['variant_of', 'combines', 'related'].includes(r.kind)) err(g.id, `quan hệ lạ "${r.kind}"`);
      if (!ids.has(r.to) && !nodes.has(r.to)) err(g.id, `quan hệ trỏ tới id không có "${r.to}"`);
      else if (!ids.has(r.to) && nodeToGame.has(r.to)) err(g.id, `dùng id "${nodeToGame.get(r.to)}" thay cho nút "${r.to}"`);
      if (r.to === g.id) err(g.id, 'quan hệ trỏ tới chính nó');
      if (pairs.has(pair(g.id, r.to))) err(g.id, `quan hệ với "${r.to}" bị lặp (hoặc đã có trong lineage.json)`);
      pairs.add(pair(g.id, r.to));
      if (!r.note) err(g.id, `quan hệ với "${r.to}" thiếu note`);
      if (r.source !== undefined && !isUrl(r.source)) err(g.id, `quan hệ với "${r.to}": source không phải URL`);
      if (r.kind !== 'related' && !r.source) err(g.id, `quan hệ dòng dõi với "${r.to}" cần source`);
    }
  }

  // Quan hệ dòng dõi không được tạo vòng.
  const parents = new Map();
  for (const r of allRelations(src)) if (r.kind !== 'related') parents.set(r.from, [...(parents.get(r.from) ?? []), r.to]);
  const state = new Map();
  const visit = (id) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'open') return void err(id, 'quan hệ dòng dõi tạo thành vòng');
    state.set(id, 'open');
    for (const p of parents.get(id) ?? []) visit(p);
    state.set(id, 'done');
  };
  for (const id of parents.keys()) visit(id);

  for (const [key, set] of Object.entries(labels))
    for (const l of set) if (!used.has(`${key}/${l}`)) err(key, `nhãn "${l}" không game nào dùng`);

  // Mọi spec trong repo phải có trên bản đồ hoặc được loại có lý do.
  const excluded = new Map(catalog.excluded_specs.map((x) => [x.id, x.reason]));
  for (const id of Object.keys(src.specPlayers)) {
    const covered = [...usedNodes].some((n) => n === id || n.startsWith(`${id}/`));
    if (!covered && !excluded.get(id)) err(id, 'có Rule Spec nhưng chưa có trong catalog (thêm mục hoặc excluded_specs)');
    if (covered && excluded.has(id)) err(id, 'vừa có mục vừa nằm trong excluded_specs');
  }
  for (const n of catalog.not_selected)
    if (!n.name || !n.reason || !isUrl(n.article)) err('not_selected', `mục "${n.name}" thiếu dữ liệu`);
  return errors;
}

/** Các đợt viết trang luật, suy từ trạng thái và loại game; mỗi game nằm trong đúng một đợt. */
export function guideWaves(src) {
  const waves = [
    ['Đã có Rule Spec, chưa có trang luật', (g, s) => s.spec],
    ['Dân gian Việt Nam', (g) => g.kind === 'vietnamese'],
    ['Cổ điển và tên gọi chung', (g) => !g.trademark],
    ['Thương mại: đặt tên riêng trước khi viết', () => true],
  ].map(([title, match]) => ({ title, match, games: [] }));
  for (const g of src.catalog.games) {
    const s = statusOf(g, src);
    if (!s.guide) waves.find((w) => w.match(g, s)).games.push(g);
  }
  const score = (g) => g.popularity?.langlinks ?? -1;
  for (const w of waves) w.games.sort((a, b) => score(b) - score(a) || (a.id < b.id ? -1 : 1));
  return waves.map(({ title, games }) => ({ title, games }));
}

const cell = (s) => String(s).replaceAll('|', '\\|');
const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows].map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n');
const CHANCE = { none: 'Không', setup: 'Đầu ván', ongoing: 'Trong ván' };
const KIND = { variant_of: 'biến thể hoặc hậu duệ của', combines: 'kết hợp từ', related: 'liên quan tới' };

function playersText(game, src) {
  const p = playersOf(game, src);
  if (!p) return 'chưa ghi';
  const range = p.max === null ? `${p.min}+` : p.min === p.max ? `${p.min}` : `${p.min}–${p.max}`;
  return game.players_note ? `${range} (*)` : range;
}

function gapText(game, src) {
  if (statusOf(game, src).spec) return '—';
  const other = (game.needs_other ?? []).map((n) => src.catalog.needs_other.find((l) => l.id === n).name.toLowerCase());
  return [...game.needs, ...other].join(', ') || 'đủ (ước lượng)';
}

function mermaid(src) {
  const { games, families } = src.catalog;
  const rels = allRelations(src).filter((r) => r.kind !== 'related');
  const linked = new Set(rels.flatMap((r) => [r.from, r.to]));
  const key = (id) => `n_${id.replace(/[^a-z0-9]/g, '_')}`;
  const node = (id, name) => `${key(id)}["${name.replaceAll('"', "'")}"]`;
  const lines = ['flowchart LR'];
  for (const f of families) {
    const inFamily = games.filter((g) => g.family === f.id && linked.has(g.id));
    if (!inFamily.length) continue;
    lines.push(`  subgraph f_${f.id.replaceAll('-', '_')}["${f.name}"]`);
    for (const g of inFamily) lines.push(`    ${node(g.id, g.name)}`);
    lines.push('  end');
  }
  const own = new Set(games.map((g) => g.id));
  for (const id of [...linked].filter((x) => !own.has(x)).sort()) {
    lines.push(`  ${node(id, src.lineage.nodes.find((n) => n.id === id).name)}`);
  }
  for (const r of rels) {
    lines.push(`  ${key(r.to)} -->${r.kind === 'combines' ? '|kết hợp|' : ''} ${key(r.from)}`);
  }
  return lines.join('\n');
}

/** Nội dung `docs/game-map.md`. */
export function renderDoc(src) {
  const { catalog } = src;
  const { games, families, mechanics, kinds, popularity: pop } = catalog;
  const name = (id) => games.find((g) => g.id === id)?.name ?? src.lineage.nodes.find((n) => n.id === id).name;
  const status = new Map(games.map((g) => [g.id, statusOf(g, src)]));
  const count = (f) => games.filter(f).length;
  const measured = count((g) => g.popularity && g.popularity.langlinks >= pop.threshold);
  const out = [];
  const add = (...s) => out.push(...s, '');

  add('<!-- Tệp sinh tự động từ games/catalog.json. Đừng sửa tay: chạy `node apps/web/scripts/game-map.mjs`. -->');
  add('# Bản đồ game');
  add(
    `${games.length} game dự kiến có trang luật trên \`/guide\`, xếp theo họ và cơ chế. Có tên ở đây **không** có nghĩa là đã chơi được:`,
    'xem ba cột trạng thái. Kế hoạch engine và bot ở [catalog-plan.md](catalog-plan.md).',
  );
  add('## Tóm tắt');
  add(
    table(
      ['Trạng thái', 'Số game'],
      [
        ['Có trang luật trên `/guide`', count((g) => status.get(g.id).guide)],
        ['Có Rule Spec (dùng được qua engine và API)', count((g) => status.get(g.id).spec)],
        ['Chơi được trên web', count((g) => status.get(g.id).web)],
        ['Chưa có gì trong ba mục trên', count((g) => !Object.values(status.get(g.id)).some(Boolean))],
      ],
    ),
  );
  add(
    table(
      ['Loại', 'Số game', 'Nghĩa'],
      kinds.map((k) => [k.name, count((g) => g.kind === k.id), k.definition]),
    ),
  );

  add('## Tiêu chí chọn');
  add(
    `1. **Hợp với dự án:** chơi theo lượt rời rạc, biểu đạt được bằng Rule Spec (kể cả khi engine còn thiếu`,
    '   primitive). Không nhận game vận động, phản xạ, vẽ, diễn xuất, thời gian thực.',
    `2. **Phổ biến, phần đo được:** ${pop.metric.charAt(0).toLowerCase()}${pop.metric.slice(1)}, đo ngày`,
    `   ${pop.as_of}. Ngưỡng là **${pop.threshold}**: ${measured} game đạt. Con số này chỉ đo mức được ghi chép ở nhiều ngôn ngữ, không`,
    '   phải số người chơi, và thiệt cho game chỉ phổ biến ở một nước.',
    `3. **Phổ biến, phần biên tập:** ${games.length - measured} game dưới ngưỡng hoặc không đo được vẫn được chọn, có lý do ở`,
    '   [mục dưới](#chọn-theo-biên-tập).',
    '4. **Cân bằng:** không phải mọi game đạt ngưỡng đều được chọn; danh sách được cân để có đủ họ và cơ chế, và để game',
    '   thương mại không lấn át. Bước này là lựa chọn biên tập, không phải xếp hạng.',
  );

  add('## Dữ liệu nằm ở đâu');
  add(
    table(
      ['Thông tin', 'Nguồn'],
      [
        ['Danh mục, tên hiển thị, họ, cơ chế, may rủi, thông tin ẩn, loại, mức phổ biến', '`games/catalog.json`'],
        ['Luật máy chạy, số người chơi của game đã có spec', '`games/<id>/spec.json`'],
        ['Tổ tiên không có spec và quan hệ hiện trên `/guide/tree`', '`games/families.json`, trường `lineage` của spec; gộp thành `games/lineage.json`'],
        ['Quan hệ khác giữa các game trong bản đồ', '`relations` trong `games/catalog.json` (không lặp lại cạnh của `lineage.json`)'],
        ['Nguồn đối chiếu', '`games/links.json` nếu nút đã có ở đó, không thì `sources` trong `games/catalog.json`'],
        ['Trạng thái', 'Suy từ `games/*/spec.json`, trang trong `/guide` và danh sách game của web; không ghi tay'],
      ],
    ),
  );
  add(
    'Mục có `node` là game đã nằm trong phả hệ dưới id khác, ví dụ `connect-four` là biến thể `mnk-gravity`. Sửa catalog xong',
    'thì chạy `node apps/web/scripts/game-map.mjs`; `npm test` của `apps/web` kiểm dữ liệu và kiểm tài liệu này không lệch.',
  );

  add('## Tên và bản quyền');
  add(
    `${count((g) => g.trademark)} game ghi \`trademark: true\`: tên được coi như nhãn hiệu và chỉ dùng để nhận diện, đánh dấu ™ trong bảng. Đây`,
    'là phân loại thận trọng của dự án, không phải kết quả tra cứu đăng ký nhãn hiệu hay ý kiến pháp lý. Theo',
    '[mục 5 của kế hoạch](catalog-plan.md#5-tên-hình-ảnh-và-luật), game loại này phát hành dưới tên riêng (`release_name`), hình',
    'vẽ riêng và luật tự diễn đạt. Tên riêng đã có:',
    `${games.filter((g) => g.release_name).map((g) => `${g.aliases?.[0] ?? g.name} → **${g.release_name}**`).join(', ')}; các game còn lại chưa đặt.`,
  );

  add('## Theo họ');
  add(
    'Cột "Phổ biến" là số đo ở trên, ᵇ nghĩa là chọn theo biên tập. "May rủi": có ngẫu nhiên ở đầu ván hay trong ván. "Ẩn": có',
    'thông tin mà chỉ một số người chơi biết. "Engine thiếu" là ước lượng ban đầu; chữ cái là bước A–H của',
    '[catalog-plan.md](catalog-plan.md#4-thứ-tự-thực-hiện), phần chữ là nhu cầu nằm ngoài các bước đó. (*) xem ghi chú trong catalog.',
  );
  const mech = new Map(mechanics.map((m) => [m.id, m.name]));
  for (const f of families) {
    const list = games.filter((g) => g.family === f.id);
    add(`### ${f.name} (${list.length})`);
    add(`${f.definition}.`);
    add(
      table(
        ['Game', 'Cơ chế', 'Người', 'May rủi', 'Ẩn', 'Phổ biến', 'Trang luật', 'Rule Spec', 'Web', 'Engine thiếu'],
        list.map((g) => {
          const s = status.get(g.id);
          return [
            `${g.name}${g.trademark ? ' ™' : ''}`,
            g.mechanics.map((m) => mech.get(m).toLowerCase()).join(', '),
            playersText(g, src),
            CHANCE[g.chance],
            g.hidden ? 'Có' : 'Không',
            `${g.popularity?.langlinks ?? '?'}${g.editorial_reason ? ' ᵇ' : ''}`,
            s.guide ? 'Có' : '—',
            s.spec ? 'Có' : '—',
            s.web ? 'Có' : '—',
            gapText(g, src),
          ];
        }),
      ),
    );
  }

  add('## Theo cơ chế');
  add(
    table(
      ['Cơ chế', 'Nghĩa', 'Game'],
      mechanics.map((m) => [m.name, m.definition, games.filter((g) => g.mechanics.includes(m.id)).map((g) => g.name).join(', ')]),
    ),
  );

  add('## Quan hệ');
  add(
    'Sơ đồ chỉ vẽ dòng dõi: mũi tên đi từ game gốc tới biến thể hoặc hậu duệ. Bảng bên dưới có thêm các quan hệ "liên quan",',
    'tức là giống nhau về cơ chế hoặc dụng cụ, không khẳng định cùng nguồn gốc.',
  );
  add('```mermaid', mermaid(src), '```');
  add(
    table(
      ['Quan hệ', 'Ghi chú', 'Căn cứ'],
      allRelations(src).map((r) => [
        `${name(r.from)} ${KIND[r.kind]} ${name(r.to)}`,
        `${r.note ?? ''}${r.disputed ? ' **(còn tranh luận)**' : ''}` || '—',
        r.origin === 'lineage' ? 'phả hệ' : r.source ? `[nguồn](${r.source})` : 'so sánh của dự án',
      ]),
    ),
  );

  add('## Thứ tự đề xuất viết trang luật');
  add(
    'Xếp theo đợt; trong mỗi đợt, game phổ biến hơn (theo số đo ở trên) đi trước. Game liên quan với nhau nên viết liền nhau để',
    'dùng chung cách giải thích.',
  );
  add(...guideWaves(src).map((w, i) => `${i + 1}. **${w.title}** (${w.games.length}): ${w.games.map((g) => g.name).join(', ') || 'không còn'}.`));

  const ready = games.filter((g) => !status.get(g.id).spec && !g.needs.length && !g.needs_other);
  add(
    `Trang luật không cần đợi engine. Nếu muốn viết luôn Rule Spec thì ${ready.length} game sau được ước lượng là engine đã đủ`,
    `primitive (chưa thử viết spec): ${ready.map((g) => g.name).join(', ')}.`,
  );

  add('## Chọn theo biên tập');
  add(
    table(
      ['Game', 'Số đo', 'Lý do'],
      games.filter((g) => g.editorial_reason).map((g) => [g.name, g.popularity?.langlinks ?? 'không đo được', g.editorial_reason]),
    ),
  );
  add('## Đạt ngưỡng nhưng chưa chọn');
  add('Danh sách này không đầy đủ: chỉ gồm game đã được đo và cân nhắc.');
  add(table(['Game', 'Số đo', 'Lý do'], catalog.not_selected.map((n) => [n.name, n.langlinks, n.reason])));
  add('Rule Spec có trong repo nhưng không nằm trong bản đồ:');
  add(...catalog.excluded_specs.map((x) => `- \`${x.id}\`: ${x.reason}.`));
  return `${out.join('\n').trimEnd()}\n`;
}

function main() {
  const src = loadSources();
  const errors = validate(src);
  if (errors.length) {
    console.error(`games/catalog.json có ${errors.length} lỗi:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
    process.exit(1);
  }
  const doc = renderDoc(src);
  const path = join(ROOT, DOC_PATH);
  if (!process.argv.includes('--check')) {
    writeFileSync(path, doc);
    console.log(`Đã ghi ${DOC_PATH} (${src.catalog.games.length} game)`);
  } else if (!existsSync(path) || readFileSync(path, 'utf8') !== doc) {
    console.error(`${DOC_PATH} lệch với dữ liệu; chạy \`node apps/web/scripts/game-map.mjs\``);
    process.exit(1);
  } else console.log(`${DOC_PATH} khớp (${src.catalog.games.length} game)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
