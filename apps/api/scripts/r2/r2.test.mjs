// Chạy thử các script trên D1/R2 cục bộ thật của wrangler (`npm run test:r2`, vài phút). databases.mjs cần lệnh chỉ có trên
// tài khoản (`d1 list`, `d1 delete`) nên được thử với một wrangler giả.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { main as cleanup } from "./cleanup.mjs";
import { main as databases, refusals } from "./databases.mjs";
import { API_DIR, DB_NAME, open, runWrangler } from "./lib.mjs";
import { main as migrate } from "./migrate.mjs";
import { main as restore } from "./restore.mjs";

const root = mkdtempSync(join(tmpdir(), "gm-r2-test-"));
const state = join(root, "state");
const backups = join(root, "backups");
const flags = ["--local", "--persist-to", state];
after(() => rmSync(root, { recursive: true, force: true }));

function io(answer = "") {
  const out = [];
  const asked = [];
  return {
    out,
    asked,
    text: () => out.join("\n"),
    wrangler: runWrangler,
    log: (line) => out.push(line),
    ask: async (q) => {
      asked.push(q);
      return typeof answer === "function" ? answer(q) : answer;
    },
  };
}
const phraseIn = (q) => q.match(/"([^"]+)"/)[1];

let store;
const rows = (sql) => store.execute(sql)[0];
const count = (table) => rows(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
const counts = () => [count("game_master_bot_results"), count("game_master_bot_timing"), rows("SELECT COUNT(*) AS n FROM game_master_bot_ratings WHERE data <> ''")[0].n];
const foreign = () => JSON.stringify([rows("SELECT * FROM bot_results"), rows("SELECT * FROM other_app_notes"), rows("SELECT * FROM game_master_users")]);
const pointer = (kind) => rows(`SELECT r2_key, sha256 FROM game_master_bot_objects WHERE kind = '${kind}' ORDER BY scale, seed LIMIT 1`)[0];
/** Dấu cron của Worker (ở production do Worker ghi). */
function beat(at = Date.now()) {
  const p = pointer("ledger") ?? { r2_key: "", sha256: "" };
  rows(`INSERT OR REPLACE INTO game_master_bot_objects VALUES ('heartbeat', 0, '', '', '${p.r2_key}', '${p.sha256}', 0, 0, ${at})`);
}
const run = async (script, args, answer) => {
  const spy = io(answer);
  try {
    return { code: await script([...flags, ...args], spy), spy };
  } catch (e) {
    return { code: "stop", spy, error: e.message };
  }
};
const clean = (answer) => run(cleanup, ["--apply", "--backup-dir", backups], answer);
const refused = async (pattern) => {
  const before = counts();
  const res = await clean(phraseIn);
  assert.equal(res.code, "stop");
  assert.match(res.error, pattern);
  assert.equal(res.spy.asked.length, 0, "không được hỏi xác nhận khi đối chiếu hỏng");
  assert.deepEqual(counts(), before);
};

/** Bản tải lên lớn hơn giới hạn một câu lệnh của D1 (100 KB), có ký tự cần escape. */
const upload = (seed) =>
  JSON.stringify({
    seed,
    note: "nháy ' đơn, tiếng Việt, ".repeat(6000),
    scales: [{ id: "chess", spec_hash: "c", bots: [{ bot: "random", elo: 1000, bound: "anchor", games: 3 }], pairs: [{ a_wins: 2, draws: 1, b_wins: 0 }], timing: [{ bot: "random", bins: [0, 4, 1] }] }],
  });
const seedSql = () => {
  const q = (s) => `'${s.replaceAll("'", "''")}'`;
  const out = [
    "CREATE TABLE bot_results (id INTEGER PRIMARY KEY, note TEXT);",
    "INSERT INTO bot_results VALUES (1, 'của ứng dụng khác');",
    "CREATE TABLE other_app_notes (x TEXT);",
    "INSERT INTO other_app_notes VALUES ('giữ nguyên');",
    "INSERT INTO game_master_users (id, display_name, created_at) VALUES ('u1', 'An', 0);",
  ];
  // Ba đoạn ghép lại để mỗi câu lệnh ngắn hơn giới hạn của D1.
  const big = upload(1);
  out.push(`INSERT INTO game_master_bot_ratings (id, uploaded_by, created_at, data) VALUES (1, 'u1', 100, ${q(big.slice(0, 40000))});`);
  for (let i = 40000; i < big.length; i += 40000) out.push(`UPDATE game_master_bot_ratings SET data = data || ${q(big.slice(i, i + 40000))} WHERE id = 1;`);
  out.push(`INSERT INTO game_master_bot_ratings (id, uploaded_by, created_at, data) VALUES (2, 'u1', 200, '{"seed":2,"scales":[]}');`);
  for (const [scale, seed] of [["chess", 1], ["go", 1], ["chess", 2]]) {
    for (let i = 0; i < 40; i++) {
      out.push(
        `INSERT INTO game_master_bot_results (scale, game, preset, spec_hash, seed, bot_a, bot_b, game_index, first_seat, result, recorded_at)
         VALUES ('${scale}', '${scale}', NULL, 'h', ${seed}, 'mcts:${i % 2 ? 10 : 100}', 'random', ${i}, 'a', '${"abdt"[i % 4]}', ${1000 + i});`,
      );
    }
  }
  out.push("INSERT INTO game_master_bot_timing VALUES (1, 'chess', 'r1', 'random', 1.5, 7, '[3,4]');");
  out.push("INSERT INTO game_master_bot_timing VALUES (1, 'go', 'r1', 'random', 1, 2, '[2]');");
  return out.join("\n");
};

before(() => {
  runWrangler(["d1", "migrations", "apply", DB_NAME, "--local", "--persist-to", state], API_DIR);
  const file = join(root, "seed.sql");
  writeFileSync(file, seedSql());
  runWrangler(["d1", "execute", DB_NAME, "--local", "--persist-to", state, "--yes", "--file", file], API_DIR);
  store = open({ target: "local", persistTo: state }, io());
});
after(() => store?.close());

describe("migrate, cleanup, restore trên D1/R2 cục bộ", { concurrency: 1 }, () => {
  let original;
  let untouched;

  it("chạy thử không ghi gì; chưa chuyển thì cleanup từ chối", async () => {
    original = rows("SELECT id, data FROM game_master_bot_ratings ORDER BY id");
    assert.ok(original[0].data.length > 100_000);
    untouched = foreign();
    const res = await run(migrate, []);
    assert.equal(res.code, 0);
    assert.match(res.spy.text(), /2 bản tải lên, 3 sổ kết quả, 2 file thời gian/);
    assert.equal(count("game_master_bot_objects") + count("game_master_bot_uploads") + count("game_master_bot_scores"), 0);
    await refused(/dấu của Worker/);
    beat();
    await refused(/không có trong bucket/);
  });

  it("migrate --apply chép và tổng hợp, không đụng dữ liệu cũ; chạy lại không ghi thêm", async () => {
    const before = counts();
    const res = await run(migrate, ["--apply"]);
    assert.equal(res.code, 0, res.spy.text() + (res.error ?? ""));
    assert.match(res.spy.text(), /Khớp: 2 bản tải lên, 120 ván, 2 dòng thời gian/);
    assert.deepEqual(counts(), before);
    assert.deepEqual(rows("SELECT id, data FROM game_master_bot_ratings ORDER BY id"), original);
    assert.equal(rows("SELECT SUM(a_wins + draws + b_wins + truncated) AS n FROM game_master_bot_pair_stats")[0].n, 120);
    const score = rows("SELECT elo, moves FROM game_master_bot_scores WHERE scale = 'chess'")[0];
    assert.deepEqual(score, { elo: 1000, moves: 5 });
    const again = await run(migrate, ["--apply"]);
    assert.match(again.spy.text(), /0 bản tải lên, 0 sổ kết quả, 0 file thời gian; sửa 0/);
  });

  it("chạy dở: thiếu con trỏ, tổng hoặc điểm thì chạy lại là đủ", async () => {
    rows("DELETE FROM game_master_bot_objects WHERE kind = 'ledger' AND scale = 'go'");
    rows("DELETE FROM game_master_bot_pair_stats WHERE scale = 'chess' AND seed = 2");
    rows("DELETE FROM game_master_bot_scores");
    beat();
    await refused(/chưa có object|không khớp object|thiếu dòng/);
    const res = await run(migrate, ["--apply"]);
    assert.equal(res.code, 0, res.spy.text());
    assert.match(res.spy.text(), /1 bản tải lên, 2 sổ kết quả/);
  });

  it("object hỏng hoặc mất: cleanup từ chối, migrate dựng lại đúng nội dung", async () => {
    for (const kind of ["ledger", "timing"]) {
      const p = pointer(kind);
      store.put(p.r2_key, "{}");
      beat();
      await refused(/sai hash|không có trong bucket/);
      assert.equal((await run(migrate, ["--apply"])).code, 0);
    }
    const [upload] = rows("SELECT r2_key FROM game_master_bot_uploads WHERE ref = 'legacy:1'");
    store.wrangler(["r2", "object", "delete", `game-master-bot-data/${upload.r2_key}`, "--local"]);
    beat();
    await refused(/thiếu hoặc sai hash/);
    assert.equal((await run(migrate, ["--apply"])).code, 0);
  });

  it("dòng cũ mới xuất hiện sau khi chuyển: từ chối cho tới khi chuyển tiếp; dòng mâu thuẫn thì luôn từ chối", async () => {
    rows(
      `INSERT INTO game_master_bot_results (scale, game, spec_hash, seed, bot_a, bot_b, game_index, first_seat, result, recorded_at)
       VALUES ('chess', 'chess', 'h', 1, 'mcts:100', 'random', 40, 'a', 'a', 5000)`,
    );
    beat();
    await refused(/không có hoặc khác/);
    assert.equal((await run(migrate, ["--apply"])).code, 0);
    rows("UPDATE game_master_bot_results SET result = 'b' WHERE scale = 'chess' AND seed = 1 AND game_index = 40");
    beat();
    await refused(/không có hoặc khác/);
    assert.equal((await run(migrate, ["--apply"])).code, 1);
    rows("UPDATE game_master_bot_results SET result = 'a' WHERE scale = 'chess' AND seed = 1 AND game_index = 40");
  });

  it("dấu Worker cũ thì từ chối; chạy thử và gõ sai xác nhận không đổi gì", async () => {
    beat(Date.now() - 3 * 60 * 60 * 1000);
    await refused(/dấu của Worker/);
    beat();
    const before = counts();
    const dry = await run(cleanup, []);
    assert.equal(dry.code, 0, dry.error);
    assert.equal(dry.spy.asked.length, 0);
    const wrong = await clean("XOA");
    assert.equal(wrong.code, 1);
    assert.deepEqual(counts(), before);
  });

  it("dữ liệu đổi trong lúc chờ xác nhận thì không dọn", async () => {
    beat();
    const before = counts();
    const res = await clean((q) => {
      rows("UPDATE game_master_bot_timing SET moves = moves + 0, speed = 9 WHERE scale = 'go'");
      return phraseIn(q);
    });
    assert.equal(res.code, "stop");
    assert.deepEqual(counts(), before);
    rows("UPDATE game_master_bot_timing SET speed = 1 WHERE scale = 'go'");
  });

  it("cleanup --apply sao lưu rồi chỉ dọn đúng allowlist; chạy lại không còn gì", async () => {
    beat();
    const objects = count("game_master_bot_objects");
    const res = await clean(phraseIn);
    assert.equal(res.code, 0, res.spy.text() + (res.error ?? ""));
    assert.deepEqual(counts(), [0, 0, 0]);
    assert.equal(count("game_master_bot_ratings"), 2);
    assert.equal(count("game_master_bot_objects"), objects);
    assert.equal(foreign(), untouched);
    const [dir] = readdirSync(backups).sort().slice(-1);
    const dump = new DatabaseSync(":memory:");
    dump.exec(readFileSync(join(backups, dir, "d1-export.sql"), "utf8"));
    assert.equal(dump.prepare("SELECT COUNT(*) AS n FROM game_master_bot_results").get().n, 121);
    assert.deepEqual(dump.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name), [
      "game_master_bot_ratings",
      "game_master_bot_results",
      "game_master_bot_timing",
    ]);
    const again = await clean(phraseIn);
    assert.equal(again.code, 0);
    assert.match(again.spy.text(), /Không còn bản sao/);
  });

  it("restore điền lại đúng từng byte, chạy lại không nhân đôi, không đụng bảng khác", async () => {
    const [dir] = readdirSync(backups).sort().slice(-1);
    const args = ["--backup", join(backups, dir, "d1-export.sql")];
    assert.equal((await run(restore, args)).code, 0);
    assert.deepEqual(counts(), [0, 0, 0]);
    for (let i = 0; i < 2; i++) {
      const res = await run(restore, [...args, "--apply"], phraseIn);
      assert.equal(res.code, 0, res.error);
      assert.deepEqual(counts(), [121, 2, 2]);
      assert.deepEqual(rows("SELECT id, data FROM game_master_bot_ratings ORDER BY id"), original);
    }
    assert.equal(foreign(), untouched);
    beat();
    assert.equal((await run(cleanup, [])).code, 0);
  });
});

describe("databases.mjs (wrangler giả)", () => {
  const account = {
    entertainment: ["game_master_users"],
    "game-master": ["users", "sessions", "d1_migrations"],
    "gm-scratch": ["game_master_a"],
    mixed: ["game_master_a", "other_app"],
  };
  function fake(answer) {
    const calls = [];
    const spy = io(answer);
    spy.wrangler = (args) => {
      calls.push(args);
      const [, command, name] = args;
      const tables = account[name] ?? [];
      if (command === "list") return JSON.stringify(Object.keys(account).map((n, i) => ({ name: n, uuid: `id-${i}` })));
      if (command === "execute") {
        const sql = args[args.indexOf("--command") + 1];
        const results = sql.includes("sqlite_master") ? tables.map((t) => ({ type: "table", name: t, tbl_name: t })) : [{ n: 0 }];
        return JSON.stringify([{ results }]);
      }
      if (command === "export") {
        writeFileSync(args[args.indexOf("--output") + 1], tables.map((t) => `CREATE TABLE "${t}" (x);`).join("\n"));
        return "";
      }
      if (command === "delete") return "";
      throw new Error(`lệnh lạ ${command}`);
    };
    return { spy, calls, deleted: () => calls.filter((c) => c[1] === "delete").map((c) => c[2]) };
  }
  const attempt = async (args, answer) => {
    const f = fake(answer);
    try {
      return { ...f, code: await databases([...args, "--backup-dir", backups], f.spy) };
    } catch (e) {
      return { ...f, code: "stop", error: e.message };
    }
  };

  it("list chỉ đọc", async () => {
    const res = await attempt(["list"]);
    assert.equal(res.code, 0);
    assert.ok(res.calls.every((c) => c[1] === "list" || (c[1] === "execute" && /^SELECT /.test(c[c.indexOf("--command") + 1]))));
  });

  it("không xoá entertainment, database có bảng lạ, tên gần đúng, hay khi thiếu --apply hoặc gõ sai", async () => {
    for (const name of ["entertainment", "game-master", "mixed", "gm-", "gm-scratc*"]) {
      const res = await attempt(["delete", name, "--apply"], phraseIn);
      assert.equal(res.code, "stop", name);
      assert.deepEqual(res.deleted(), []);
    }
    assert.equal((await attempt(["delete", "gm-scratch", "mixed", "--apply"], phraseIn)).code, "stop");
    assert.deepEqual((await attempt(["delete", "gm-scratch"], phraseIn)).deleted(), []);
    assert.deepEqual((await attempt(["delete", "gm-scratch", "--apply"], "XOA DATABASE")).deleted(), []);
    assert.ok(refusals({ name: "Entertainment" }, []).length);
  });

  it("xoá đúng một database sau khi sao lưu và gõ xác nhận", async () => {
    const res = await attempt(["delete", "gm-scratch", "--apply"], phraseIn);
    assert.equal(res.code, 0, res.error);
    assert.deepEqual(res.deleted(), ["gm-scratch"]);
    assert.ok(res.calls.findIndex((c) => c[1] === "export") < res.calls.findIndex((c) => c[1] === "delete"));
  });
});
