/**
 * Rule Spec nhúng lúc build từ `games/<id>/spec.json`. Engine chuẩn hoá spec trước khi băm, nên `JSON.stringify` lại
 * đối tượng đã import cho cùng `spec_hash` với file gốc (spec chỉ chứa số nguyên nhỏ, chuỗi, bool).
 *
 * Biến thể cấu trúc (ADR 0006) được dựng khi dùng lần đầu từ spec gốc + diff bằng `applyDiff` của engine.
 */
import harvest from "../../../../games/harvest/spec.json";
import ludo from "../../../../games/ludo/spec.json";
import mnk from "../../../../games/mnk/spec.json";
import mnkGravity from "../../../../games/mnk/variants/mnk-gravity.json";
import { wasmApplyDiff, wasmFromSpec, type WasmGame } from "./wasm";

interface SpecInfo {
  json: string;
  minPlayers: number;
  maxPlayers: number;
  presets: readonly string[];
}

function info(spec: { players: { min: number; max: number }; presets?: Record<string, unknown> }): SpecInfo {
  return {
    json: JSON.stringify(spec),
    minPlayers: spec.players.min,
    maxPlayers: spec.players.max,
    presets: Object.keys(spec.presets ?? {}),
  };
}

// Khởi tạo lười: dựng biến thể cấu trúc cần engine WASM, không chạy lúc nạp module.
const SPECS: Record<string, () => SpecInfo> = {
  mnk: once(() => info(mnk)),
  ludo: once(() => info(ludo)),
  harvest: once(() => info(harvest)),
  "mnk-gravity": once(() => derived(mnk, mnkGravity)),
};

function once<T>(make: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= make());
}

function derived(base: object, diff: object): SpecInfo {
  const json = wasmApplyDiff(JSON.stringify(base), JSON.stringify(diff));
  return { ...info(JSON.parse(json) as Parameters<typeof info>[0]), json };
}

export function getSpec(gameId: string): SpecInfo | null {
  return Object.hasOwn(SPECS, gameId) ? SPECS[gameId]!() : null;
}

export interface Variant {
  preset?: string;
  params?: Record<string, number>;
}

/** JSON biến thể cho engine; khoá params sắp xếp để làm khoá cache ổn định. */
export function variantJson(v: Variant): string {
  const out: { preset?: string; params?: Record<string, number> } = {};
  if (v.preset !== undefined) out.preset = v.preset;
  if (v.params && Object.keys(v.params).length > 0) {
    out.params = Object.fromEntries(Object.entries(v.params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
  return JSON.stringify(out);
}

// Game đã biên dịch được giữ theo isolate để mỗi request không phải nạp + biên dịch lại spec. Giới hạn số mục vì
// params do người dùng chọn; vượt quá thì bỏ mục cũ nhất khỏi cache. Không gọi `free()`: request khác trong cùng
// isolate có thể vẫn giữ game qua một `await`; FinalizationRegistry của wasm-bindgen sẽ thu hồi.
const CACHE_LIMIT = 32;
const cache = new Map<string, WasmGame>();

export class SpecLoadError extends Error {}

/** Nạp game theo id + biến thể. Ném `SpecLoadError` nếu không có spec hoặc biến thể sai. */
export function loadGame(gameId: string, variant: Variant): WasmGame {
  const spec = getSpec(gameId);
  if (!spec) throw new SpecLoadError(`Không có game "${gameId}".`);
  const vj = variantJson(variant);
  const key = `${gameId}\u0000${vj}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let game: WasmGame;
  try {
    game = wasmFromSpec(spec.json, vj);
  } catch (e) {
    throw new SpecLoadError(e instanceof Error ? e.message : String(e));
  }
  if (cache.size >= CACHE_LIMIT) {
    const oldKey = cache.keys().next().value as string;
    cache.delete(oldKey);
  }
  cache.set(key, game);
  return game;
}
