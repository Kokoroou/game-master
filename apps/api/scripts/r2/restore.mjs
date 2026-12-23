#!/usr/bin/env node
// Khôi phục bản sao trong D1 từ file cleanup.mjs đã sao lưu. Chỉ thêm lại dòng thiếu và điền lại cột đã làm rỗng;
// không ghi đè dữ liệu đang có. Mặc định chỉ xem trước.
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cli, DB_NAME, inline, literal, loadDump, open, parseArgs, Stop } from "./lib.mjs";

const PIECE = 20_000;
const RESULT_COLUMNS = ["id", "scale", "game", "preset", "spec_hash", "seed", "bot_a", "bot_b", "game_index", "first_seat", "result", "recorded_at"];
const TIMING_COLUMNS = ["seed", "scale", "run", "bot", "speed", "moves", "bins"];

function inserts(table, columns, rows) {
  const out = [];
  for (let i = 0; i < rows.length; i += 100) {
    const values = rows.slice(i, i + 100).map((r) => `(${columns.map((c) => literal(r[c])).join(", ")})`);
    out.push(`INSERT OR IGNORE INTO ${table} (${columns.join(", ")}) VALUES ${values.join(",\n")};`);
  }
  return out;
}

/** Một dòng tải lên có thể dài hơn giới hạn một câu lệnh của D1: điền từng đoạn, chạy dở thì chạy lại được. */
function ratingStatements(row) {
  const chars = Array.from(row.data);
  const out = [
    inline("INSERT OR IGNORE INTO game_master_bot_ratings (id, uploaded_by, created_at, data) VALUES (?1, ?2, ?3, '');", [row.id, row.uploaded_by, row.created_at]),
  ];
  for (let at = 0; at < chars.length; at += PIECE) {
    const piece = chars.slice(at, at + PIECE).join("");
    out.push(inline("UPDATE game_master_bot_ratings SET data = data || ?1 WHERE id = ?2 AND length(data) = ?3;", [piece, row.id, at]));
  }
  return out;
}

export async function main(argv, io) {
  const flags = parseArgs(argv, ["--backup"]);
  if (!flags.backup) throw new Stop("Thiếu --backup <đường dẫn tới d1-export.sql>.");
  const dump = await loadDump(resolve(flags.backup));
  const ratings = dump.prepare("SELECT id, uploaded_by, created_at, data FROM game_master_bot_ratings WHERE data <> ''").all();
  const results = dump.prepare("SELECT * FROM game_master_bot_results ORDER BY id").all();
  const timing = dump.prepare("SELECT * FROM game_master_bot_timing").all();
  io.log(`Trong file: ${ratings.length} bản tải lên, ${results.length} ván, ${timing.length} dòng thời gian.`);
  if (!flags.apply) {
    io.log("Chạy thử: chưa đổi gì. Thêm --apply để khôi phục.");
    return 0;
  }
  const store = open(flags, io);
  try {
    const phrase = `KHOI PHUC ${flags.target}`;
    if ((await io.ask(`Gõ đúng "${phrase}" để khôi phục: `)) !== phrase) {
      io.log("Không khớp: đã huỷ.");
      return 1;
    }
    const sql = [
      // Tài khoản đã xoá sau lúc sao lưu không được làm sống lại id người tải.
      ...ratings.flatMap((r) => ratingStatements({ ...r, uploaded_by: "" })),
      ...inserts("game_master_bot_results", RESULT_COLUMNS, results),
      ...inserts("game_master_bot_timing", TIMING_COLUMNS, timing),
    ].join("\n");
    const file = join(store.dir, "restore.sql");
    writeFileSync(file, sql);
    if (sql) store.wrangler(["d1", "execute", DB_NAME, store.where, "--yes", "--file", file]);
    io.log("Đã khôi phục. Chạy `cleanup.mjs` (không --apply) để đối chiếu lại.");
    return 0;
  } finally {
    store.close();
  }
}

await cli(import.meta.url, main);
