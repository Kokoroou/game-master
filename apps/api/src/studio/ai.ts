/**
 * Nhà cung cấp mô hình ngôn ngữ cho Studio. Thêm nhà cung cấp khác: viết một `AiProvider` và trả nó từ `aiProvider`.
 * Đầu ra của mô hình luôn là dữ liệu không tin cậy; engine mới quyết định spec có dùng được không.
 */
import type { Bindings } from "../types";

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiRequest {
  messages: AiMessage[];
  /** JSON Schema của câu trả lời mong muốn. */
  schema: object;
  maxTokens: number;
}

export interface AiProvider {
  model: string;
  /** Trả đối tượng JSON mô hình sinh ra; ném `AiError` nếu không gọi được hoặc câu trả lời không phải JSON. */
  complete(request: AiRequest): Promise<unknown>;
}

export class AiError extends Error {}

/** Mô hình Workers AI mặc định; có hỗ trợ JSON Mode. Đổi bằng biến `AI_MODEL`. */
export const DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** `env.AI.run` với `response_format` kiểu `json_schema` (Workers AI JSON Mode). */
export function workersAi(ai: { run(model: string, input: object): Promise<unknown> }, model: string): AiProvider {
  return {
    model,
    async complete({ messages, schema, maxTokens }) {
      let out: unknown;
      try {
        out = await ai.run(model, {
          messages,
          max_tokens: maxTokens,
          temperature: 0.2,
          response_format: { type: "json_schema", json_schema: schema },
        });
      } catch (e) {
        throw new AiError(e instanceof Error ? e.message : String(e));
      }
      const response = (out as { response?: unknown } | null)?.response;
      if (response && typeof response === "object") return response;
      if (typeof response === "string") return parseJson(response);
      throw new AiError("Mô hình không trả về nội dung.");
    },
  };
}

/** JSON trong câu trả lời chữ, bỏ rào ``` nếu có. */
export function parseJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    throw new AiError("Câu trả lời của mô hình không phải JSON.");
  }
}

export type AiFactory = (env: Bindings) => AiProvider | null;

export const aiProvider: AiFactory = (env) => (env.AI ? workersAi(env.AI, env.AI_MODEL || DEFAULT_MODEL) : null);
