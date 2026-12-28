// Đối chiếu từng dòng dữ liệu cũ trong D1 với object R2. Cố ý không dùng phép gộp của botData.ts: so thẳng từng ván.
import { movesOf, pairCounts, sha256Text, summariseUpload } from "../../src/admin/botData.ts";
import { inline, readVerified } from "./lib.mjs";

/** Id lớn nhất của sổ cũ: chỉ những dòng tới đây được đối chiếu và được phép xoá. */
export const maxResultId = (store) => store.query("SELECT COALESCE(MAX(id), 0) AS n FROM game_master_bot_results")[0].n;

const sameBins = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);

export async function verify(store, maxId = maxResultId(store)) {
  const problems = [];
  const snapshot = { ratings: [], results: { maxId, count: 0 }, timing: [] };
  const cache = new Map();
  const object = async (key, sha) => {
    if (!cache.has(key)) cache.set(key, await readVerified(store, key, sha));
    return cache.get(key);
  };

  // Một lần gọi D1 cho mọi thứ cần so (trừ JSON tải lên, có thể tới 1 MiB mỗi dòng).
  const [pointers, uploads, legacyUploads, scoreCounts, [{ total }], pairs, stats, timing] = store.execute(
    [
      "SELECT kind, seed, scale, spec_hash, r2_key, sha256 FROM game_master_bot_objects WHERE kind <> 'heartbeat'",
      "SELECT ref, r2_key, sha256, games FROM game_master_bot_uploads",
      "SELECT id, length(data) AS length FROM game_master_bot_ratings WHERE data <> '' ORDER BY id",
      "SELECT ref, COUNT(*) AS n FROM game_master_bot_scores GROUP BY ref",
      inline("SELECT COUNT(*) AS total FROM game_master_bot_results WHERE id <= ?1", [maxId]),
      inline(
        `SELECT seed, scale, spec_hash, bot_a, bot_b, game, preset, json_group_array(json_array(game_index, result)) AS games
         FROM game_master_bot_results WHERE id <= ?1 GROUP BY seed, scale, spec_hash, bot_a, bot_b, game, preset`,
        [maxId],
      ),
      "SELECT seed, scale, spec_hash, bot_a, bot_b, a_wins, draws, b_wins, truncated FROM game_master_bot_pair_stats",
      "SELECT seed, scale, run, bot, speed, moves, bins FROM game_master_bot_timing ORDER BY seed, scale, run, bot",
    ].join(";\n"),
  );

  // Mọi object đang được trỏ tới phải đọc được, kể cả dữ liệu mới không có bản cũ.
  for (const row of [...pointers, ...uploads]) {
    if ((await object(row.r2_key, row.sha256)) === null) problems.push(`Object thiếu hoặc sai hash: ${row.r2_key}`);
  }
  const pointer = (kind, seed, scale, spec = "") =>
    pointers.find((p) => p.kind === kind && p.seed === seed && p.scale === scale && p.spec_hash === spec);
  const read = async (p) => {
    const text = p ? await object(p.r2_key, p.sha256) : null;
    return text === null ? null : JSON.parse(text);
  };

  for (const { id, length } of legacyUploads) {
    const [row] = store.query("SELECT data FROM game_master_bot_ratings WHERE id = ?1", [id]);
    const sha = await sha256Text(row.data);
    snapshot.ratings.push({ id, length, sha });
    const upload = uploads.find((u) => u.ref === `legacy:${id}`);
    if (!upload) {
      problems.push(`Bản tải lên #${id} chưa chuyển.`);
      continue;
    }
    if (upload.sha256 !== sha || (await object(upload.r2_key, upload.sha256)) !== row.data) {
      problems.push(`Bản tải lên #${id}: object R2 khác dữ liệu trong D1.`);
      continue;
    }
    const expected = summariseUpload(JSON.parse(row.data), upload.ref);
    const n = scoreCounts.find((c) => c.ref === upload.ref)?.n ?? 0;
    if (n !== expected.scores.length || upload.games !== expected.games) problems.push(`Bản tải lên #${id}: bảng điểm tổng hợp thiếu dòng.`);
  }

  snapshot.results.count = total;
  let seen = 0;
  const keyOf = (r) => `${r.seed}|${r.scale}|${r.spec_hash}`;
  for (const id of new Set(pairs.map(keyOf))) {
    const rows = pairs.filter((r) => keyOf(r) === id);
    const k = rows[0];
    const name = `${k.scale} seed ${k.seed}`;
    const ledger = await read(pointer("ledger", k.seed, k.scale, k.spec_hash));
    if (!ledger) {
      problems.push(`Sổ ${name}: chưa có object R2 đọc được.`);
      continue;
    }
    for (const row of rows) {
      const games = JSON.parse(row.games);
      seen += games.length;
      const pair = ledger.pairs.find((p) => p.bot_a === row.bot_a && p.bot_b === row.bot_b);
      const wrong = games.filter(([i, r]) => pair?.results[i] !== r).length;
      if (wrong) problems.push(`Sổ ${name}, ${row.bot_a} - ${row.bot_b}: ${wrong} ván trong D1 không có hoặc khác ở R2.`);
      if (ledger.game !== row.game || ledger.preset !== row.preset) problems.push(`Sổ ${name}: game/preset khác nhau.`);
    }
    const own = stats.filter((s) => keyOf(s) === id);
    for (const p of ledger.pairs) {
      const s = own.find((x) => x.bot_a === p.bot_a && x.bot_b === p.bot_b);
      if (!s || Object.entries(pairCounts(p.results)).some(([column, n]) => s[column] !== n)) {
        problems.push(`Sổ ${name}, ${p.bot_a} - ${p.bot_b}: tổng thắng/hoà/thua trong D1 không khớp object R2.`);
      }
    }
  }
  if (seen !== total) problems.push(`Sổ cũ có ${total} ván nhưng chỉ đối chiếu được ${seen}.`);

  for (const row of timing) {
    snapshot.timing.push([row.seed, row.scale, row.run, row.bot, row.moves]);
    const file = await read(pointer("timing", row.seed, row.scale));
    const moved = file?.runs.find((r) => r.run === row.run && r.bot === row.bot);
    const bins = JSON.parse(row.bins);
    const n = moved ? movesOf(moved.bins) : -1;
    if (n < movesOf(bins) || (n === movesOf(bins) && (!sameBins(moved.bins, bins) || moved.speed !== row.speed))) {
      problems.push(`Thời gian ${row.scale} seed ${row.seed}, lượt ${row.run} ${row.bot}: không có hoặc khác ở R2.`);
    }
  }
  return { problems, snapshot };
}
