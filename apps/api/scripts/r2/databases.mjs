#!/usr/bin/env node
// Xem mọi database D1 trên tài khoản (chỉ đọc), sao lưu một database, hoặc xoá đúng một database được gõ tên.
//   node scripts/r2/databases.mjs list
//   node scripts/r2/databases.mjs backup <tên>
//   node scripts/r2/databases.mjs delete <tên> [--apply]
// Không bao giờ xoá `entertainment` hay database có bảng không mang tiền tố game_master_. Không xoá hàng loạt.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API_DIR, cli, DB_NAME, listDatabases, loadDump, parseArgs, parseJson, Stop, tempConfig } from "./lib.mjs";

const PREFIX = "game_master_";
/** Đối tượng của chính SQLite và D1. */
const system = (name) => /^(sqlite_|_cf_)/.test(name);

/** Lý do không được xoá; mảng rỗng = được. */
export function refusals(database, objects) {
  const out = [];
  if (database.name.toLowerCase() === DB_NAME) out.push(`${DB_NAME} là database đang dùng (và dùng chung với ứng dụng khác).`);
  const foreign = objects.filter((o) => !system(o.name) && !system(o.tbl_name) && !o.tbl_name.startsWith(PREFIX));
  if (foreign.length) out.push(`có bảng/view không mang tiền tố ${PREFIX}: ${[...new Set(foreign.map((o) => o.tbl_name))].join(", ")}.`);
  return out;
}

const quote = (name) => `"${name.replaceAll('"', '""')}"`;

function inspect(io, database) {
  const config = tempConfig([{ name: database.name, id: database.uuid }], null);
  const wrangler = (args) => io.wrangler([...args, "--config", config.file], config.dir);
  const execute = (sql) => parseJson(wrangler(["d1", "execute", database.name, "--remote", "--json", "--command", sql]))[0].results;
  try {
    const objects = execute("SELECT type, name, tbl_name FROM sqlite_master ORDER BY tbl_name, name");
    const tables = objects
      .filter((o) => o.type === "table" && !system(o.name))
      .map((o) => ({ name: o.name, rows: execute(`SELECT COUNT(*) AS n FROM ${quote(o.name)}`)[0].n }));
    return { objects, tables };
  } finally {
    config.dispose();
  }
}

function describe(io, database, info) {
  io.log(`\n${database.name}  (${database.uuid})`);
  if (!info.tables.length) io.log("  (không có bảng)");
  for (const t of info.tables) io.log(`  ${t.name.padEnd(40)} ${t.rows} dòng${t.name.startsWith(PREFIX) ? "" : "   <- không phải của game-master"}`);
  const no = refusals(database, info.objects);
  io.log(no.length ? `  GIỮ: ${no.join(" ")}` : "  Script cho phép xoá (chỉ có bảng game_master_ hoặc rỗng). Kiểm Worker nào còn gắn database này trước.");
}

async function backup(io, database, info, dir) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${database.name.replace(/[^A-Za-z0-9._-]/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}.sql`);
  const config = tempConfig([{ name: database.name, id: database.uuid }], null);
  try {
    io.wrangler(["d1", "export", database.name, "--remote", "--skip-confirmation", "--output", file, "--config", config.file], config.dir);
  } finally {
    config.dispose();
  }
  if (info.tables.length) {
    const db = await loadDump(file);
    for (const t of info.tables) {
      const { n } = db.prepare(`SELECT COUNT(*) AS n FROM ${quote(t.name)}`).get();
      if (n !== t.rows) throw new Stop(`Sao lưu ${file}: bảng ${t.name} có ${n} dòng, database có ${t.rows}. Không xoá.`);
    }
    db.close();
  }
  io.log(`Đã sao lưu${info.tables.length ? " và nạp thử" : " (database rỗng)"}: ${file}`);
}

export async function main(argv, io) {
  const flags = parseArgs(argv, ["--backup-dir"]);
  if (flags.target === "local") throw new Stop("Script này chỉ xem tài khoản Cloudflare (không có bản --local).");
  const [command = "list", name, ...more] = flags.rest;
  if (!["list", "backup", "delete"].includes(command) || more.length) throw new Stop("Dùng: databases.mjs list | backup <tên> | delete <tên> [--apply]");
  const probe = mkdtempSync(join(tmpdir(), "gm-r2-"));
  const all = () => {
    try {
      return listDatabases(io, probe);
    } finally {
      rmSync(probe, { recursive: true, force: true });
      mkdirSync(probe);
    }
  };
  try {
    const databases = all();
    if (command === "list") {
      for (const database of databases) {
        try {
          describe(io, database, inspect(io, database));
        } catch (e) {
          io.log(`\n${database.name}: không đọc được (${e.message.split("\n")[0]}). Giữ.`);
        }
      }
      return 0;
    }
    if (!name) throw new Stop("Thiếu tên database.");
    const found = databases.filter((d) => d.name === name);
    if (found.length !== 1) throw new Stop(`Không có đúng một database tên chính xác "${name}".`);
    const [database] = found;
    const info = inspect(io, database);
    describe(io, database, info);
    const dir = flags["backup-dir"] ?? join(API_DIR, ".r2-backups");
    if (command === "backup") {
      await backup(io, database, info, dir);
      return 0;
    }
    const no = refusals(database, info.objects);
    if (no.length) throw new Stop(`KHÔNG XOÁ ${name}: ${no.join(" ")}`);
    if (!flags.apply) {
      io.log("Chạy thử: chưa xoá gì. Thêm --apply để xoá.");
      return 0;
    }
    await backup(io, database, info, dir);
    const phrase = `XOA DATABASE ${name}`;
    if ((await io.ask(`Xoá database là không lấy lại được. Gõ đúng "${phrase}": `)) !== phrase) {
      io.log("Không khớp: đã huỷ, chưa xoá gì.");
      return 1;
    }
    const again = inspect(io, database);
    if (JSON.stringify(again) !== JSON.stringify(info) || all().filter((d) => d.name === name && d.uuid === database.uuid).length !== 1) {
      throw new Stop("KHÔNG XOÁ: database đã đổi trong lúc chờ.");
    }
    const config = tempConfig([{ name: database.name, id: database.uuid }], null);
    try {
      io.wrangler(["d1", "delete", name, "--skip-confirmation", "--config", config.file], config.dir);
    } finally {
      config.dispose();
    }
    io.log(`Đã xoá database ${name}.`);
    return 0;
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}

await cli(import.meta.url, main);
