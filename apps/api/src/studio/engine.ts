/** Phần Studio hỏi engine: áp diff của biến thể và kiểm một spec không tin cậy. */
import { wasmApplyDiff, wasmCheckSpec, wasmSpecHash } from "../engine/wasm";
import { BASES } from "./bases";
import { MAX_SPEC_CHARS } from "./limits";

export interface CheckIssue {
  code: string;
  message: string;
}
export interface CheckInfo {
  id: string;
  name: string;
  spec_hash: string;
  cells: number;
  players: { min: number; max: number };
  step_cost: number;
  playouts: { games: number; finished: number; moves: number };
}
export interface Check {
  ok: boolean;
  errors: CheckIssue[];
  warnings: CheckIssue[];
  info: CheckInfo | null;
}

const failed = (code: string, message: string): Check => ({ ok: false, errors: [{ code, message }], warnings: [], info: null });

const baseCost = new Map<string, number>();

/** Trần chi phí của biến thể: theo chính game gốc (cờ vua cao hơn trần chung). */
function costFloor(base: string | null): number {
  const spec = base ? BASES.get(base)?.spec : undefined;
  if (!spec) return 0;
  let cost = baseCost.get(base!);
  if (cost === undefined) {
    const check = JSON.parse(wasmCheckSpec(JSON.stringify(spec), Number.MAX_VALUE)) as Check;
    cost = (check.info?.step_cost ?? 0) * 4;
    baseCost.set(base!, cost);
  }
  return cost;
}

/** Không bao giờ ném vì nội dung spec: engine hỏng (trap) cũng thành một lỗi trong kết quả. */
export function checkSpec(specJson: string, base: string | null): Check {
  if (specJson.length > MAX_SPEC_CHARS) return failed("too_large", "Spec quá lớn.");
  try {
    return JSON.parse(wasmCheckSpec(specJson, costFloor(base))) as Check;
  } catch (e) {
    console.error(e);
    return failed("engine", "Engine không kiểm được spec này.");
  }
}

/** Áp các phép sửa do mô hình viết (`value_json` là chuỗi JSON) lên game gốc; trả JSON spec đầy đủ. */
export function applyVariant(
  base: string,
  id: string,
  draft: { name?: unknown; description?: unknown; ops?: unknown },
): string {
  const spec = JSON.stringify(BASES.get(base)!.spec);
  if (!Array.isArray(draft.ops) || draft.ops.length === 0 || draft.ops.length > 64) throw new Error("`ops` must list 1 to 64 changes");
  const ops = (draft.ops as { op?: unknown; path?: unknown; value_json?: unknown }[]).map((o) =>
    o.op === "remove" ? { op: o.op, path: o.path } : { op: o.op, path: o.path, value: JSON.parse(String(o.value_json)) as unknown },
  );
  const text = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 500) : fallback);
  return wasmApplyDiff(
    spec,
    JSON.stringify({
      diff_version: "0",
      id,
      name: text(draft.name, id),
      description: text(draft.description, ""),
      base,
      base_hash: wasmSpecHash(spec),
      relation_note: "studio",
      ops,
    }),
  );
}
