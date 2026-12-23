/** Luật bằng lời → spec: mô hình đề xuất, engine kiểm, lỗi được gửi lại tối đa `MAX_REPAIRS` lần. */
import { AiError, type AiMessage, type AiProvider } from "./ai";
import { BASES } from "./bases";
import { applyVariant, checkSpec, type Check } from "./engine";
import { MAX_REPAIRS } from "./limits";
import { NEW_GAME_SCHEMA, newGameMessages, repairMessage, VARIANT_SCHEMA, variantMessages } from "./prompts";

export interface Conversion {
  /** JSON spec (đẹp) của lần thử tốt nhất; null nếu mô hình không cho ra gì dùng được. */
  spec: string | null;
  check: Check | null;
  /** Điều mô hình nói là không diễn đạt được. */
  notes: string[];
  attempts: number;
}

const notesOf = (answer: unknown): string[] => {
  const list = (answer as { unsupported?: unknown } | null)?.unsupported;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(0, 10).map((x) => x.slice(0, 300)) : [];
};

/** Ném `AiError` khi không gọi được mô hình ở lần đầu; lỗi ở lần sửa thì giữ kết quả đang có. */
export async function convertRules(
  ai: AiProvider,
  input: { mode: "variant" | "new"; base: string | null; rules: string; id: string },
): Promise<Conversion> {
  const variant = input.mode === "variant";
  const messages: AiMessage[] = variant
    ? variantMessages(BASES.get(input.base!)!.spec, input.rules)
    : newGameMessages(input.rules);
  const result: Conversion = { spec: null, check: null, notes: [], attempts: 0 };

  while (result.attempts <= MAX_REPAIRS) {
    let answer: unknown;
    try {
      answer = await ai.complete({ messages, schema: variant ? VARIANT_SCHEMA : NEW_GAME_SCHEMA, maxTokens: 4096 });
    } catch (e) {
      if (!(e instanceof AiError) || result.attempts === 0) throw e;
      break;
    }
    result.attempts += 1;
    result.notes = notesOf(answer);
    let errors: string[];
    try {
      let spec: string;
      if (variant) {
        spec = applyVariant(input.base!, input.id, answer as object);
      } else {
        const raw = (answer as { spec?: unknown } | null)?.spec;
        const object = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
        if (!object || typeof object !== "object" || Array.isArray(object)) throw new Error("`spec` must be an object");
        spec = JSON.stringify({ ...object, spec_version: "0", id: input.id });
      }
      const check = checkSpec(spec, input.base);
      result.spec = JSON.stringify(JSON.parse(spec), null, 2);
      result.check = check;
      if (check.ok) break;
      errors = check.errors.map((x) => x.message);
    } catch (e) {
      errors = [e instanceof Error ? e.message : String(e)];
      result.check ??= { ok: false, errors: [{ code: "apply", message: errors[0]!.slice(0, 500) }], warnings: [], info: null };
    }
    messages.push({ role: "assistant", content: JSON.stringify(answer).slice(0, 12_000) }, repairMessage(errors));
  }
  return result;
}
