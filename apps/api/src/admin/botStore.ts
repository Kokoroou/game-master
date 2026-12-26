/**
 * Ghi và đọc dữ liệu đấu bot ở R2 (ADR 0015). Hai chế độ:
 * - Chưa có binding `BOT_DATA` và D1 chưa trỏ tới object nào: ghi như cũ vào các bảng D1.
 * - Có binding: chuỗi kết quả, thời gian đi nước và JSON tải lên ghi vào R2; D1 giữ bản tổng hợp và khoá + hash.
 * D1 đã trỏ tới R2 mà Worker mất binding thì từ chối ghi, để sổ không tách làm hai.
 *
 * Bất biến: có con trỏ cho một khoá thì object đó chứa mọi ván (mọi lượt đo) còn ở bảng cũ của khoá đó, vì lần tạo đầu
 * tiên gộp luôn dữ liệu cũ. Nhờ vậy đọc không cộng hai lần.
 */
import { ApiError } from "../errors";
import type { Bindings } from "../types";
import {
  keyId,
  LEGACY_LEDGER,
  LEGACY_TIMING,
  legacyPair,
  mergeLedger,
  mergeTiming,
  objectPath,
  sha256Text,
  statRows,
  UPSERT_STATS,
  type IncomingPair,
  type Ledger,
  type LegacyRow,
  type LegacyTimingRow,
  type ObjectKey,
  type Timing,
  type TimingEntry,
} from "./botData";

export const unavailable = () => new ApiError(503, "r2_unavailable", "Kho dữ liệu đấu bot (R2) chưa sẵn sàng; thử lại sau.");

/** D1 đã có dữ liệu nằm ở R2 hay chưa. */
export async function r2InUse(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS x FROM game_master_bot_uploads UNION ALL SELECT 1 FROM game_master_bot_objects WHERE kind <> 'heartbeat' LIMIT 1")
    .first();
  return row !== null;
}

/** `null` = ghi theo cách cũ. Ném 503 khi D1 đã trỏ tới R2 mà không có binding. */
export async function bucketForWrite(env: Bindings): Promise<R2Bucket | null> {
  if (env.BOT_DATA) return env.BOT_DATA;
  if (await r2InUse(env.DB)) throw unavailable();
  return null;
}

/** Đọc object và đối chiếu hash; thiếu hoặc hỏng → `null`. */
export async function readObject(bucket: R2Bucket, key: string, sha256: string): Promise<string | null> {
  const object = await bucket.get(key);
  if (!object) return null;
  const text = await object.text();
  return (await sha256Text(text)) === sha256 ? text : null;
}

export async function putObject(bucket: R2Bucket, key: string, text: string, sha256: string): Promise<void> {
  // R2 tự đối chiếu sha256 với nội dung nhận được.
  await bucket.put(key, text, { sha256, httpMetadata: { contentType: "application/json" } });
}

export interface LedgerChange {
  seed: number;
  scale: string;
  spec_hash: string;
  game: string;
  preset: string | null;
  pairs: IncomingPair[];
}

export interface TimingChange {
  seed: number;
  scale: string;
  runs: TimingEntry[];
}

export interface Changes {
  ledgers: LedgerChange[];
  timings: TimingChange[];
  /** Lệnh chạy cùng giao dịch với việc đổi con trỏ. */
  statements: D1PreparedStatement[];
  /** Điều kiện SQL thêm, sai thì cả giao dịch bị huỷ. */
  guard?: { sql: string; binds: unknown[] };
}

interface Pointer {
  kind: "ledger" | "timing";
  seed: number;
  scale: string;
  spec_hash: string;
  r2_key: string;
  sha256: string;
}

const ATTEMPTS = 6;
const CONFLICT = "game_master_bot_objects.kind";
const TUPLES = "SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3 FROM json_each(?1)";

/**
 * Các cặp đã có ván trong sổ kết quả của từng [thang, bộ luật]: ở R2 nếu đã có con trỏ, không thì ở bảng cũ. Sổ gồm mọi
 * ván đã nhận, kể cả từ bản tải lên không qua chia việc.
 */
export async function recordedPairs(
  db: D1Database,
  bucket: R2Bucket | null,
  seed: number,
  scales: [scale: string, spec_hash: string][],
): Promise<{ scale: string; spec_hash: string; bot_a: string; bot_b: string; results: string }[]> {
  const wanted = JSON.stringify(scales.map(([scale, spec_hash]) => ["ledger", seed, scale, spec_hash]));
  const found = bucket
    ? (await db.prepare(`SELECT kind, seed, scale, spec_hash, r2_key, sha256 FROM game_master_bot_objects WHERE (kind, seed, scale, spec_hash) IN (${TUPLES})`).bind(wanted).all<Pointer>()).results
    : [];
  const out = [];
  for (const p of found) {
    const text = await readObject(bucket!, p.r2_key, p.sha256);
    if (text === null) throw unavailable();
    out.push(...(JSON.parse(text) as Ledger).pairs.map((x) => ({ ...x, scale: p.scale, spec_hash: p.spec_hash })));
  }
  const moved = new Set(found.map((p) => `${p.scale}|${p.spec_hash}`));
  const old = scales.filter(([scale, spec]) => !moved.has(`${scale}|${spec}`)).map(([scale, spec]) => [seed, scale, spec]);
  if (old.length) {
    const { results } = await db.prepare(LEGACY_LEDGER).bind(JSON.stringify(old), null).all<LegacyRow>();
    out.push(...results.map((r) => ({ ...legacyPair(r), scale: r.scale, spec_hash: r.spec_hash })));
  }
  return out;
}

/**
 * Gộp thay đổi vào object R2 rồi đổi con trỏ trong một batch D1. Người khác ghi chen giữa thì batch bị huỷ và làm lại.
 * `prepare` được gọi lại mỗi lần để kiểm điều kiện của yêu cầu (ví dụ lô còn được giữ).
 */
export async function commit(
  db: D1Database,
  bucket: R2Bucket,
  now: number,
  prepare: () => Promise<Changes>,
): Promise<{ added: number; results: D1Result[] }> {
  for (let attempt = 1; ; attempt++) {
    const changes = await prepare();
    const items = [
      ...changes.ledgers.map((c) => ({ key: { kind: "ledger", seed: c.seed, scale: c.scale, spec_hash: c.spec_hash } as ObjectKey, ledger: c, timing: null })),
      ...changes.timings.map((c) => ({ key: { kind: "timing", seed: c.seed, scale: c.scale, spec_hash: "" } as ObjectKey, ledger: null, timing: c })),
    ];
    const wanted = JSON.stringify(items.map(({ key }) => [key.kind, key.seed, key.scale, key.spec_hash]));
    const { results: found } = await db
      .prepare(`SELECT kind, seed, scale, spec_hash, r2_key, sha256 FROM game_master_bot_objects WHERE (kind, seed, scale, spec_hash) IN (${TUPLES})`)
      .bind(wanted)
      .all<Pointer>();
    const pointers = new Map(found.map((p) => [keyId(p), p]));

    // Khoá chưa có con trỏ: gộp dữ liệu còn ở bảng cũ vào object đầu tiên (một truy vấn cho mọi khoá).
    const fresh = items.filter((i) => !pointers.has(keyId(i.key)));
    const freshLedgers = fresh.flatMap((i) => (i.ledger ? [[i.key.seed, i.key.scale, i.key.spec_hash]] : []));
    const freshTimings = fresh.flatMap((i) => (i.timing ? [[i.key.seed, i.key.scale]] : []));
    const oldGames = freshLedgers.length
      ? (await db.prepare(LEGACY_LEDGER).bind(JSON.stringify(freshLedgers), null).all<LegacyRow>()).results
      : [];
    const oldTimings = freshTimings.length
      ? (await db.prepare(LEGACY_TIMING).bind(JSON.stringify(freshTimings)).all<LegacyTimingRow>()).results
      : [];

    let added = 0;
    const expected: unknown[] = [];
    const pointerRows: unknown[] = [];
    const stats: unknown[] = [];
    for (const { key, ledger, timing } of items) {
      const pointer = pointers.get(keyId(key));
      expected.push([key.kind, key.seed, key.scale, key.spec_hash, pointer?.sha256 ?? null]);
      let base: Ledger | Timing | null = null;
      if (pointer) {
        const text = await readObject(bucket, pointer.r2_key, pointer.sha256);
        // Không bao giờ ghi đè lên chỗ đọc không được: mất object thì phải sửa bằng tay (scripts/r2/migrate.mjs).
        if (text === null) throw unavailable();
        base = JSON.parse(text) as Ledger | Timing;
      }

      let next: Ledger | Timing;
      let count: number;
      if (ledger) {
        let current = base as Ledger | null;
        const legacy = oldGames.filter((r) => r.seed === key.seed && r.scale === key.scale && r.spec_hash === key.spec_hash);
        if (!pointer && legacy.length) current = mergeLedger(null, { ...ledger, game: legacy[0]!.game, preset: legacy[0]!.preset }, legacy.map(legacyPair), now).ledger;
        const merged = mergeLedger(current, ledger, ledger.pairs, now);
        added += merged.added;
        next = merged.ledger;
        count = merged.games;
        if (count === 0) continue;
        // Sổ đã có thì tổng của cặp không đổi đã đúng sẵn: chỉ ghi cặp vừa nộp, để một lô không tốn một dòng D1 mỗi cặp.
        const touched = new Set(ledger.pairs.map((p) => `${p.bot_a}|${p.bot_b}`));
        stats.push(...statRows(merged.ledger).filter((r) => !pointer || touched.has(`${r[3]}|${r[4]}`)));
      } else {
        const legacy = oldTimings
          .filter((r) => r.seed === key.seed && r.scale === key.scale)
          .map((r) => ({ run: r.run, bot: r.bot, speed: r.speed, bins: JSON.parse(r.bins) as number[] }));
        const current = pointer ? (base as Timing) : legacy.length ? mergeTiming(null, key, legacy) : null;
        next = mergeTiming(current, key, timing!.runs);
        count = next.runs.length;
        if (count === 0) continue;
      }

      const text = JSON.stringify(next);
      const sha = await sha256Text(text);
      if (pointer?.sha256 === sha) continue;
      const path = objectPath(key, sha);
      await putObject(bucket, path, text, sha);
      pointerRows.push([key.kind, key.seed, key.scale, key.spec_hash, path, sha, new TextEncoder().encode(text).length, count, now]);
    }

    // Chốt chặn đầu giao dịch: chèn NULL vào cột NOT NULL làm cả batch bị huỷ.
    const fail = `INSERT INTO game_master_bot_objects (kind, seed, scale, spec_hash, r2_key, sha256, bytes, items, updated_at)
      SELECT NULL, 0, '', '', '', '', 0, 0, 0`;
    const statements = [
      db
        .prepare(
          `${fail} WHERE EXISTS (SELECT 1 FROM json_each(?1) e LEFT JOIN game_master_bot_objects o
             ON o.kind = e.value ->> 0 AND o.seed = e.value ->> 1 AND o.scale = e.value ->> 2 AND o.spec_hash = e.value ->> 3
             WHERE o.sha256 IS NOT (e.value ->> 4))`,
        )
        .bind(JSON.stringify(expected)),
      ...(changes.guard ? [db.prepare(`${fail} WHERE NOT (${changes.guard.sql})`).bind(...changes.guard.binds)] : []),
      ...(stats.length ? [db.prepare(UPSERT_STATS).bind(JSON.stringify(stats))] : []),
      ...(pointerRows.length
        ? [
            db
              .prepare(
                `INSERT INTO game_master_bot_objects (kind, seed, scale, spec_hash, r2_key, sha256, bytes, items, updated_at)
                 SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5, value ->> 6, value ->> 7, value ->> 8
                 FROM json_each(?1) WHERE true
                 ON CONFLICT (kind, seed, scale, spec_hash) DO UPDATE SET r2_key = excluded.r2_key, sha256 = excluded.sha256,
                   bytes = excluded.bytes, items = excluded.items, updated_at = excluded.updated_at`,
              )
              .bind(JSON.stringify(pointerRows)),
          ]
        : []),
    ];
    const own = statements.length;
    try {
      const results = await db.batch([...statements, ...changes.statements]);
      return { added, results: results.slice(own) };
    } catch (e) {
      if (!(e instanceof Error && e.message.includes(CONFLICT))) throw e;
      if (attempt >= ATTEMPTS) throw new ApiError(503, "busy", "Nhiều máy đang ghi cùng lúc; thử lại.");
    }
  }
}

/**
 * Cron mỗi giờ: ghi nhận Worker đang chạy đọc được bucket, kèm object mới nhất nó thấy. scripts/r2/cleanup.mjs đòi dấu
 * này (còn mới, và object đó có trong bucket script đang dùng) trước khi xoá bản sao trong D1.
 */
export async function heartbeat(db: D1Database, bucket: R2Bucket, now: number): Promise<string> {
  const newest = await db
    .prepare(
      `SELECT r2_key, sha256, updated_at AS at FROM game_master_bot_objects WHERE kind <> 'heartbeat'
       UNION ALL SELECT r2_key, sha256, created_at FROM game_master_bot_uploads ORDER BY at DESC LIMIT 1`,
    )
    .first<{ r2_key: string; sha256: string }>();
  if (newest && (await readObject(bucket, newest.r2_key, newest.sha256)) === null) {
    throw new Error(`Object R2 thiếu hoặc hỏng: ${newest.r2_key}`);
  }
  await db
    .prepare(
      `INSERT INTO game_master_bot_objects (kind, seed, scale, spec_hash, r2_key, sha256, bytes, items, updated_at)
       VALUES ('heartbeat', 0, '', '', ?1, ?2, 0, 0, ?3)
       ON CONFLICT (kind, seed, scale, spec_hash) DO UPDATE SET r2_key = excluded.r2_key, sha256 = excluded.sha256, updated_at = excluded.updated_at`,
    )
    .bind(newest?.r2_key ?? "", newest?.sha256 ?? "", now)
    .run();
  return newest?.r2_key ?? "";
}
