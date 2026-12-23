// Phần chung của các script R2: gọi wrangler, đọc/ghi D1 và R2, sao lưu. Chỉ làm việc với database và bucket của dự án
// (databases.mjs là ngoại lệ: nó liệt kê mọi database nhưng không đọc dữ liệu ngoài tên bảng và số dòng).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { BUCKET_NAME, sha256Text } from "../../src/admin/botData.ts";

export const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const DB_NAME = "entertainment";
const WRANGLER = join(API_DIR, "node_modules/wrangler/bin/wrangler.js");

/** Lỗi có thông báo cho người dùng (không in stack). */
export class Stop extends Error {}

export function parseArgs(argv, extra = []) {
  const flags = { apply: false, target: null, persistTo: join(API_DIR, ".wrangler/state"), rest: [] };
  const valued = new Set(["--persist-to", ...extra]);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--local" || arg === "--remote") {
      if (flags.target && flags.target !== arg.slice(2)) throw new Stop("Chỉ chọn một trong --local và --remote.");
      flags.target = arg.slice(2);
    } else if (arg === "--apply") flags.apply = true;
    else if (valued.has(arg)) {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Stop(`Thiếu giá trị cho ${arg}.`);
      if (arg === "--persist-to") flags.persistTo = resolve(value);
      else flags[arg.slice(2)] = value;
    } else if (arg.startsWith("--")) throw new Stop(`Không hiểu tham số ${arg}.`);
    else flags.rest.push(arg);
  }
  return flags;
}

export function runWrangler(args, cwd) {
  try {
    return execFileSync(process.execPath, [WRANGLER, ...args], {
      cwd,
      encoding: "utf8",
      maxBuffer: 1024 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false", CLOUDFLARE_CF_FETCH_ENABLED: "false" },
    });
  } catch (e) {
    const error = new Error(`wrangler ${args.slice(0, 3).join(" ")} lỗi:\n${e.stdout ?? ""}${e.stderr ?? ""}`);
    error.output = `${e.stdout ?? ""}${e.stderr ?? ""}`;
    throw error;
  }
}

export const defaultIo = () => ({
  wrangler: runWrangler,
  log: (line) => console.log(line),
  async ask(question) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await rl.question(question);
    } finally {
      rl.close();
    }
  },
});

/** wrangler in JSON sau vài dòng chữ cũng vẫn đọc được. */
export function parseJson(output) {
  const start = output.search(/^[[{]/m);
  if (start < 0) throw new Error(`Không đọc được JSON từ wrangler:\n${output}`);
  return JSON.parse(output.slice(start));
}

/** Thư mục tạm chứa cấu hình wrangler riêng: không sửa wrangler.toml của repo, không đọc .dev.vars. */
export function tempConfig(databases, persistTo) {
  const dir = mkdtempSync(join(tmpdir(), "gm-r2-"));
  const file = join(dir, "wrangler.json");
  writeFileSync(
    file,
    JSON.stringify({
      name: "gm-r2-scripts",
      compatibility_date: "2026-12-01",
      d1_databases: databases.map((d, i) => ({ binding: `DB${i}`, database_name: d.name, database_id: d.id })),
    }),
  );
  // `d1 export --local` không nhận --persist-to, nên trỏ kho cục bộ mặc định của thư mục tạm về đúng chỗ.
  if (persistTo) {
    mkdirSync(persistTo, { recursive: true });
    mkdirSync(join(dir, ".wrangler"));
    symlinkSync(persistTo, join(dir, ".wrangler/state"), "junction");
  }
  return { dir, file, dispose: () => rmSync(dir, { recursive: true, force: true }) };
}

export function localDatabaseId() {
  const toml = readFileSync(join(API_DIR, "wrangler.toml"), "utf8");
  const id = toml.match(/^database_id = "([0-9a-f-]{36})"/m)?.[1];
  if (!id) throw new Stop("Không đọc được database_id trong wrangler.toml.");
  return id;
}

export const listDatabases = (io, cwd) => parseJson(io.wrangler(["d1", "list", "--json"], cwd));

export function literal(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Số không hợp lệ trong SQL.");
    return String(value);
  }
  const text = String(value);
  if (text.includes("\0")) throw new Error("Chuỗi chứa ký tự NUL.");
  return `'${text.replaceAll("'", "''")}'`;
}

/** Thay ?1, ?2… của câu lệnh dùng chung bằng hằng SQL (wrangler không nhận tham số). */
export const inline = (sql, params = []) => sql.replace(/\?(\d+)/g, (_, n) => literal(params[n - 1]));

/** Chia mảng thành các phần có JSON ngắn, để mỗi lệnh vừa giới hạn độ dài dòng lệnh và câu lệnh của D1. */
export function chunks(rows, max = 12_000) {
  const out = [];
  let part = [];
  let size = 2;
  for (const row of rows) {
    const length = JSON.stringify(row).length + 1;
    if (part.length && size + length > max) {
      out.push(part);
      part = [];
      size = 2;
    }
    part.push(row);
    size += length;
  }
  if (part.length) out.push(part);
  return out;
}

/** D1 và R2 của dự án, qua wrangler. */
export function open(flags, io) {
  if (!flags.target) throw new Stop("Chọn nơi chạy: --local (thử) hoặc --remote (Cloudflare thật).");
  const remote = flags.target === "remote";
  let id = localDatabaseId();
  if (remote) {
    const probe = mkdtempSync(join(tmpdir(), "gm-r2-"));
    try {
      const found = listDatabases(io, probe).filter((d) => d.name === DB_NAME);
      if (found.length !== 1) throw new Stop(`Không thấy đúng một database tên ${DB_NAME} trên tài khoản đang đăng nhập.`);
      id = found[0].uuid;
    } finally {
      rmSync(probe, { recursive: true, force: true });
    }
  }
  const config = tempConfig([{ name: DB_NAME, id }], remote ? null : flags.persistTo);
  const where = remote ? "--remote" : "--local";
  const wrangler = (args) => io.wrangler([...args, "--config", config.file], config.dir);
  let serial = 0;
  const tmp = () => join(config.dir, `object-${++serial}`);

  /** Trả về mảng kết quả, mỗi câu lệnh một mảng dòng. */
  const execute = (sql) => parseJson(wrangler(["d1", "execute", DB_NAME, where, "--json", "--command", sql])).map((r) => r.results);
  return {
    target: flags.target,
    wrangler,
    where,
    dir: config.dir,
    close: config.dispose,
    execute,
    query: (sql, params) => execute(inline(sql, params))[0],
    /** `null` khi object không đọc được; lý do khác "không có" được in ra. */
    get(key) {
      const file = tmp();
      try {
        wrangler(["r2", "object", "get", `${BUCKET_NAME}/${key}`, where, "--file", file]);
      } catch (e) {
        if (!/does not exist|NoSuchKey|not found/i.test(e.output ?? "")) throw e;
        return null;
      }
      return existsSync(file) ? readFileSync(file, "utf8") : null;
    },
    put(key, text) {
      const file = tmp();
      writeFileSync(file, text);
      wrangler(["r2", "object", "put", `${BUCKET_NAME}/${key}`, where, "--file", file, "--content-type", "application/json"]);
    },
  };
}

/** Nội dung object đúng hash, ngược lại `null`. */
export async function readVerified(store, key, sha256) {
  const text = store.get(key);
  return text !== null && (await sha256Text(text)) === sha256 ? text : null;
}

/** Nạp file SQL của `d1 export` vào SQLite trong bộ nhớ: vừa kiểm file khôi phục được, vừa đọc lại để so. */
export async function loadDump(file) {
  const { DatabaseSync } = await import("node:sqlite");
  const sql = readFileSync(file, "utf8");
  if (!sql.trim()) throw new Stop(`File sao lưu rỗng: ${file}`);
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });
  db.exec(sql);
  return db;
}

/** Chạy `main` khi file được gọi trực tiếp. */
export async function cli(url, main) {
  if (!process.argv[1] || fileURLToPath(url) !== resolve(process.argv[1])) return;
  try {
    process.exitCode = (await main(process.argv.slice(2), defaultIo())) ?? 0;
  } catch (e) {
    console.error(e instanceof Stop ? e.message : e);
    process.exitCode = 1;
  }
}
