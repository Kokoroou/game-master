#!/usr/bin/env node
// Dọn bản sao trong D1 sau khi đã chuyển sang R2. Mặc định chỉ xem trước. Chỉ đụng tới đúng các bảng/cột trong ALLOWLIST;
// không DROP, không đụng bảng khác, không xoá object R2. Xem README.md cạnh file này.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Text } from "../../src/admin/botData.ts";
import { API_DIR, chunks, cli, DB_NAME, inline, loadDump, open, parseArgs, parseJson, readVerified, Stop } from "./lib.mjs";
import { requireSchema } from "./migrate.mjs";
import { maxResultId, verify } from "./verify.mjs";

/** Toàn bộ những gì script này được phép đổi. Tên viết đủ, không dùng mẫu. */
export const ALLOWLIST = Object.freeze({
  /** Chỉ làm rỗng cột `data`; giữ dòng, id, thời điểm, người tải. */
  blank: Object.freeze({ table: "game_master_bot_ratings", column: "data" }),
  /** Xoá đúng những dòng đã đối chiếu; bảng và index giữ nguyên để mã cũ và mới đều chạy. */
  delete: Object.freeze(["game_master_bot_results", "game_master_bot_timing"]),
});
const TABLES = [ALLOWLIST.blank.table, ...ALLOWLIST.delete];
const HEARTBEAT_MS = 2 * 60 * 60 * 1000;
const STEP = 5000;

async function requireWorker(store, now) {
  const [beat] = store.query("SELECT r2_key, sha256, updated_at FROM game_master_bot_objects WHERE kind = 'heartbeat'");
  const why = "Chỉ dọn khi Worker đang chạy đã đọc được đúng bucket này (cron ghi mỗi giờ ở phút 23).";
  if (!beat || now - beat.updated_at > HEARTBEAT_MS) throw new Stop(`Chưa thấy dấu của Worker trong 2 giờ qua. ${why}`);
  if (!beat.r2_key || (await readVerified(store, beat.r2_key, beat.sha256)) === null) {
    throw new Stop(`Object mà Worker nhìn thấy không có trong bucket script đang dùng. ${why}`);
  }
}

async function checked(store, maxId) {
  const result = await verify(store, maxId);
  if (result.problems.length) {
    throw new Stop(`KHÔNG DỌN: đối chiếu D1 với R2 có ${result.problems.length} lỗi.\n- ${result.problems.slice(0, 20).join("\n- ")}`);
  }
  return result.snapshot;
}

/** `wrangler d1 export` các bảng sắp đổi, rồi nạp thử vào SQLite và so với những gì vừa đối chiếu. */
async function backup(store, snapshot, dir) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "d1-export.sql");
  store.wrangler(["d1", "export", DB_NAME, store.where, "--skip-confirmation", "--output", file, ...TABLES.flatMap((t) => ["--table", t])]);
  const db = await loadDump(file);
  const fail = (what) => new Stop(`KHÔNG DỌN: file sao lưu ${file} không khôi phục đúng ${what}.`);
  for (const r of snapshot.ratings) {
    const row = db.prepare("SELECT data FROM game_master_bot_ratings WHERE id = ?").get(r.id);
    if (!row || (await sha256Text(row.data)) !== r.sha) throw fail(`bản tải lên #${r.id}`);
  }
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM game_master_bot_results WHERE id <= ?").get(snapshot.results.maxId);
  if (n !== snapshot.results.count) throw fail("sổ kết quả");
  for (const [seed, scale, run, bot, moves] of snapshot.timing) {
    const row = db.prepare("SELECT 1 FROM game_master_bot_timing WHERE seed = ? AND scale = ? AND run = ? AND bot = ? AND moves = ?").get(seed, scale, run, bot, moves);
    if (!row) throw fail("bảng thời gian");
  }
  db.close();
  writeFileSync(join(dir, "verified.json"), JSON.stringify(snapshot));
  return file;
}

function apply(store, snapshot) {
  const [ratings, results, timing] = TABLES;
  for (const r of snapshot.ratings) {
    store.execute(inline(`UPDATE ${ratings} SET data = '' WHERE id = ?1 AND length(data) = ?2`, [r.id, r.length]));
  }
  const { maxId } = snapshot.results;
  const [{ low }] = store.query(`SELECT COALESCE(MIN(id), 0) AS low FROM ${results}`);
  if (snapshot.results.count) {
    for (let from = low; from <= maxId; from += STEP) {
      store.execute(inline(`DELETE FROM ${results} WHERE id >= ?1 AND id < ?2 AND id <= ?3`, [from, from + STEP, maxId]));
    }
  }
  for (const part of chunks(snapshot.timing)) {
    store.execute(
      inline(
        `DELETE FROM ${timing} WHERE (seed, scale, run, bot, moves) IN
         (SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4 FROM json_each(?1))`,
        [JSON.stringify(part)],
      ),
    );
  }
}

export async function main(argv, io) {
  const flags = parseArgs(argv, ["--backup-dir"]);
  const store = open(flags, io);
  try {
    requireSchema(store);
    await requireWorker(store, Date.now());
    const maxId = maxResultId(store);
    io.log("Đối chiếu từng dòng D1 với R2…");
    const snapshot = await checked(store, maxId);
    const rows = snapshot.ratings.length + snapshot.results.count + snapshot.timing.length;
    if (!rows) {
      io.log("Không còn bản sao nào để dọn.");
      return 0;
    }
    io.log(
      `Mọi dòng khớp. Sẽ dọn trong database ${DB_NAME} (${flags.target}):\n` +
        `- ${ALLOWLIST.blank.table}: làm rỗng cột ${ALLOWLIST.blank.column} của ${snapshot.ratings.length} dòng (không xoá dòng)\n` +
        `- game_master_bot_results: xoá ${snapshot.results.count} dòng\n` +
        `- game_master_bot_timing: xoá ${snapshot.timing.length} dòng`,
    );
    if (!flags.apply) {
      io.log("Chạy thử: chưa đổi gì. Thêm --apply để dọn.");
      return 0;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const dir = join(flags["backup-dir"] ?? join(API_DIR, ".r2-backups"), `${stamp}-${flags.target}`);
    const file = await backup(store, snapshot, dir);
    io.log(`Đã sao lưu và nạp thử: ${file}`);
    if (flags.target === "remote") {
      const bookmark = parseJson(store.wrangler(["d1", "time-travel", "info", DB_NAME, "--json"]));
      writeFileSync(join(dir, "time-travel.json"), JSON.stringify(bookmark));
      io.log(`Mốc Time Travel trước khi dọn: ${JSON.stringify(bookmark)}`);
    }

    const phrase = `XOA ${rows} DONG BAN SAO ${flags.target}`;
    if ((await io.ask(`Gõ đúng "${phrase}" để dọn (khác đi là huỷ): `)) !== phrase) {
      io.log("Không khớp: đã huỷ, chưa đổi gì.");
      return 1;
    }
    // Đối chiếu lại: có thể đã chờ lâu ở câu hỏi.
    await requireWorker(store, Date.now());
    if (JSON.stringify(await checked(store, maxId)) !== JSON.stringify(snapshot)) {
      throw new Stop("KHÔNG DỌN: dữ liệu đã đổi trong lúc chờ. Chạy lại.");
    }
    apply(store, snapshot);
    const after = await checked(store, maxId);
    const left = after.ratings.length + after.results.count + after.timing.length;
    io.log(left ? `Còn ${left} dòng chưa dọn: chạy lại.` : "Đã dọn xong; mọi object R2 vẫn đọc được.");
    return left ? 1 : 0;
  } finally {
    store.close();
  }
}

await cli(import.meta.url, main);
