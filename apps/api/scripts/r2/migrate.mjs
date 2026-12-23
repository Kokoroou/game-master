#!/usr/bin/env node
// Chép dữ liệu đấu bot từ D1 sang R2 và điền các bảng tổng hợp. Chạy lại được, không bao giờ xoá hay sửa dữ liệu cũ.
// Mặc định chỉ xem trước; thêm --apply để ghi. Xem README.md cạnh file này.
import {
  INSERT_SCORES,
  INSERT_UPLOAD,
  LEGACY_LEDGER,
  LEGACY_TIMING,
  legacyPair,
  mergeLedger,
  mergeTiming,
  objectPath,
  sha256Text,
  statRows,
  summariseUpload,
  UPSERT_STATS,
  uploadPath,
} from "../../src/admin/botData.ts";
import { chunks, cli, inline, open, parseArgs, readVerified, Stop } from "./lib.mjs";
import { verify } from "./verify.mjs";

export function requireSchema(store) {
  const found = store.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'game_master_bot_objects'");
  if (!found.length) throw new Stop("Database chưa có bảng của migration 0016: deploy (hoặc `wrangler d1 migrations apply`) trước.");
}

/** Ghi object rồi đọc lại đối chiếu; không khớp thì dừng cả lần chạy. */
async function putChecked(store, key, text, sha) {
  store.put(key, text);
  if ((await readVerified(store, key, sha)) !== text) throw new Stop(`Ghi rồi đọc lại không khớp: ${key}. Dừng, chưa đổi con trỏ.`);
}

async function migrateUploads(store, apply, report) {
  for (const { id } of store.query("SELECT id FROM game_master_bot_ratings WHERE data <> '' ORDER BY id")) {
    const [row] = store.query("SELECT uploaded_by, created_at, data FROM game_master_bot_ratings WHERE id = ?1", [id]);
    const ref = `legacy:${id}`;
    const sha = await sha256Text(row.data);
    const key = uploadPath(sha);
    let data;
    try {
      data = JSON.parse(row.data);
    } catch {
      report.errors.push(`Bản tải lên #${id} không phải JSON: giữ nguyên trong D1.`);
      continue;
    }
    const summary = summariseUpload(data, ref);
    const [existing] = store.query("SELECT sha256 FROM game_master_bot_uploads WHERE ref = ?1", [ref]);
    const [{ n }] = store.query("SELECT COUNT(*) AS n FROM game_master_bot_scores WHERE ref = ?1", [ref]);
    const stored = (await readVerified(store, key, sha)) !== null;
    if (existing && existing.sha256 !== sha) {
      report.errors.push(`Bản tải lên #${id}: D1 đã trỏ tới nội dung khác, không ghi đè.`);
      continue;
    }
    if (existing && stored && n === summary.scores.length) continue;
    report.uploads++;
    if (!apply) continue;
    if (!stored) await putChecked(store, key, row.data, sha);
    // Dòng bản tải lên ghi sau cùng: nó là dấu "đã chuyển".
    for (const part of chunks(summary.scores)) store.execute(inline(INSERT_SCORES, [JSON.stringify(part)]));
    const bytes = new TextEncoder().encode(row.data).length;
    store.execute(inline(INSERT_UPLOAD, [ref, row.uploaded_by, row.created_at, summary.seed, key, sha, bytes, summary.games]));
  }
}

const pointerWhere = (k) => inline("kind = ?1 AND seed = ?2 AND scale = ?3 AND spec_hash = ?4", [k.kind, k.seed, k.scale, k.spec_hash]);
const pointerOf = (store, k) => store.query(`SELECT r2_key, sha256 FROM game_master_bot_objects WHERE ${pointerWhere(k)}`)[0] ?? null;

/** Đổi con trỏ chỉ khi nó vẫn như lúc đọc (Worker có thể ghi chen giữa). */
function movePointer(store, key, old, next) {
  const bytes = new TextEncoder().encode(next.text).length;
  const sql = old
    ? inline(
        `UPDATE game_master_bot_objects SET r2_key = ?1, sha256 = ?2, bytes = ?3, items = ?4, updated_at = ?5 WHERE ${pointerWhere(key)} AND sha256 = ?6`,
        [next.path, next.sha, bytes, next.items, Date.now(), old.sha256],
      )
    : inline(
        `INSERT OR IGNORE INTO game_master_bot_objects (kind, seed, scale, spec_hash, r2_key, sha256, bytes, items, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
        [key.kind, key.seed, key.scale, key.spec_hash, next.path, next.sha, bytes, next.items, Date.now()],
      );
  store.execute(sql);
  return pointerOf(store, key)?.sha256 === next.sha;
}

/** Ghi tổng theo cặp, chỉ khi con trỏ vẫn như lúc đọc. Ghi trước con trỏ: chưa có con trỏ thì các dòng này bị bỏ qua khi đọc. */
function writeStats(store, key, old, rows) {
  if (!UPSERT_STATS.includes("WHERE true")) throw new Error("UPSERT_STATS đổi dạng.");
  const guard = `WHERE (SELECT sha256 FROM game_master_bot_objects WHERE ${pointerWhere(key)}) IS ${inline("?1", [old?.sha256 ?? null])}`;
  const sql = UPSERT_STATS.replace("WHERE true", () => guard);
  for (const part of chunks(rows)) store.execute(inline(sql, [JSON.stringify(part)]));
}

const STATS_OF = `SELECT scale, spec_hash, seed, bot_a, bot_b, game, preset, a_wins, draws, b_wins, truncated, last_at
  FROM game_master_bot_pair_stats WHERE seed = ?1 AND scale = ?2 AND spec_hash = ?3`;

const statsMatch = (stored, rows) => {
  const have = new Set(stored.map((r) => JSON.stringify(Object.values(r))));
  return rows.every((r) => have.has(JSON.stringify(r)));
};

/** Một object (sổ kết quả hoặc thời gian) của một khoá. */
async function migrateKey(store, key, apply, report) {
  const name = `${key.kind} ${key.scale} seed ${key.seed}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const ledger = key.kind === "ledger";
    const [pointers, rows, stored = []] = store.execute(
      [
        `SELECT r2_key, sha256 FROM game_master_bot_objects WHERE ${pointerWhere(key)}`,
        ledger
          ? inline(LEGACY_LEDGER, [JSON.stringify([[key.seed, key.scale, key.spec_hash]]), null])
          : inline(LEGACY_TIMING, [JSON.stringify([[key.seed, key.scale]])]),
        ...(ledger ? [inline(STATS_OF, [key.seed, key.scale, key.spec_hash])] : []),
      ].join(";\n"),
    );
    const pointer = pointers[0] ?? null;
    let build;
    if (ledger) {
      const head = { seed: key.seed, scale: key.scale, spec_hash: key.spec_hash, game: rows[0].game, preset: rows[0].preset };
      build = (base) => {
        const merged = mergeLedger(base, head, rows.map(legacyPair), Date.now());
        return { object: merged.ledger, items: merged.games };
      };
    } else {
      const runs = rows.map((r) => ({ run: r.run, bot: r.bot, speed: r.speed, bins: JSON.parse(r.bins) }));
      build = (base) => {
        const object = mergeTiming(base, key, runs);
        return { object, items: object.runs.length };
      };
    }

    let base = null;
    if (pointer) {
      const text = await readVerified(store, pointer.r2_key, pointer.sha256);
      if (text !== null) base = JSON.parse(text);
      else {
        // Chỉ sửa được khi dựng lại từ D1 ra đúng nội dung cũ; nếu không, object chứa dữ liệu mà D1 không còn.
        const rebuilt = JSON.stringify(build(null).object);
        if ((await sha256Text(rebuilt)) !== pointer.sha256) {
          report.errors.push(`${name}: object R2 thiếu hoặc hỏng và không dựng lại được từ D1 (${pointer.r2_key}).`);
          return;
        }
        report.repaired++;
        if (!apply) return;
        await putChecked(store, pointer.r2_key, rebuilt, pointer.sha256);
        base = JSON.parse(rebuilt);
      }
    }

    const { object, items } = build(base);
    const text = JSON.stringify(object);
    const sha = await sha256Text(text);
    const stats = key.kind === "ledger" ? statRows(object) : [];
    const fresh = pointer?.sha256 === sha;
    if (fresh && statsMatch(stored, stats)) return;
    report[key.kind]++;
    if (!apply) return;
    const path = objectPath(key, sha);
    await putChecked(store, path, text, sha);
    if (stats.length) writeStats(store, key, pointer, stats);
    if (fresh || movePointer(store, key, pointer, { path, sha, text, items })) return;
  }
  report.errors.push(`${name}: có ghi chen liên tục, chạy lại sau.`);
}

export async function migrate(store, apply) {
  requireSchema(store);
  const report = { uploads: 0, ledger: 0, timing: 0, repaired: 0, errors: [] };
  await migrateUploads(store, apply, report);
  for (const k of store.query("SELECT DISTINCT seed, scale, spec_hash FROM game_master_bot_results ORDER BY scale, seed, spec_hash")) {
    await migrateKey(store, { kind: "ledger", ...k }, apply, report);
  }
  for (const k of store.query("SELECT DISTINCT seed, scale FROM game_master_bot_timing ORDER BY scale, seed")) {
    await migrateKey(store, { kind: "timing", ...k, spec_hash: "" }, apply, report);
  }
  return report;
}

export async function main(argv, io) {
  const flags = parseArgs(argv);
  const store = open(flags, io);
  try {
    const report = await migrate(store, flags.apply);
    io.log(
      `${flags.apply ? "Đã ghi" : "Sẽ ghi (chạy thử, chưa đổi gì)"} vào ${flags.target}: ${report.uploads} bản tải lên, ` +
        `${report.ledger} sổ kết quả, ${report.timing} file thời gian; sửa ${report.repaired} object hỏng.`,
    );
    for (const e of report.errors) io.log(`LỖI: ${e}`);
    if (flags.apply) {
      io.log("Đối chiếu lại từng dòng D1 với R2…");
      const { problems, snapshot } = await verify(store);
      for (const p of problems) io.log(`LỖI: ${p}`);
      if (problems.length) return 1;
      io.log(`Khớp: ${snapshot.ratings.length} bản tải lên, ${snapshot.results.count} ván, ${snapshot.timing.length} dòng thời gian. Chưa xoá gì.`);
    }
    return report.errors.length ? 1 : 0;
  } finally {
    store.close();
  }
}

await cli(import.meta.url, main);
